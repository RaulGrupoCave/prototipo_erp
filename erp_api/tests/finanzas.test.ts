import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { tipoDeComprobante } from '../src/modules/archivos/tipos.ts'
import { resumenDePagos, validarPago } from '../src/modules/finanzas/pagos.ts'
import { CLIENTES } from '../src/seeds/datos.ts'
import { sembrar } from '../src/seeds/index.ts'
import { borrarCotizaciones, cerrarPool } from './ayudas.ts'
import {
  type ArchivoDePrueba,
  type Cookies,
  type Entorno,
  type ErrorApi,
  iniciarSesion,
  pedir,
  pedirConArchivo,
  prepararApi,
  restablecerUsuarios,
} from './ayudas-api.ts'

// ── Formas de las respuestas que se revisan ──────────────────────────────────
interface Opcion {
  id: number
  nombre: string
}
interface Decision {
  id: number
  decision: 'APROBADO' | 'RECHAZADO'
  comentario: string | null
  saldoPendiente: string
  por: string
  en: string
}
interface Finanzas {
  orden: { id: number; numero: string; estado: string; totalPagar: string }
  cliente: { id: number; identificacion: string; nombre: string }
  vendedor: Opcion
  bodega: { id: number; codigo: string; nombre: string; encargado: Opcion | null } | null
  condicionPago: 'COMPLETO' | 'POR_PARTES'
  partes: { id: number; numero: number; monto: string; pagado: string; pendiente: string; estado: string }[]
  pagos: {
    id: number
    numero: number
    parte: { id: number; numero: number } | null
    formaPago: Opcion
    referencia: string
    monto: string
    comprobante: { ruta: string; esPdf: boolean }
    registradoPor: string
    registradoEn: string
  }[]
  totalPagado: string
  saldoPendiente: string
  estadoPago: 'SIN_PAGOS' | 'PARCIAL' | 'PAGADO'
  decisiones: Decision[]
  formasPago: Opcion[]
  limites: { comprobanteMaxMb: number }
  puedeRegistrarPago: boolean
  puedeAprobar: boolean
  puedeRechazar: boolean
}
interface EnBandeja {
  id: number
  numero: string
  estado: string
  totalPagar: string
  condicionPago: 'COMPLETO' | 'POR_PARTES'
  totalPagado: string
  saldoPendiente: string
  estadoPago: string
  grupo: 'POR_APROBAR' | 'RECHAZADA' | 'CON_SALDO'
}
interface Aprobacion {
  finanzas: Finanzas
  aviso: { encargado: Opcion | null; correoEnviado: boolean }
}
interface OrdenApi {
  id: number
  estado: string
  finanzas: { totalPagado: string; saldoPendiente: string; estadoPago: string; despacho: Decision | null } | null
  puedeGestionarPagos: boolean
}
interface OrdenCreada {
  id: number
  numero: string
}

// ── Preparación ──────────────────────────────────────────────────────────────
let entorno: Entorno
const sesiones: Record<string, Cookies> = {}
const usuarios: Record<string, number> = {}
const producto: Record<string, number> = {}
const formaPago: Record<string, number> = {}
let tipoClienteId = 0
let ultimaCotizacionPrevia = 0

const LOS_ANDES = '1799900056001'
const TODOS = ['admin', 'vendedor1', 'vendedor2', 'contabilidad', 'finanzas', 'bodega', 'multirol']
/** Registrar pagos y aprobar el despacho: Admin y Finanzas (PLAN §2). */
const DE_FINANZAS = ['admin', 'finanzas', 'multirol']

beforeAll(async () => {
  entorno = await prepararApi()
  await restablecerUsuarios(entorno.db)

  for (const username of TODOS) {
    sesiones[username] = await iniciarSesion(entorno.app, username)
    usuarios[username] = (
      await entorno.db.selectFrom('erp.usuarios').select('id').where('username', '=', username).executeTakeFirstOrThrow()
    ).id
  }
  for (const fila of await entorno.db.selectFrom('catalogo.productos').select(['id', 'sku']).execute()) {
    producto[fila.sku] = fila.id
  }
  for (const fila of await entorno.db.selectFrom('erp.formas_pago').select(['id', 'nombre']).execute()) {
    formaPago[fila.nombre] = fila.id
  }
  tipoClienteId = (await entorno.db.selectFrom('erp.tipos_cliente').select('id').orderBy('id').executeTakeFirstOrThrow()).id
  const ultima = await entorno.db
    .selectFrom('erp.cotizaciones')
    .select((eb) => eb.fn.max('id').as('id'))
    .executeTakeFirst()
  ultimaCotizacionPrevia = ultima?.id ?? 0
})

afterAll(async () => {
  const creadas = await entorno.db.selectFrom('erp.cotizaciones').select('id').where('id', '>', ultimaCotizacionPrevia).execute()
  await borrarCotizaciones(creadas.map((c) => c.id))
  await sembrar(entorno.db, { archivoCredenciales: null })
  await restablecerUsuarios(entorno.db)
  await entorno.cerrar()
  await cerrarPool()
})

const sesion = (username: string): Cookies => {
  const cookies = sesiones[username]
  if (!cookies) throw new Error(`No hay sesión de ${username}`)
  return cookies
}
const de = (mapa: Record<string, number>, clave: string): number => {
  const valor = mapa[clave]
  if (valor === undefined) throw new Error(`No existe ${clave} en los datos de ejemplo`)
  return valor
}
const post = (username: string | null, url: string, cuerpo: Record<string, unknown> = {}) =>
  pedir(entorno.app, username === null ? null : sesion(username), 'POST', url, cuerpo)
const get = (username: string | null, url: string) =>
  pedir(entorno.app, username === null ? null : sesion(username), 'GET', url)
const error = (respuesta: { json: () => unknown }) => (respuesta.json() as ErrorApi).error

/** Comprobantes de prueba: cada uno con contenido distinto (el almacén no repite archivos iguales). */
const pdf = (): ArchivoDePrueba => ({
  nombre: 'transferencia.pdf',
  mime: 'application/pdf',
  contenido: Buffer.concat([Buffer.from('%PDF-1.4\n% comprobante de prueba '), randomBytes(24), Buffer.from('\n%%EOF\n')]),
})
const png = (): ArchivoDePrueba => ({
  nombre: 'foto del depósito.png',
  mime: 'image/png',
  contenido: Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), randomBytes(40)]),
})

function clienteDelSeed(identificacion: string) {
  const cliente = CLIENTES.find((c) => c.identificacion === identificacion)
  if (!cliente) throw new Error(`El seed no tiene al cliente ${identificacion}`)
  return {
    identificacion,
    razonSocial: cliente.razon_social,
    direccion: cliente.direccion,
    ciudad: cliente.ciudad,
    email: cliente.email,
    telefono: cliente.telefono,
  }
}

/** Cotiza y aprueba como el vendedor: deja una orden en OP_ENVIADA. */
async function crearOrden(items: { sku: string; cantidad: number }[], vendedor = 'vendedor1'): Promise<OrdenCreada> {
  const creada = await post(vendedor, '/api/cotizaciones', {
    cliente: clienteDelSeed(LOS_ANDES),
    descuentoPorcentaje: '0',
    items: items.map(({ sku, cantidad }) => ({ productoId: de(producto, sku), cantidad })),
  })
  expect(creada.statusCode, creada.body).toBe(201)
  const cotizacionId = (creada.json() as { cotizacion: { id: number } }).cotizacion.id
  const aprobada = await post(vendedor, `/api/cotizaciones/${cotizacionId}/aprobar`)
  expect(aprobada.statusCode, aprobada.body).toBe(200)
  return (aprobada.json() as { orden: OrdenCreada }).orden
}

/** Contabilidad registra al cliente: la orden queda en OP_CLIENTE_REGISTRADO con su condición de pago. */
async function registrarCliente(ordenId: number, partes: string[] = []): Promise<void> {
  const respuesta = await get('contabilidad', `/api/ordenes/${ordenId}/registro-cliente`)
  expect(respuesta.statusCode, respuesta.body).toBe(200)
  const { registro } = respuesta.json() as {
    registro: {
      cliente: { razonSocial: string; direccion: string; ciudad: string; email: string; telefono: string }
      vendedor: Opcion
      bodegaId: number
    }
  }
  const { razonSocial, direccion, ciudad, email, telefono } = registro.cliente
  const registrada = await post('contabilidad', `/api/ordenes/${ordenId}/registro-cliente`, {
    cliente: { razonSocial, direccion, ciudad, email, telefono },
    tipoClienteId,
    vendedorId: registro.vendedor.id,
    bodegaId: registro.bodegaId,
    condicionPago: partes.length > 0 ? 'POR_PARTES' : 'COMPLETO',
    partes,
    observacion: null,
  })
  expect(registrada.statusCode, registrada.body).toBe(200)
}

/** Orden de 13,80 (2 × CAB-001) ya registrada por Contabilidad, con pago completo. */
async function ordenRegistrada(partes: string[] = [], items = [{ sku: 'CAB-001', cantidad: 2 }]): Promise<OrdenCreada> {
  const orden = await crearOrden(items)
  await registrarCliente(orden.id, partes)
  return orden
}

async function finanzasDe(ordenId: number, username = 'finanzas'): Promise<Finanzas> {
  const respuesta = await get(username, `/api/ordenes/${ordenId}/finanzas`)
  expect(respuesta.statusCode, respuesta.body).toBe(200)
  return (respuesta.json() as { finanzas: Finanzas }).finanzas
}

async function bandeja(username = 'finanzas'): Promise<EnBandeja[]> {
  const respuesta = await get(username, '/api/finanzas/ordenes')
  expect(respuesta.statusCode, respuesta.body).toBe(200)
  return (respuesta.json() as { ordenes: EnBandeja[] }).ordenes
}

/** Envía el formulario del pago como el navegador: campos de texto + el comprobante. */
function pagar(
  username: string | null,
  ordenId: number,
  campos: Record<string, string | number>,
  comprobante: ArchivoDePrueba | null = pdf(),
) {
  const texto = Object.fromEntries(Object.entries(campos).map(([clave, valor]) => [clave, String(valor)]))
  return pedirConArchivo(entorno.app, username === null ? null : sesion(username), `/api/ordenes/${ordenId}/pagos`, texto, comprobante)
}

const pagoValido = (cambios: Record<string, string | number> = {}) => ({
  formaPagoId: de(formaPago, 'Transferencia'),
  referencia: `TRF-${randomBytes(4).toString('hex')}`,
  monto: '5.00',
  ...cambios,
})

const aprobar = (username: string | null, ordenId: number, comentario?: string) =>
  post(username, `/api/ordenes/${ordenId}/despacho/aprobar`, comentario === undefined ? {} : { comentario })
const rechazar = (username: string | null, ordenId: number, comentario?: string) =>
  post(username, `/api/ordenes/${ordenId}/despacho/rechazar`, comentario === undefined ? {} : { comentario })

const enBase = {
  orden: (id: number) =>
    entorno.db.selectFrom('erp.ordenes_pedido').select(['estado', 'total_pagar']).where('id', '=', id).executeTakeFirstOrThrow(),
  pagos: (ordenId: number) =>
    entorno.db
      .selectFrom('erp.pagos')
      .select(['id', 'parte_pago_id', 'forma_pago_id', 'referencia', 'monto', 'registrado_por', 'comprobante_archivo_id'])
      .where('orden_id', '=', ordenId)
      .orderBy('id')
      .execute(),
  decisiones: (ordenId: number) =>
    entorno.db
      .selectFrom('erp.aprobaciones_despacho')
      .select(['usuario_id', 'decision', 'comentario', 'saldo_pendiente_al_aprobar'])
      .where('orden_id', '=', ordenId)
      .orderBy('id')
      .execute(),
  /** Avisos por correo al encargado de bodega (los de la orden al cliente y proveedores no cuentan aquí). */
  correos: (ordenId: number) =>
    entorno.db
      .selectFrom('erp.correos_salientes')
      .select(['tipo', 'destinatario', 'asunto', 'estado', 'archivo_adjunto_id'])
      .where('orden_id', '=', ordenId)
      .where('tipo', '=', 'AVISO_BODEGA')
      .execute(),
  avisos: (ordenId: number) =>
    entorno.db
      .selectFrom('erp.notificaciones')
      .select(['usuario_id', 'tipo', 'titulo', 'mensaje', 'leida'])
      .where('entidad', '=', 'ordenes_pedido')
      .where('entidad_id', '=', ordenId)
      .where('tipo', '=', 'DESPACHO_APROBADO')
      .execute(),
  auditoria: (entidad: string, entidadId: number) =>
    entorno.db
      .selectFrom('erp.auditoria')
      .select(['accion', 'usuario_id', 'datos_antes', 'datos_despues'])
      .where('entidad', '=', entidad)
      .where('entidad_id', '=', entidadId)
      .orderBy('id')
      .execute(),
}

// ── Cuentas de los pagos (sin base de datos) ─────────────────────────────────
describe('Cuentas de los pagos: total pagado, saldo y partes (PLAN §1.9)', () => {
  const PARTES = [
    { id: 11, numero: 1, monto: '20.00' },
    { id: 12, numero: 2, monto: '16.80' },
    { id: 13, numero: 3, monto: '10.00' },
  ]

  it('sin pagos, con abonos y pagada por completo; sin float', () => {
    expect(resumenDePagos('13.80', [], [])).toEqual({
      total: '13.80',
      totalPagado: '0.00',
      saldoPendiente: '13.80',
      estado: 'SIN_PAGOS',
      partes: [],
    })
    expect(resumenDePagos('13.80', [], [{ parteId: null, monto: '5' }])).toMatchObject({
      totalPagado: '5.00',
      saldoPendiente: '8.80',
      estado: 'PARCIAL',
    })
    expect(
      resumenDePagos('0.30', [], [
        { parteId: null, monto: '0.10' },
        { parteId: null, monto: '0.20' },
      ]),
    ).toMatchObject({ totalPagado: '0.30', saldoPendiente: '0.00', estado: 'PAGADO' })
  })

  it('por partes: cada parte dice cuánto se le pagó y cuánto le falta', () => {
    const resumen = resumenDePagos('46.80', PARTES, [
      { parteId: 11, monto: '12.00' },
      { parteId: 11, monto: '8.00' },
      { parteId: 12, monto: '6.80' },
    ])
    expect(resumen).toMatchObject({ totalPagado: '26.80', saldoPendiente: '20.00', estado: 'PARCIAL' })
    expect(resumen.partes).toEqual([
      { id: 11, numero: 1, monto: '20.00', pagado: '20.00', pendiente: '0.00', estado: 'PAGADA' },
      { id: 12, numero: 2, monto: '16.80', pagado: '6.80', pendiente: '10.00', estado: 'PARCIAL' },
      { id: 13, numero: 3, monto: '10.00', pagado: '0.00', pendiente: '10.00', estado: 'PENDIENTE' },
    ])
  })

  it('pago completo: no va a una parte ni supera el saldo de la orden', () => {
    const resumen = resumenDePagos('13.80', [], [{ parteId: null, monto: '5.00' }])
    expect(validarPago(resumen, 'COMPLETO', { parteId: null, monto: '8.80' })).toEqual({ valido: true })
    expect(validarPago(resumen, 'COMPLETO', { parteId: null, monto: '0.00' })).toEqual({
      valido: false,
      campos: { monto: 'El monto debe ser mayor que cero' },
    })
    expect(validarPago(resumen, 'COMPLETO', { parteId: null, monto: '8.81' })).toEqual({
      valido: false,
      campos: { monto: 'El monto supera el saldo pendiente de la orden: $8,80' },
    })
    expect(validarPago(resumen, 'COMPLETO', { parteId: 11, monto: '1.00' })).toEqual({
      valido: false,
      campos: { partePagoId: 'Esta orden es de pago completo: el pago no corresponde a una parte' },
    })
    const pagada = resumenDePagos('13.80', [], [{ parteId: null, monto: '13.80' }])
    expect(validarPago(pagada, 'COMPLETO', { parteId: null, monto: '0.01' })).toEqual({
      valido: false,
      campos: { monto: 'La orden ya está pagada por completo' },
    })
  })

  it('por partes: el pago va a una parte de la orden y no supera lo que le falta', () => {
    const resumen = resumenDePagos('46.80', PARTES, [
      { parteId: 11, monto: '20.00' },
      { parteId: 12, monto: '6.80' },
    ])
    expect(validarPago(resumen, 'POR_PARTES', { parteId: 12, monto: '10.00' })).toEqual({ valido: true })
    expect(validarPago(resumen, 'POR_PARTES', { parteId: 13, monto: '4.00' })).toEqual({ valido: true })
    expect(validarPago(resumen, 'POR_PARTES', { parteId: null, monto: '4.00' })).toEqual({
      valido: false,
      campos: { partePagoId: 'Elige la parte que cubre este pago' },
    })
    expect(validarPago(resumen, 'POR_PARTES', { parteId: 99, monto: '4.00' })).toEqual({
      valido: false,
      campos: { partePagoId: 'Elige una parte de esta orden' },
    })
    expect(validarPago(resumen, 'POR_PARTES', { parteId: 11, monto: '1.00' })).toEqual({
      valido: false,
      campos: { partePagoId: 'La parte 1 ya está pagada' },
    })
    expect(validarPago(resumen, 'POR_PARTES', { parteId: 12, monto: '10.01' })).toEqual({
      valido: false,
      campos: { monto: 'El monto supera lo pendiente de la parte 2: $10,00' },
    })
  })

  it('el tipo del comprobante se lee de su contenido, no de lo que declara el navegador', () => {
    expect(tipoDeComprobante(pdf().contenido)).toBe('application/pdf')
    expect(tipoDeComprobante(png().contenido)).toBe('image/png')
    expect(tipoDeComprobante(Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]))).toBe('image/jpeg')
    expect(tipoDeComprobante(Buffer.from('<html>no soy un PDF</html>'))).toBeNull()
    expect(tipoDeComprobante(Buffer.from('%PDF-'))).toBeNull()
    expect(tipoDeComprobante(Buffer.alloc(0))).toBeNull()
  })
})

// ── Permisos ─────────────────────────────────────────────────────────────────
describe('Finanzas: solo Admin y Finanzas (PLAN §2)', () => {
  let orden: OrdenCreada

  it('200 con el permiso, 403 para los demás roles y 401 sin sesión', async () => {
    orden = await ordenRegistrada()
    const rutas = `/api/ordenes/${orden.id}`

    for (const username of TODOS) {
      const permitido = DE_FINANZAS.includes(username)
      expect((await get(username, '/api/finanzas/ordenes')).statusCode, `${username} en la bandeja`).toBe(permitido ? 200 : 403)
      expect((await get(username, `${rutas}/finanzas`)).statusCode, `${username} en la pantalla`).toBe(permitido ? 200 : 403)
      // Con permiso llega a la validación de los datos; sin permiso se rechaza antes de mirarlos.
      expect((await pagar(username, orden.id, {}, null)).statusCode, `${username} al pagar`).toBe(permitido ? 400 : 403)
      expect((await rechazar(username, orden.id)).statusCode, `${username} al rechazar`).toBe(permitido ? 400 : 403)
      expect((await aprobar(username, 999999)).statusCode, `${username} al aprobar`).toBe(permitido ? 404 : 403)
      expect((await get(username, `${rutas}/pagos/999999/comprobante`)).statusCode, `${username} en el comprobante`).toBe(
        permitido ? 404 : 403,
      )
    }

    expect((await get(null, '/api/finanzas/ordenes')).statusCode).toBe(401)
    expect((await get(null, `${rutas}/finanzas`)).statusCode).toBe(401)
    expect((await pagar(null, orden.id, pagoValido())).statusCode).toBe(401)
    expect((await aprobar(null, orden.id)).statusCode).toBe(401)
    expect((await rechazar(null, orden.id, 'Sin sesión')).statusCode).toBe(401)
    expect(await enBase.pagos(orden.id)).toEqual([])
    expect((await enBase.orden(orden.id)).estado).toBe('OP_CLIENTE_REGISTRADO')
  })

  it('una orden que no existe responde 404', async () => {
    expect((await get('finanzas', '/api/ordenes/999999/finanzas')).statusCode).toBe(404)
    expect((await pagar('finanzas', 999999, pagoValido())).statusCode).toBe(404)
    expect((await rechazar('finanzas', 999999, 'No existe')).statusCode).toBe(404)
  })

  it('antes de que Contabilidad registre al cliente no hay pagos ni aprobación: 409', async () => {
    const enviada = await crearOrden([{ sku: 'CAB-001', cantidad: 1 }])
    const mensaje = 'Contabilidad todavía no registra al cliente de esta orden'

    for (const respuesta of [
      await get('finanzas', `/api/ordenes/${enviada.id}/finanzas`),
      await pagar('finanzas', enviada.id, pagoValido()),
      await aprobar('finanzas', enviada.id),
      await rechazar('finanzas', enviada.id, 'Todavía no'),
    ]) {
      expect(respuesta.statusCode, respuesta.body).toBe(409)
      expect(error(respuesta).mensaje).toBe(mensaje)
    }
    expect((await enBase.orden(enviada.id)).estado).toBe('OP_ENVIADA')
    expect((await bandeja()).map((o) => o.id)).not.toContain(enviada.id)
  })
})

// ── Bandeja y pantalla ───────────────────────────────────────────────────────
describe('Bandeja de Finanzas (7.1)', () => {
  it('muestra las órdenes con cliente registrado, con su condición de pago y su saldo, de la más antigua a la más nueva', async () => {
    const completa = await ordenRegistrada()
    const porPartes = await ordenRegistrada(['10.00', '3.80'])

    const ordenes = await bandeja()
    const ids = ordenes.map((o) => o.id)
    expect(ids).toEqual([...ids].sort((a, b) => a - b))

    expect(ordenes.find((o) => o.id === completa.id)).toMatchObject({
      numero: completa.numero,
      estado: 'OP_CLIENTE_REGISTRADO',
      totalPagar: '13.80',
      condicionPago: 'COMPLETO',
      totalPagado: '0.00',
      saldoPendiente: '13.80',
      estadoPago: 'SIN_PAGOS',
      grupo: 'POR_APROBAR',
    })
    expect(ordenes.find((o) => o.id === porPartes.id)).toMatchObject({ condicionPago: 'POR_PARTES', grupo: 'POR_APROBAR' })
  })

  it('la pantalla de la orden trae condición de pago, bodega con su encargado y las formas de pago', async () => {
    const orden = await ordenRegistrada()
    const finanzas = await finanzasDe(orden.id)

    expect(finanzas).toMatchObject({
      orden: { id: orden.id, numero: orden.numero, estado: 'OP_CLIENTE_REGISTRADO', totalPagar: '13.80' },
      cliente: { identificacion: LOS_ANDES },
      vendedor: { id: usuarios.vendedor1 },
      bodega: { codigo: 'BOD-01', encargado: { id: usuarios.bodega } },
      condicionPago: 'COMPLETO',
      partes: [],
      pagos: [],
      totalPagado: '0.00',
      saldoPendiente: '13.80',
      estadoPago: 'SIN_PAGOS',
      decisiones: [],
      limites: { comprobanteMaxMb: 5 },
      puedeRegistrarPago: true,
      puedeAprobar: true,
      puedeRechazar: true,
    })
    expect(finanzas.formasPago.map((f) => f.nombre)).toEqual(['Depósito', 'Efectivo', 'Tarjeta', 'Transferencia'])
  })
})

// ── Registrar pagos ──────────────────────────────────────────────────────────
describe('Registrar pagos con forma de pago, referencia y comprobante (7.2, D15)', () => {
  let orden: OrdenCreada

  it('exige forma de pago, referencia, monto y el comprobante adjunto', async () => {
    orden = await ordenRegistrada()

    const vacio = await pagar('finanzas', orden.id, {})
    expect(vacio.statusCode).toBe(400)
    expect(error(vacio).campos).toEqual({
      formaPagoId: 'Elige la forma de pago',
      referencia: 'Ingresa la referencia del pago',
      monto: 'Ingresa el monto del pago',
    })

    // Sin nada: los errores de los campos y el del comprobante llegan juntos.
    expect(error(await pagar('finanzas', orden.id, {}, null)).campos).toEqual({
      formaPagoId: 'Elige la forma de pago',
      referencia: 'Ingresa la referencia del pago',
      monto: 'Ingresa el monto del pago',
      comprobante: 'Adjunta el comprobante del pago',
    })

    const sinComprobante = await pagar('finanzas', orden.id, pagoValido(), null)
    expect(sinComprobante.statusCode).toBe(400)
    expect(error(sinComprobante).campos).toEqual({ comprobante: 'Adjunta el comprobante del pago' })

    // Un pago enviado como JSON no puede llevar comprobante.
    const comoJson = await post('finanzas', `/api/ordenes/${orden.id}/pagos`, pagoValido())
    expect(comoJson.statusCode).toBe(400)
    expect(error(comoJson).campos).toEqual({ comprobante: 'Adjunta el comprobante del pago' })

    const malosDatos = await pagar('finanzas', orden.id, pagoValido({ referencia: '   ', monto: 'cinco', formaPagoId: 'abc' }))
    expect(error(malosDatos).campos).toEqual({
      formaPagoId: 'Elige la forma de pago',
      referencia: 'Ingresa la referencia del pago',
      monto: 'Monto no válido: usa hasta 2 decimales',
    })
    expect(error(await pagar('finanzas', orden.id, pagoValido({ monto: '-5' }))).campos).toEqual({
      monto: 'Monto no válido: usa hasta 2 decimales',
    })
    expect(await enBase.pagos(orden.id)).toEqual([])
  })

  it('el comprobante debe ser un PDF o una imagen de verdad, y no pasar del tamaño máximo', async () => {
    const disfrazado = await pagar('finanzas', orden.id, pagoValido(), {
      nombre: 'comprobante.pdf',
      mime: 'application/pdf',
      contenido: Buffer.from('<html><script>alert(1)</script></html>'),
    })
    expect(disfrazado.statusCode).toBe(400)
    expect(error(disfrazado).campos).toEqual({ comprobante: 'El comprobante debe ser un PDF o una imagen (PNG o JPG)' })

    const enormes = await pagar('finanzas', orden.id, pagoValido(), {
      nombre: 'enorme.pdf',
      mime: 'application/pdf',
      contenido: Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5 * 1024 * 1024)]),
    })
    expect(enormes.statusCode).toBe(400)
    expect(error(enormes).campos).toEqual({ comprobante: 'El comprobante no puede pesar más de 5 MB' })

    // El archivo en otro campo del formulario no cuenta como comprobante.
    const enOtroCampo = await pedirConArchivo(
      entorno.app,
      sesion('finanzas'),
      `/api/ordenes/${orden.id}/pagos`,
      Object.fromEntries(Object.entries(pagoValido()).map(([clave, valor]) => [clave, String(valor)])),
      pdf(),
      'adjunto',
    )
    expect(error(enOtroCampo).campos).toEqual({ comprobante: 'Adjunta el comprobante del pago' })
    expect(await enBase.pagos(orden.id)).toEqual([])
  })

  it('rechaza una forma de pago que no está en la lista, un monto en cero y uno mayor que el saldo', async () => {
    expect(error(await pagar('finanzas', orden.id, pagoValido({ formaPagoId: 999999 }))).campos).toEqual({
      formaPagoId: 'Elige una forma de pago de la lista',
    })
    expect(error(await pagar('finanzas', orden.id, pagoValido({ monto: '0' }))).campos).toEqual({
      monto: 'El monto debe ser mayor que cero',
    })
    expect(error(await pagar('finanzas', orden.id, pagoValido({ monto: '13.81' }))).campos).toEqual({
      monto: 'El monto supera el saldo pendiente de la orden: $13,80',
    })
    expect(await enBase.pagos(orden.id)).toEqual([])
  })

  it('una forma de pago desactivada ya no se ofrece ni se acepta', async () => {
    const efectivo = de(formaPago, 'Efectivo')
    await entorno.db.updateTable('erp.formas_pago').set({ activo: false }).where('id', '=', efectivo).execute()
    try {
      expect((await finanzasDe(orden.id)).formasPago.map((f) => f.nombre)).toEqual(['Depósito', 'Tarjeta', 'Transferencia'])
      expect(error(await pagar('finanzas', orden.id, pagoValido({ formaPagoId: efectivo }))).campos).toEqual({
        formaPagoId: 'Elige una forma de pago de la lista',
      })
    } finally {
      await entorno.db.updateTable('erp.formas_pago').set({ activo: true }).where('id', '=', efectivo).execute()
    }
  })

  it('registra un abono: queda el pago con su comprobante, el total pagado y el saldo pendiente', async () => {
    const comprobante = pdf()
    const respuesta = await pagar(
      'finanzas',
      orden.id,
      { formaPagoId: de(formaPago, 'Transferencia'), referencia: '  TRF-000123  ', monto: '5' },
      comprobante,
    )
    expect(respuesta.statusCode, respuesta.body).toBe(201)

    const { finanzas } = respuesta.json() as { finanzas: Finanzas }
    expect(finanzas).toMatchObject({
      totalPagado: '5.00',
      saldoPendiente: '8.80',
      estadoPago: 'PARCIAL',
      puedeRegistrarPago: true,
      pagos: [
        {
          numero: 1,
          parte: null,
          formaPago: { id: de(formaPago, 'Transferencia'), nombre: 'Transferencia' },
          referencia: 'TRF-000123',
          monto: '5.00',
          comprobante: { esPdf: true },
          registradoPor: 'Finanzas de ejemplo',
        },
      ],
    })
    // Registrar un pago no cambia el estado de la orden.
    expect((await enBase.orden(orden.id)).estado).toBe('OP_CLIENTE_REGISTRADO')

    const [pago] = await enBase.pagos(orden.id)
    expect(pago).toMatchObject({
      parte_pago_id: null,
      forma_pago_id: de(formaPago, 'Transferencia'),
      referencia: 'TRF-000123',
      monto: '5.00',
      registrado_por: usuarios.finanzas,
    })
    const archivo = await entorno.db
      .selectFrom('erp.archivos')
      .select(['nombre_original', 'mime', 'tamano', 'creado_por', 'ruta_almacenamiento'])
      .where('id', '=', pago?.comprobante_archivo_id ?? 0)
      .executeTakeFirstOrThrow()
    expect(archivo).toMatchObject({
      nombre_original: `Comprobante-${orden.numero}-pago-1.pdf`,
      mime: 'application/pdf',
      tamano: comprobante.contenido.length,
      creado_por: usuarios.finanzas,
    })
    // En disco lleva un nombre aleatorio, nunca el que traía (PLAN §8).
    expect(archivo.ruta_almacenamiento).toMatch(/^\d{4}-\d{2}\/[0-9a-f]{32}\.pdf$/)

    expect((await enBase.auditoria('pagos', pago?.id ?? 0)).at(-1)).toMatchObject({
      accion: 'REGISTRAR',
      usuario_id: usuarios.finanzas,
      datos_despues: {
        ordenId: orden.id,
        numeroOrden: orden.numero,
        formaPago: 'Transferencia',
        referencia: 'TRF-000123',
        monto: '5.00',
        totalPagado: '5.00',
        saldoPendiente: '8.80',
      },
    })

    // El comprobante se descarga idéntico al que se subió.
    const descarga = await get('finanzas', `/api${finanzas.pagos[0]?.comprobante.ruta}`)
    expect(descarga.statusCode).toBe(200)
    expect(descarga.headers['content-type']).toBe('application/pdf')
    expect(descarga.headers['content-disposition']).toBe(`attachment; filename="Comprobante-${orden.numero}-pago-1.pdf"`)
    expect(descarga.rawPayload.equals(comprobante.contenido)).toBe(true)
  })

  it('el comprobante es de su orden: con otra orden en la dirección responde 404', async () => {
    const [pago] = await enBase.pagos(orden.id)
    const otra = await ordenRegistrada()
    expect((await get('finanzas', `/api/ordenes/${otra.id}/pagos/${pago?.id}/comprobante`)).statusCode).toBe(404)
    expect((await get('contabilidad', `/api/ordenes/${orden.id}/pagos/${pago?.id}/comprobante`)).statusCode).toBe(403)
  })

  it('acepta una imagen como comprobante; al cubrir el saldo la orden queda PAGADA y no admite más pagos', async () => {
    const respuesta = await pagar('admin', orden.id, { formaPagoId: de(formaPago, 'Depósito'), referencia: 'DEP-77', monto: '8.80' }, png())
    expect(respuesta.statusCode, respuesta.body).toBe(201)

    const { finanzas } = respuesta.json() as { finanzas: Finanzas }
    expect(finanzas).toMatchObject({ totalPagado: '13.80', saldoPendiente: '0.00', estadoPago: 'PAGADO', puedeRegistrarPago: false })
    expect(finanzas.pagos.map((p) => [p.numero, p.monto, p.comprobante.esPdf, p.registradoPor])).toEqual([
      [1, '5.00', true, 'Finanzas de ejemplo'],
      [2, '8.80', false, 'Administrador de ejemplo'],
    ])

    const descarga = await get('finanzas', `/api${finanzas.pagos[1]?.comprobante.ruta}`)
    expect(descarga.headers['content-type']).toBe('image/png')
    expect(descarga.headers['content-disposition']).toBe(`attachment; filename="Comprobante-${orden.numero}-pago-2.png"`)

    const deMas = await pagar('finanzas', orden.id, pagoValido({ monto: '0.01' }))
    expect(deMas.statusCode).toBe(400)
    expect(error(deMas).campos).toEqual({ monto: 'La orden ya está pagada por completo' })
    expect(await enBase.pagos(orden.id)).toHaveLength(2)
  })

  it('en un pago completo el pago no va a una parte', async () => {
    const otra = await ordenRegistrada()
    expect(error(await pagar('finanzas', otra.id, pagoValido({ partePagoId: 1 }))).campos).toEqual({
      partePagoId: 'Esta orden es de pago completo: el pago no corresponde a una parte',
    })
  })
})

describe('Pagos de una orden por partes (7.2: "vinculado a la parte que cubre")', () => {
  let orden: OrdenCreada
  let partes: Finanzas['partes']

  it('la pantalla muestra cada parte con lo pagado y lo pendiente', async () => {
    // 39.90 + 6.90 = 46.80, en tres partes.
    orden = await ordenRegistrada(['20.00', '16.80', '10.00'], [
      { sku: 'AUD-001', cantidad: 1 },
      { sku: 'CAB-001', cantidad: 1 },
    ])
    const finanzas = await finanzasDe(orden.id)
    partes = finanzas.partes

    expect(finanzas).toMatchObject({ condicionPago: 'POR_PARTES', totalPagado: '0.00', saldoPendiente: '46.80' })
    expect(partes.map(({ numero, monto, pagado, pendiente, estado }) => ({ numero, monto, pagado, pendiente, estado }))).toEqual([
      { numero: 1, monto: '20.00', pagado: '0.00', pendiente: '20.00', estado: 'PENDIENTE' },
      { numero: 2, monto: '16.80', pagado: '0.00', pendiente: '16.80', estado: 'PENDIENTE' },
      { numero: 3, monto: '10.00', pagado: '0.00', pendiente: '10.00', estado: 'PENDIENTE' },
    ])
  })

  it('el pago debe indicar una parte de ESTA orden y no superar lo que le falta', async () => {
    const otra = await ordenRegistrada(['10.00', '3.80'])
    const parteAjena = (await finanzasDe(otra.id)).partes[0]?.id ?? 0

    expect(error(await pagar('finanzas', orden.id, pagoValido())).campos).toEqual({
      partePagoId: 'Elige la parte que cubre este pago',
    })
    expect(error(await pagar('finanzas', orden.id, pagoValido({ partePagoId: parteAjena }))).campos).toEqual({
      partePagoId: 'Elige una parte de esta orden',
    })
    expect(error(await pagar('finanzas', orden.id, pagoValido({ partePagoId: 'dos' }))).campos).toEqual({
      partePagoId: 'Elige una parte de esta orden',
    })
    expect(error(await pagar('finanzas', orden.id, pagoValido({ partePagoId: partes[2]?.id ?? 0, monto: '10.01' }))).campos).toEqual({
      monto: 'El monto supera lo pendiente de la parte 3: $10,00',
    })
    expect(await enBase.pagos(orden.id)).toEqual([])
  })

  it('una parte admite abonos hasta completarse; después ya no recibe pagos', async () => {
    const parte1 = partes[0]?.id ?? 0

    const abono = await pagar('finanzas', orden.id, pagoValido({ partePagoId: parte1, monto: '12.00' }))
    expect(abono.statusCode, abono.body).toBe(201)
    expect((abono.json() as { finanzas: Finanzas }).finanzas.partes[0]).toMatchObject({
      pagado: '12.00',
      pendiente: '8.00',
      estado: 'PARCIAL',
    })

    const resto = await pagar('multirol', orden.id, pagoValido({ partePagoId: parte1, monto: '8' }), png())
    expect(resto.statusCode, resto.body).toBe(201)
    const { finanzas } = resto.json() as { finanzas: Finanzas }
    expect(finanzas).toMatchObject({ totalPagado: '20.00', saldoPendiente: '26.80', estadoPago: 'PARCIAL' })
    expect(finanzas.partes.map((p) => p.estado)).toEqual(['PAGADA', 'PENDIENTE', 'PENDIENTE'])
    expect(finanzas.pagos.map((p) => p.parte?.numero)).toEqual([1, 1])

    expect(error(await pagar('finanzas', orden.id, pagoValido({ partePagoId: parte1, monto: '1' }))).campos).toEqual({
      partePagoId: 'La parte 1 ya está pagada',
    })
    expect((await enBase.pagos(orden.id)).map((p) => [p.parte_pago_id, p.monto, p.registrado_por])).toEqual([
      [parte1, '12.00', usuarios.finanzas],
      [parte1, '8.00', usuarios.multirol],
    ])
  })
})

// ── Aprobar o rechazar el despacho ───────────────────────────────────────────
describe('Aprobar o rechazar el despacho, sin importar el saldo (7.3, D34)', () => {
  let orden: OrdenCreada

  it('rechazar exige un comentario', async () => {
    orden = await ordenRegistrada()

    for (const comentario of [undefined, '', '   ']) {
      const respuesta = await rechazar('finanzas', orden.id, comentario)
      expect(respuesta.statusCode).toBe(400)
      expect(error(respuesta).campos).toEqual({ comentario: 'Explica por qué se rechaza el despacho' })
    }
    expect(error(await rechazar('finanzas', orden.id, 'x'.repeat(501))).campos).toEqual({ comentario: 'Máximo 500 caracteres' })
    expect((await enBase.orden(orden.id)).estado).toBe('OP_CLIENTE_REGISTRADO')
    expect(await enBase.decisiones(orden.id)).toEqual([])
  })

  it('rechazar deja la orden en OP_DESPACHO_RECHAZADO con el comentario; no avisa a Bodega', async () => {
    const respuesta = await rechazar('finanzas', orden.id, '  El cliente aún no envía el comprobante  ')
    expect(respuesta.statusCode, respuesta.body).toBe(200)

    const { finanzas } = respuesta.json() as { finanzas: Finanzas }
    expect(finanzas).toMatchObject({
      orden: { estado: 'OP_DESPACHO_RECHAZADO' },
      puedeAprobar: true,
      puedeRechazar: false,
      puedeRegistrarPago: true,
      decisiones: [
        {
          decision: 'RECHAZADO',
          comentario: 'El cliente aún no envía el comprobante',
          saldoPendiente: '13.80',
          por: 'Finanzas de ejemplo',
        },
      ],
    })
    expect(await enBase.decisiones(orden.id)).toEqual([
      {
        usuario_id: usuarios.finanzas,
        decision: 'RECHAZADO',
        comentario: 'El cliente aún no envía el comprobante',
        saldo_pendiente_al_aprobar: '13.80',
      },
    ])
    expect((await enBase.auditoria('ordenes_pedido', orden.id)).at(-1)).toMatchObject({
      accion: 'RECHAZAR_DESPACHO',
      usuario_id: usuarios.finanzas,
      datos_antes: { estado: 'OP_CLIENTE_REGISTRADO' },
      datos_despues: { estado: 'OP_DESPACHO_RECHAZADO', comentario: 'El cliente aún no envía el comprobante', saldoPendiente: '13.80' },
    })

    expect(await enBase.avisos(orden.id)).toEqual([])
    expect(await enBase.correos(orden.id)).toEqual([])
    // Bodega no ve una orden rechazada.
    expect((await get('bodega', `/api/ordenes/${orden.id}`)).statusCode).toBe(404)
    expect((await bandeja()).find((o) => o.id === orden.id)).toMatchObject({ estado: 'OP_DESPACHO_RECHAZADO', grupo: 'RECHAZADA' })
  })

  it('una orden rechazada no se rechaza otra vez: 409', async () => {
    const respuesta = await rechazar('finanzas', orden.id, 'Otra vez')
    expect(respuesta.statusCode).toBe(409)
    expect(error(respuesta).mensaje).toBe('El despacho de esta orden ya está rechazado. Cuando corresponda, apruébalo.')
    expect(await enBase.decisiones(orden.id)).toHaveLength(1)
  })

  it('una orden rechazada se puede aprobar después, aunque tenga saldo pendiente', async () => {
    // Llega un abono: el saldo baja a 8,80 y sigue sin estar pagada.
    expect((await pagar('finanzas', orden.id, pagoValido({ monto: '5.00' }))).statusCode).toBe(201)
    entorno.correo.enviados.length = 0

    const respuesta = await aprobar('admin', orden.id, 'Cliente de confianza: paga el resto contra entrega')
    expect(respuesta.statusCode, respuesta.body).toBe(200)

    const { finanzas, aviso } = respuesta.json() as Aprobacion
    expect(aviso).toEqual({ encargado: { id: usuarios.bodega, nombre: 'Encargado de Bodega de ejemplo' }, correoEnviado: true })
    expect(finanzas).toMatchObject({
      orden: { estado: 'OP_DESPACHO_APROBADO' },
      saldoPendiente: '8.80',
      estadoPago: 'PARCIAL',
      puedeAprobar: false,
      puedeRechazar: false,
      // Los pagos se siguen registrando después de aprobar.
      puedeRegistrarPago: true,
    })
    expect(finanzas.decisiones.map((d) => [d.decision, d.saldoPendiente, d.por])).toEqual([
      ['APROBADO', '8.80', 'Administrador de ejemplo'],
      ['RECHAZADO', '13.80', 'Finanzas de ejemplo'],
    ])

    expect((await enBase.orden(orden.id)).estado).toBe('OP_DESPACHO_APROBADO')
    expect((await enBase.auditoria('ordenes_pedido', orden.id)).at(-1)).toMatchObject({
      accion: 'APROBAR_DESPACHO',
      usuario_id: usuarios.admin,
      datos_antes: { estado: 'OP_DESPACHO_RECHAZADO' },
      datos_despues: {
        estado: 'OP_DESPACHO_APROBADO',
        comentario: 'Cliente de confianza: paga el resto contra entrega',
        totalPagado: '5.00',
        saldoPendiente: '8.80',
        encargadoAvisadoId: usuarios.bodega,
      },
    })
  })

  it('al aprobar se avisa al encargado de la bodega: notificación en la app y correo (7.4, D13)', async () => {
    // Notificación en la campana del encargado.
    expect(await enBase.avisos(orden.id)).toEqual([
      {
        usuario_id: usuarios.bodega,
        tipo: 'DESPACHO_APROBADO',
        titulo: `Orden ${orden.numero} lista para despachar`,
        mensaje:
          `Finanzas aprobó el despacho de la orden ${orden.numero} desde Bodega Principal. ` +
          'Ya puedes prepararla y registrar la guía y el transportista. ' +
          'Comentario de Finanzas: Cliente de confianza: paga el resto contra entrega',
        leida: false,
      },
    ])
    const campana = await get('bodega', '/api/notificaciones')
    const { notificaciones } = campana.json() as { notificaciones: { tipo: string; entidad: string; entidadId: number }[] }
    expect(notificaciones).toContainEqual(
      expect.objectContaining({ tipo: 'DESPACHO_APROBADO', entidad: 'ordenes_pedido', entidadId: orden.id }),
    )
    // Nadie más recibe ese aviso.
    for (const username of ['finanzas', 'vendedor1', 'admin']) {
      const otra = (await get(username, '/api/notificaciones')).json() as { notificaciones: { tipo: string }[] }
      expect(otra.notificaciones.filter((n) => n.tipo === 'DESPACHO_APROBADO'), username).toEqual([])
    }

    // Correo al correo registrado en el usuario encargado, sin adjunto.
    expect(await enBase.correos(orden.id)).toEqual([
      {
        tipo: 'AVISO_BODEGA',
        destinatario: 'bodega@positronics.test',
        asunto: `Orden ${orden.numero} lista para despachar`,
        estado: 'ENVIADO',
        archivo_adjunto_id: null,
      },
    ])
    expect(entorno.correo.enviados).toHaveLength(1)
    expect(entorno.correo.enviados[0]).toMatchObject({
      destinatario: 'bodega@positronics.test',
      asunto: `Orden ${orden.numero} lista para despachar`,
      adjuntos: [],
    })
    expect(entorno.correo.enviados[0]?.texto).toContain(`Finanzas aprobó el despacho de la orden de pedido ${orden.numero}`)
    expect(entorno.correo.enviados[0]?.texto).toContain('Bodega Principal')

    // El correo queda en la bitácora de la orden y Bodega ya puede ver la orden.
    const bitacora = (await get('finanzas', `/api/ordenes/${orden.id}/correos`)).json() as {
      correos: { tipo: string; estado: string; adjunto: string | null }[]
    }
    expect(bitacora.correos.at(-1)).toMatchObject({ tipo: 'AVISO_BODEGA', estado: 'ENVIADO', adjunto: null })
    expect((await get('bodega', `/api/ordenes/${orden.id}`)).statusCode).toBe(200)
  })

  it('un despacho aprobado no se aprueba ni se rechaza otra vez: 409', async () => {
    const otraVez = await aprobar('finanzas', orden.id)
    expect(otraVez.statusCode).toBe(409)
    expect(error(otraVez).mensaje).toBe('El despacho de esta orden ya fue aprobado')

    const rechazo = await rechazar('finanzas', orden.id, 'Me arrepentí')
    expect(rechazo.statusCode).toBe(409)
    expect(error(rechazo).mensaje).toBe('El despacho de esta orden ya fue aprobado y no se puede rechazar')

    expect(await enBase.decisiones(orden.id)).toHaveLength(2)
    expect(await enBase.avisos(orden.id)).toHaveLength(1)
    expect(await enBase.correos(orden.id)).toHaveLength(1)
  })

  it('los pagos se siguen registrando después de aprobar; con saldo la orden sigue en la bandeja y al pagarse sale', async () => {
    expect((await bandeja()).find((o) => o.id === orden.id)).toMatchObject({
      estado: 'OP_DESPACHO_APROBADO',
      saldoPendiente: '8.80',
      grupo: 'CON_SALDO',
    })

    const respuesta = await pagar('finanzas', orden.id, pagoValido({ monto: '8.80' }))
    expect(respuesta.statusCode, respuesta.body).toBe(201)
    expect((respuesta.json() as { finanzas: Finanzas }).finanzas).toMatchObject({
      orden: { estado: 'OP_DESPACHO_APROBADO' },
      saldoPendiente: '0.00',
      estadoPago: 'PAGADO',
    })
    expect((await bandeja()).map((o) => o.id)).not.toContain(orden.id)
  })

  it('se puede aprobar sin ningún pago registrado y sin comentario (D34)', async () => {
    const sinPagos = await ordenRegistrada()
    const respuesta = await aprobar('multirol', sinPagos.id)
    expect(respuesta.statusCode, respuesta.body).toBe(200)

    expect((await enBase.orden(sinPagos.id)).estado).toBe('OP_DESPACHO_APROBADO')
    expect(await enBase.decisiones(sinPagos.id)).toEqual([
      { usuario_id: usuarios.multirol, decision: 'APROBADO', comentario: null, saldo_pendiente_al_aprobar: '13.80' },
    ])
    const [aviso] = await enBase.avisos(sinPagos.id)
    expect(aviso?.mensaje).not.toContain('Comentario de Finanzas')
  })

  it('la orden muestra a quien pueda verla lo pagado, el saldo y la decisión de Finanzas', async () => {
    for (const username of ['finanzas', 'contabilidad', 'vendedor1', 'bodega']) {
      const respuesta = await get(username, `/api/ordenes/${orden.id}`)
      expect(respuesta.statusCode, `${username}: ${respuesta.body}`).toBe(200)
      const detalle = (respuesta.json() as { orden: OrdenApi }).orden
      expect(detalle, username).toMatchObject({
        estado: 'OP_DESPACHO_APROBADO',
        finanzas: {
          totalPagado: '13.80',
          saldoPendiente: '0.00',
          estadoPago: 'PAGADO',
          despacho: { decision: 'APROBADO', por: 'Administrador de ejemplo', saldoPendiente: '8.80' },
        },
        // Solo Finanzas (y Admin) abren la pantalla de pagos.
        puedeGestionarPagos: username === 'finanzas',
      })
    }

    const enviada = await crearOrden([{ sku: 'CAB-001', cantidad: 1 }])
    const sinRegistro = (await get('finanzas', `/api/ordenes/${enviada.id}`)).json() as { orden: OrdenApi }
    expect(sinRegistro.orden).toMatchObject({ finanzas: null, puedeGestionarPagos: false })
  })
})

describe('El aviso a Bodega no detiene la aprobación', () => {
  it('si el correo no sale, el despacho queda aprobado y el correo en ERROR para reintentarlo', async () => {
    const orden = await ordenRegistrada()
    entorno.correo.fallarSi = (mensaje) => (mensaje.destinatario === 'bodega@positronics.test' ? 'Servidor de correo caído' : null)
    try {
      const respuesta = await aprobar('finanzas', orden.id)
      expect(respuesta.statusCode, respuesta.body).toBe(200)
      expect((respuesta.json() as Aprobacion).aviso).toMatchObject({ encargado: { id: usuarios.bodega }, correoEnviado: false })
    } finally {
      entorno.correo.fallarSi = null
    }

    expect((await enBase.orden(orden.id)).estado).toBe('OP_DESPACHO_APROBADO')
    expect(await enBase.correos(orden.id)).toMatchObject([{ tipo: 'AVISO_BODEGA', estado: 'ERROR' }])
    // La notificación en la app no depende del correo.
    expect(await enBase.avisos(orden.id)).toHaveLength(1)
  })

  it('si la bodega no tiene encargado, se aprueba sin aviso', async () => {
    const orden = await ordenRegistrada()
    const bodegaId = (await finanzasDe(orden.id)).bodega?.id ?? 0
    await entorno.db.updateTable('erp.bodegas').set({ encargado_usuario_id: null }).where('id', '=', bodegaId).execute()
    try {
      expect((await finanzasDe(orden.id)).bodega).toMatchObject({ encargado: null })
      const respuesta = await aprobar('finanzas', orden.id)
      expect(respuesta.statusCode, respuesta.body).toBe(200)
      expect((respuesta.json() as Aprobacion).aviso).toEqual({ encargado: null, correoEnviado: false })
    } finally {
      await entorno.db
        .updateTable('erp.bodegas')
        .set({ encargado_usuario_id: de(usuarios, 'bodega') })
        .where('id', '=', bodegaId)
        .execute()
    }

    expect((await enBase.orden(orden.id)).estado).toBe('OP_DESPACHO_APROBADO')
    expect(await enBase.avisos(orden.id)).toEqual([])
    expect(await enBase.correos(orden.id)).toEqual([])
  })
})
