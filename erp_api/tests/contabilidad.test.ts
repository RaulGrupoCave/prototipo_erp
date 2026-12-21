import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  MAX_PARTES,
  repartirEnPartes,
  resumenDePartes,
  validarCondicionDePago,
} from '../src/modules/contabilidad/partes-pago.ts'
import { BODEGAS, CLIENTES } from '../src/seeds/datos.ts'
import { sembrar } from '../src/seeds/index.ts'
import { borrarCotizaciones, cerrarPool } from './ayudas.ts'
import {
  type Cookies,
  type Entorno,
  type ErrorApi,
  iniciarSesion,
  pedir,
  prepararApi,
  restablecerUsuarios,
} from './ayudas-api.ts'

// ── Formas de las respuestas que se revisan ──────────────────────────────────
interface Opcion {
  id: number
  nombre: string
}
interface BodegaApi {
  id: number
  codigo: string
  nombre: string
  direccion: string | null
  esDefault: boolean
  encargado: Opcion | null
}
interface Registro {
  orden: { id: number; numero: string; estado: string; totalPagar: string }
  cliente: {
    id: number
    identificacion: string
    razonSocial: string
    direccion: string | null
    ciudad: string | null
    email: string
    telefono: string | null
    estado: 'PRE_REGISTRO' | 'REGISTRADO'
    datosCorregidos: boolean
    sri: { razonSocial: string; direccion: string | null; ciudad: string | null; email: string | null } | null
  }
  vendedor: Opcion
  tipoClienteId: number | null
  bodegaId: number | null
  opciones: { tiposCliente: Opcion[]; bodegas: BodegaApi[]; vendedores: Opcion[]; encargados: Opcion[] }
  limites: { minPartes: number; maxPartes: number }
  puedeRegistrar: boolean
  puedeCambiarVendedor: boolean
  puedeAgregarBodega: boolean
}
interface CalculoPartes {
  total: string
  suma: string
  diferencia: string
  estado: 'CUADRA' | 'FALTA' | 'SOBRA'
  partesIguales: string[]
}
interface OrdenApi {
  id: number
  numero: string
  estado: string
  totalPagar: string
  vendedor: Opcion
  cliente: { identificacion: string; estado: string }
  cotizacion: { id: number; numero: string; visible: boolean }
  registro: {
    tipoCliente: string | null
    bodega: { id: number; codigo: string; nombre: string }
    condicionPago: 'COMPLETO' | 'POR_PARTES'
    partes: { numero: number; monto: string }[]
    registradoPor: string | null
    registradoEn: string | null
    observacion: string | null
    vendedorAnterior: string | null
  } | null
  puedeRegistrarCliente: boolean
}
interface OrdenCreada {
  id: number
  numero: string
  cotizacionId: number
}

// ── Preparación ──────────────────────────────────────────────────────────────
let entorno: Entorno
const sesiones: Record<string, Cookies> = {}
const usuarios: Record<string, number> = {}
const producto: Record<string, number> = {}
const tipoCliente: Record<string, number> = {}
const bodega: Record<string, number> = {}
let ultimaCotizacionPrevia = 0

/** Contribuyente que el SRI de ejemplo conoce y que todavía no es cliente. */
const RUC_NUEVO = '1799900064001'
const NOMBRE_SEGUN_SRI = 'Tecnología del Valle Cía. Ltda. (ejemplo)'
/** Clientes del seed. */
const LOS_ANDES = '1799900056001' // REGISTRADO: Distribuidor, vendedor1, BOD-01
const MENDOZA = '1710000041001' // REGISTRADO: Mayorista, vendedor2, BOD-01
const PAREDES = '0910000025' // PRE_REGISTRO

const TODOS = ['admin', 'vendedor1', 'vendedor2', 'contabilidad', 'finanzas', 'bodega', 'multirol']
/** Registrar / revisar al cliente: Admin y Contabilidad (PLAN §2). */
const PUEDEN_REGISTRAR = ['admin', 'contabilidad', 'multirol']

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
  for (const fila of await entorno.db.selectFrom('erp.tipos_cliente').select(['id', 'nombre']).execute()) {
    tipoCliente[fila.nombre] = fila.id
  }
  for (const fila of await entorno.db.selectFrom('erp.bodegas').select(['id', 'codigo']).execute()) {
    bodega[fila.codigo] = fila.id
  }
  const ultima = await entorno.db
    .selectFrom('erp.cotizaciones')
    .select((eb) => eb.fn.max('id').as('id'))
    .executeTakeFirst()
  ultimaCotizacionPrevia = ultima?.id ?? 0
})

afterAll(async () => {
  // Se borra todo lo que crearon estas pruebas y se restauran clientes, bodegas y permisos del seed.
  const creadas = await entorno.db.selectFrom('erp.cotizaciones').select('id').where('id', '>', ultimaCotizacionPrevia).execute()
  await borrarCotizaciones(creadas.map((c) => c.id))
  await entorno.db.deleteFrom('erp.clientes').where('identificacion', '=', RUC_NUEVO).execute()
  await sembrar(entorno.db, { archivoCredenciales: null })
  await entorno.db
    .deleteFrom('erp.bodegas')
    .where('codigo', 'not in', BODEGAS.map((b) => b.codigo))
    .execute()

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

/** Datos de un cliente del seed, tal como los envía el vendedor en la cotización. */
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

/** Cotiza y aprueba como lo hace el vendedor: deja una orden de pedido en OP_ENVIADA. */
async function crearOrden(
  vendedor: string,
  cliente: Record<string, unknown>,
  items: { sku: string; cantidad: number }[],
): Promise<OrdenCreada> {
  const creada = await post(vendedor, '/api/cotizaciones', {
    cliente,
    descuentoPorcentaje: '0',
    items: items.map(({ sku, cantidad }) => ({ productoId: de(producto, sku), cantidad })),
  })
  expect(creada.statusCode, creada.body).toBe(201)
  const cotizacionId = (creada.json() as { cotizacion: { id: number } }).cotizacion.id

  const aprobada = await post(vendedor, `/api/cotizaciones/${cotizacionId}/aprobar`)
  expect(aprobada.statusCode, aprobada.body).toBe(200)
  return { ...(aprobada.json() as { orden: { id: number; numero: string } }).orden, cotizacionId }
}

async function registroDe(ordenId: number, username = 'contabilidad'): Promise<Registro> {
  const respuesta = await get(username, `/api/ordenes/${ordenId}/registro-cliente`)
  expect(respuesta.statusCode, respuesta.body).toBe(200)
  return (respuesta.json() as { registro: Registro }).registro
}

async function ordenDe(ordenId: number, username = 'contabilidad'): Promise<OrdenApi> {
  const respuesta = await get(username, `/api/ordenes/${ordenId}`)
  expect(respuesta.statusCode, respuesta.body).toBe(200)
  return (respuesta.json() as { orden: OrdenApi }).orden
}

/** Lo que envía la pantalla de registro: los datos del cliente tal como están + lo que asigna Contabilidad. */
function cuerpoDeRegistro(registro: Registro, cambios: Record<string, unknown> = {}) {
  const { razonSocial, direccion, ciudad, email, telefono } = registro.cliente
  return {
    cliente: { razonSocial, direccion, ciudad, email, telefono },
    tipoClienteId: registro.tipoClienteId ?? de(tipoCliente, 'Corporativo'),
    vendedorId: registro.vendedor.id,
    bodegaId: registro.bodegaId,
    condicionPago: 'COMPLETO',
    partes: [],
    observacion: null,
    ...cambios,
  }
}

const registrar = (username: string | null, ordenId: number, cuerpo: Record<string, unknown>) =>
  post(username, `/api/ordenes/${ordenId}/registro-cliente`, cuerpo)

const enBase = {
  orden: (id: number) =>
    entorno.db
      .selectFrom('erp.ordenes_pedido')
      .select(['estado', 'vendedor_id', 'bodega_id', 'condicion_pago', 'total_pagar'])
      .where('id', '=', id)
      .executeTakeFirstOrThrow(),
  cliente: (identificacion: string) =>
    entorno.db
      .selectFrom('erp.clientes')
      .select(['id', 'razon_social', 'email', 'telefono', 'estado', 'tipo_cliente_id', 'vendedor_id', 'bodega_id', 'registrado_por', 'registrado_en', 'datos_corregidos'])
      .where('identificacion', '=', identificacion)
      .executeTakeFirstOrThrow(),
  partes: (ordenId: number) =>
    entorno.db.selectFrom('erp.orden_partes_pago').select(['numero_parte', 'monto']).where('orden_id', '=', ordenId).orderBy('numero_parte').execute(),
  revisiones: (ordenId: number) =>
    entorno.db
      .selectFrom('erp.revisiones_contables')
      .select(['usuario_id', 'observacion', 'vendedor_anterior_id', 'vendedor_nuevo_id'])
      .where('orden_id', '=', ordenId)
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

// ── Reglas de las partes de pago (sin base de datos) ─────────────────────────
describe('Partes de pago: la suma debe igualar el total (PLAN §1.9, D28, D32)', () => {
  it('reparte el total en partes iguales; los centavos sobrantes van a la última', () => {
    expect(repartirEnPartes('100.00', 2)).toEqual(['50.00', '50.00'])
    expect(repartirEnPartes('100.00', 3)).toEqual(['33.33', '33.33', '33.34'])
    expect(repartirEnPartes('0.05', 3)).toEqual(['0.01', '0.01', '0.03'])
    for (const partes of [2, 3, 7, 12, 48]) {
      expect(resumenDePartes('157.14', repartirEnPartes('157.14', partes)).estado).toBe('CUADRA')
    }
  })

  it('no reparte con un número de partes no válido ni cuando el total no alcanza para todas', () => {
    expect(repartirEnPartes('100.00', 1)).toEqual([])
    expect(repartirEnPartes('100.00', MAX_PARTES + 1)).toEqual([])
    expect(repartirEnPartes('100.00', 2.5)).toEqual([])
    expect(repartirEnPartes('0.02', 3)).toEqual([])
  })

  it('dice cuánto suman las partes y cuánto falta o sobra', () => {
    expect(resumenDePartes('100.00', ['60.00', '40.00'])).toEqual({ total: '100.00', suma: '100.00', diferencia: '0.00', estado: 'CUADRA' })
    expect(resumenDePartes('100.00', ['60.00', '39.99'])).toEqual({ total: '100.00', suma: '99.99', diferencia: '0.01', estado: 'FALTA' })
    expect(resumenDePartes('100.00', ['60.00', '40.5'])).toEqual({ total: '100.00', suma: '100.50', diferencia: '0.50', estado: 'SOBRA' })
    // Sin float: 0.10 + 0.20 es exactamente 0.30.
    expect(resumenDePartes('0.30', ['0.10', '0.20']).estado).toBe('CUADRA')
  })

  it('pago COMPLETO: no lleva partes', () => {
    expect(validarCondicionDePago('100.00', 'COMPLETO', [])).toEqual({ valida: true, partes: [] })
    expect(validarCondicionDePago('100.00', 'COMPLETO', ['30.00', '70.00'])).toEqual({ valida: true, partes: [] })
  })

  it('pago POR_PARTES: al menos 2 partes, todas mayores que cero, que sumen el total', () => {
    expect(validarCondicionDePago('100.00', 'POR_PARTES', ['25', '25.5', '49.50'])).toEqual({
      valida: true,
      partes: ['25.00', '25.50', '49.50'],
    })
    expect(validarCondicionDePago('100.00', 'POR_PARTES', ['100.00'])).toEqual({
      valida: false,
      campos: { partes: 'Un pago por partes lleva al menos 2 partes' },
    })
    expect(validarCondicionDePago('100.00', 'POR_PARTES', [])).toMatchObject({ valida: false })
    expect(validarCondicionDePago('100.00', 'POR_PARTES', ['100.00', '0', '0.00'])).toEqual({
      valida: false,
      campos: { 'partes.1': 'El monto debe ser mayor que cero', 'partes.2': 'El monto debe ser mayor que cero' },
    })
    expect(validarCondicionDePago('1234.50', 'POR_PARTES', ['1000.00', '200.00'])).toEqual({
      valida: false,
      campos: { partes: 'Las partes suman $1.200,00 y el total de la orden es $1.234,50: faltan $34,50' },
    })
    expect(validarCondicionDePago('100.00', 'POR_PARTES', ['60.00', '40.01'])).toEqual({
      valida: false,
      campos: { partes: 'Las partes suman $100,01 y el total de la orden es $100,00: sobran $0,01' },
    })
  })
})

// ── Bandeja y pantalla de registro ───────────────────────────────────────────
describe('Bandeja de órdenes por registrar (6.1)', () => {
  let deVendedor1: OrdenCreada
  let deVendedor2: OrdenCreada

  const bandeja = async (username: string) => {
    const respuesta = await get(username, '/api/ordenes?estado=OP_ENVIADA')
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    return (respuesta.json() as { ordenes: { id: number; estado: string }[] }).ordenes
  }

  it('Contabilidad ve las órdenes OP_ENVIADA de todos los vendedores, de la más antigua a la más nueva', async () => {
    deVendedor1 = await crearOrden('vendedor1', clienteDelSeed(LOS_ANDES), [{ sku: 'CAB-001', cantidad: 1 }])
    deVendedor2 = await crearOrden('vendedor2', clienteDelSeed(MENDOZA), [{ sku: 'CAB-002', cantidad: 1 }])

    const ordenes = await bandeja('contabilidad')
    expect(ordenes.every((orden) => orden.estado === 'OP_ENVIADA')).toBe(true)
    const ids = ordenes.map((orden) => orden.id)
    expect(ids).toEqual([...ids].sort((a, b) => a - b))
    expect(ids).toEqual(expect.arrayContaining([deVendedor1.id, deVendedor2.id]))
  })

  it('una orden ya registrada sale de la bandeja y sigue en el listado general', async () => {
    const registro = await registroDe(deVendedor2.id)
    expect((await registrar('contabilidad', deVendedor2.id, cuerpoDeRegistro(registro))).statusCode).toBe(200)

    const pendientes = (await bandeja('contabilidad')).map((orden) => orden.id)
    expect(pendientes).toContain(deVendedor1.id)
    expect(pendientes).not.toContain(deVendedor2.id)

    const registradas = await get('contabilidad', '/api/ordenes?estado=OP_CLIENTE_REGISTRADO')
    expect((registradas.json() as { ordenes: { id: number }[] }).ordenes.map((o) => o.id)).toContain(deVendedor2.id)
    const todas = await get('contabilidad', '/api/ordenes')
    expect((todas.json() as { ordenes: { id: number }[] }).ordenes.map((o) => o.id)).toEqual(
      expect.arrayContaining([deVendedor1.id, deVendedor2.id]),
    )
  })

  it('el filtro no amplía lo que cada uno puede ver: el vendedor solo ve las suyas y Bodega ninguna (D21)', async () => {
    const delVendedor = (await bandeja('vendedor1')).map((orden) => orden.id)
    expect(delVendedor).toContain(deVendedor1.id)
    expect(delVendedor).not.toContain(deVendedor2.id)
    expect(await bandeja('bodega')).toEqual([])
  })

  it('un estado que no existe responde 400', async () => {
    const respuesta = await get('contabilidad', '/api/ordenes?estado=OP_INVENTADA')
    expect(respuesta.statusCode).toBe(400)
    expect(error(respuesta).campos).toEqual({ estado: 'Estado de orden no válido' })
  })
})

describe('Pantalla de registro: revisar lo que ingresó el vendedor (6.2)', () => {
  let ordenNueva: OrdenCreada

  it('solo Admin y Contabilidad: 403 para los demás roles, 401 sin sesión, 404 si la orden no existe', async () => {
    // El vendedor corrige el nombre que trajo el SRI: Contabilidad debe poder verlo.
    await post('vendedor1', '/api/sri/consultar', { identificacion: RUC_NUEVO })
    ordenNueva = await crearOrden(
      'vendedor1',
      {
        identificacion: RUC_NUEVO,
        razonSocial: 'Tec. del Valle',
        direccion: 'Av. Ficticia 245 y Pasaje B',
        ciudad: 'Sangolquí',
        email: 'compras@tecvalle.cliente.test',
        telefono: '0220000500',
      },
      [{ sku: 'CAB-001', cantidad: 2 }],
    )
    const url = `/api/ordenes/${ordenNueva.id}/registro-cliente`

    for (const username of TODOS) {
      const esperado = PUEDEN_REGISTRAR.includes(username) ? 200 : 403
      expect((await get(username, url)).statusCode, `${username} en GET`).toBe(esperado)
      // Sin permiso se rechaza antes de mirar los datos; con permiso, llega a la validación.
      expect((await post(username, url, {})).statusCode, `${username} en POST`).toBe(esperado === 200 ? 400 : 403)
      expect((await post(username, `${url}/partes`, { partes: [] })).statusCode, `${username} en partes`).toBe(esperado)
    }
    expect((await get(null, url)).statusCode).toBe(401)
    expect((await post(null, url, {})).statusCode).toBe(401)
    expect((await get('contabilidad', '/api/ordenes/999999/registro-cliente')).statusCode).toBe(404)
    expect((await post('contabilidad', '/api/ordenes/999999/registro-cliente/partes', { partes: [] })).statusCode).toBe(404)
  })

  it('cliente nuevo: precarga el vendedor de la orden y la bodega por defecto; muestra lo que dijo el SRI', async () => {
    const registro = await registroDe(ordenNueva.id)

    expect(registro).toMatchObject({
      orden: { id: ordenNueva.id, numero: ordenNueva.numero, estado: 'OP_ENVIADA', totalPagar: '13.80' },
      cliente: {
        identificacion: RUC_NUEVO,
        razonSocial: 'Tec. del Valle',
        email: 'compras@tecvalle.cliente.test',
        telefono: '0220000500',
        estado: 'PRE_REGISTRO',
        datosCorregidos: true,
        sri: { razonSocial: NOMBRE_SEGUN_SRI, direccion: 'Av. Ficticia 245 y Pasaje B', ciudad: 'Sangolquí', email: null },
      },
      vendedor: { id: usuarios.vendedor1 },
      tipoClienteId: null,
      bodegaId: de(bodega, 'BOD-01'),
      limites: { minPartes: 2, maxPartes: MAX_PARTES },
      puedeRegistrar: true,
      puedeCambiarVendedor: true,
      puedeAgregarBodega: true,
    })
  })

  it('trae las listas para elegir: tipos de cliente, bodegas (la de por defecto primero), vendedores y encargados', async () => {
    const { opciones } = await registroDe(ordenNueva.id)

    expect(opciones.tiposCliente.map((tipo) => tipo.nombre)).toEqual(['Consumidor final', 'Corporativo', 'Distribuidor', 'Mayorista'])
    expect(opciones.bodegas.map((b) => [b.codigo, b.esDefault])).toEqual([
      ['BOD-01', true],
      ['BOD-02', false],
    ])
    expect(opciones.bodegas[0]?.encargado).toEqual({ id: usuarios.bodega, nombre: 'Encargado de Bodega de ejemplo' })
    // Solo usuarios activos con el rol: ni el Admin ni Contabilidad son vendedores.
    expect(opciones.vendedores.map((v) => v.id).sort()).toEqual([usuarios.vendedor1, usuarios.vendedor2].sort())
    expect(opciones.encargados.map((e) => e.id)).toEqual([usuarios.bodega])
  })

  it('un vendedor desactivado deja de ofrecerse', async () => {
    await entorno.db.updateTable('erp.usuarios').set({ activo: false }).where('id', '=', de(usuarios, 'vendedor2')).execute()
    try {
      const { opciones } = await registroDe(ordenNueva.id)
      expect(opciones.vendedores.map((v) => v.id)).toEqual([usuarios.vendedor1])
    } finally {
      await entorno.db.updateTable('erp.usuarios').set({ activo: true }).where('id', '=', de(usuarios, 'vendedor2')).execute()
    }
  })

  it('cliente ya registrado: precarga su tipo de cliente y su bodega', async () => {
    await entorno.db
      .updateTable('erp.clientes')
      .set({ bodega_id: de(bodega, 'BOD-02') })
      .where('identificacion', '=', LOS_ANDES)
      .execute()
    const orden = await crearOrden('vendedor1', clienteDelSeed(LOS_ANDES), [{ sku: 'CAB-003', cantidad: 1 }])

    expect(await registroDe(orden.id)).toMatchObject({
      cliente: { identificacion: LOS_ANDES, estado: 'REGISTRADO', datosCorregidos: false },
      tipoClienteId: de(tipoCliente, 'Distribuidor'),
      bodegaId: de(bodega, 'BOD-02'),
    })
  })

  it('si la cotización la hizo un Administrador, él aparece como vendedor de la orden y se puede conservar', async () => {
    const orden = await crearOrden('admin', clienteDelSeed(LOS_ANDES), [{ sku: 'CAB-003', cantidad: 1 }])
    const registro = await registroDe(orden.id, 'admin')

    expect(registro.vendedor.id).toBe(usuarios.admin)
    expect(registro.opciones.vendedores[0]).toEqual(registro.vendedor)

    const respuesta = await registrar('admin', orden.id, cuerpoDeRegistro(registro))
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    expect((await enBase.orden(orden.id)).vendedor_id).toBe(usuarios.admin)
  })

  it('vista previa de las partes: suma, lo que falta o sobra y el reparto en partes iguales, sin guardar', async () => {
    const url = `/api/ordenes/${ordenNueva.id}/registro-cliente/partes`
    const calcular = async (partes: unknown[]) => {
      const respuesta = await post('contabilidad', url, { partes })
      expect(respuesta.statusCode, respuesta.body).toBe(200)
      return (respuesta.json() as { calculo: CalculoPartes }).calculo
    }

    // Total de la orden: 13.80. Un campo vacío cuenta como cero.
    expect(await calcular(['5', ''])).toEqual({ total: '13.80', suma: '5.00', diferencia: '8.80', estado: 'FALTA', partesIguales: ['6.90', '6.90'] })
    expect(await calcular(['6.90', 6.9])).toMatchObject({ suma: '13.80', diferencia: '0.00', estado: 'CUADRA' })
    expect(await calcular(['10', '5', '1.25'])).toMatchObject({ suma: '16.25', diferencia: '2.45', estado: 'SOBRA', partesIguales: ['4.60', '4.60', '4.60'] })
    expect(await calcular([])).toMatchObject({ suma: '0.00', estado: 'FALTA', partesIguales: [] })

    const invalido = await post('contabilidad', url, { partes: ['5', 'doce', '1.234'] })
    expect(invalido.statusCode).toBe(400)
    expect(error(invalido).campos).toEqual({
      'partes.1': 'Monto no válido: usa hasta 2 decimales',
      'partes.2': 'Monto no válido: usa hasta 2 decimales',
    })
    expect(await enBase.partes(ordenNueva.id)).toEqual([])
  })

  // ── Registrar (6.2–6.4) ──
  describe('Registrar al cliente de la orden (6.2–6.4)', () => {
    it('exige tipo de cliente, vendedor, bodega, condición de pago y los datos del cliente', async () => {
      const vacio = await registrar('contabilidad', ordenNueva.id, {})
      expect(vacio.statusCode).toBe(400)
      expect(error(vacio).campos).toEqual({
        cliente: 'Ingresa los datos del cliente',
        tipoClienteId: 'Elige el tipo de cliente',
        vendedorId: 'Elige el vendedor',
        bodegaId: 'Elige la bodega',
        condicionPago: 'Indica si el cliente paga completo o por partes',
      })

      const registro = await registroDe(ordenNueva.id)
      const malosDatos = await registrar(
        'contabilidad',
        ordenNueva.id,
        cuerpoDeRegistro(registro, {
          cliente: { ...registro.cliente, razonSocial: ' ', email: 'no-es-correo' },
          condicionPago: 'A_CREDITO',
        }),
      )
      expect(error(malosDatos).campos).toEqual({
        'cliente.razonSocial': 'Ingresa el nombre o la razón social',
        'cliente.email': 'Correo no válido',
        condicionPago: 'Indica si el cliente paga completo o por partes',
      })
    })

    it('tipo de cliente, bodega y vendedor deben ser de las listas', async () => {
      const registro = await registroDe(ordenNueva.id)
      const respuesta = await registrar(
        'contabilidad',
        ordenNueva.id,
        cuerpoDeRegistro(registro, {
          tipoClienteId: 999999,
          bodegaId: 999999,
          // Finanzas existe y está activo, pero no es vendedor.
          vendedorId: usuarios.finanzas,
        }),
      )
      expect(respuesta.statusCode).toBe(400)
      expect(error(respuesta).campos).toEqual({
        tipoClienteId: 'Elige un tipo de cliente de la lista',
        bodegaId: 'Elige una bodega de la lista',
        vendedorId: 'Elige un vendedor activo de la lista',
      })
    })

    it('por partes: rechaza una sola parte, un monto en cero y partes que no suman el total; no guarda nada', async () => {
      const registro = await registroDe(ordenNueva.id)
      const conPartes = (partes: unknown[]) =>
        registrar('contabilidad', ordenNueva.id, cuerpoDeRegistro(registro, { condicionPago: 'POR_PARTES', partes }))

      expect(error(await conPartes(['13.80'])).campos).toEqual({ partes: 'Un pago por partes lleva al menos 2 partes' })
      expect(error(await conPartes([])).campos).toEqual({ partes: 'Un pago por partes lleva al menos 2 partes' })
      expect(error(await conPartes(['13.80', '0'])).campos).toEqual({ 'partes.1': 'El monto debe ser mayor que cero' })
      expect(error(await conPartes(['10', '3'])).campos).toEqual({
        partes: 'Las partes suman $13,00 y el total de la orden es $13,80: faltan $0,80',
      })
      expect(error(await conPartes(['10', '3.81'])).campos).toEqual({
        partes: 'Las partes suman $13,81 y el total de la orden es $13,80: sobran $0,01',
      })
      expect(error(await conPartes(['10', '-3.80'])).campos).toEqual({ 'partes.1': 'Monto no válido: usa hasta 2 decimales' })
      expect((await conPartes(Array.from({ length: 13 }, () => '1'))).statusCode).toBe(400)

      expect(await enBase.orden(ordenNueva.id)).toMatchObject({ estado: 'OP_ENVIADA', bodega_id: null, condicion_pago: null })
      expect(await enBase.cliente(RUC_NUEVO)).toMatchObject({ estado: 'PRE_REGISTRO', tipo_cliente_id: null })
      expect(await enBase.partes(ordenNueva.id)).toEqual([])
      expect(await enBase.revisiones(ordenNueva.id)).toEqual([])
    })

    it('pago completo: el cliente queda REGISTRADO y la orden pasa a OP_CLIENTE_REGISTRADO', async () => {
      const registro = await registroDe(ordenNueva.id)
      const correosAntes = await entorno.db.selectFrom('erp.correos_salientes').select('id').where('orden_id', '=', ordenNueva.id).execute()

      const respuesta = await registrar(
        'contabilidad',
        ordenNueva.id,
        cuerpoDeRegistro(registro, {
          // Contabilidad deja el nombre como lo tiene el SRI y completa el teléfono.
          cliente: { ...registro.cliente, razonSocial: NOMBRE_SEGUN_SRI, telefono: '0220000777', email: 'Pagos@TecValle.cliente.test' },
          tipoClienteId: de(tipoCliente, 'Mayorista'),
          bodegaId: de(bodega, 'BOD-02'),
          condicionPago: 'COMPLETO',
          // En un pago completo las partes no cuentan.
          partes: ['1.00', '2.00'],
          observacion: '  Cliente nuevo, datos verificados por teléfono  ',
        }),
      )
      expect(respuesta.statusCode, respuesta.body).toBe(200)
      expect(respuesta.json()).toEqual({ orden: { id: ordenNueva.id, numero: ordenNueva.numero, estado: 'OP_CLIENTE_REGISTRADO' } })

      expect(await enBase.orden(ordenNueva.id)).toMatchObject({
        estado: 'OP_CLIENTE_REGISTRADO',
        vendedor_id: usuarios.vendedor1,
        bodega_id: de(bodega, 'BOD-02'),
        condicion_pago: 'COMPLETO',
        total_pagar: '13.80',
      })
      expect(await enBase.partes(ordenNueva.id)).toEqual([])

      const cliente = await enBase.cliente(RUC_NUEVO)
      expect(cliente).toMatchObject({
        razon_social: NOMBRE_SEGUN_SRI,
        email: 'pagos@tecvalle.cliente.test',
        telefono: '0220000777',
        estado: 'REGISTRADO',
        tipo_cliente_id: de(tipoCliente, 'Mayorista'),
        vendedor_id: usuarios.vendedor1,
        bodega_id: de(bodega, 'BOD-02'),
        registrado_por: usuarios.contabilidad,
        // Ya coincide con lo que respondió el SRI.
        datos_corregidos: false,
      })
      expect(cliente.registrado_en).toBeInstanceOf(Date)

      expect(await enBase.revisiones(ordenNueva.id)).toEqual([
        {
          usuario_id: usuarios.contabilidad,
          observacion: 'Cliente nuevo, datos verificados por teléfono',
          vendedor_anterior_id: null,
          vendedor_nuevo_id: null,
        },
      ])

      // Registrar no envía correos ni avisos nuevos (pregunta 34 de PLAN §6).
      const correosDespues = await entorno.db.selectFrom('erp.correos_salientes').select('id').where('orden_id', '=', ordenNueva.id).execute()
      expect(correosDespues).toEqual(correosAntes)
    })

    it('la orden muestra a quien pueda verla lo que definió Contabilidad', async () => {
      for (const username of ['contabilidad', 'finanzas', 'vendedor1']) {
        const orden = await ordenDe(ordenNueva.id, username)
        expect(orden, username).toMatchObject({
          estado: 'OP_CLIENTE_REGISTRADO',
          cliente: { identificacion: RUC_NUEVO, estado: 'REGISTRADO' },
          cotizacion: { id: ordenNueva.cotizacionId, visible: true },
          registro: {
            tipoCliente: 'Mayorista',
            bodega: { id: de(bodega, 'BOD-02'), codigo: 'BOD-02', nombre: 'Bodega Secundaria' },
            condicionPago: 'COMPLETO',
            partes: [],
            registradoPor: 'Contabilidad de ejemplo',
            observacion: 'Cliente nuevo, datos verificados por teléfono',
            vendedorAnterior: null,
          },
          puedeRegistrarCliente: false,
        })
        expect(orden.registro?.registradoEn).toEqual(expect.any(String))
      }
    })

    it('queda en la auditoría: el registro del cliente y el cambio de estado de la orden', async () => {
      const deLaOrden = await enBase.auditoria('ordenes_pedido', ordenNueva.id)
      expect(deLaOrden.at(-1)).toMatchObject({
        accion: 'REGISTRAR_CLIENTE',
        usuario_id: usuarios.contabilidad,
        datos_antes: { estado: 'OP_ENVIADA', vendedorId: usuarios.vendedor1 },
        datos_despues: {
          estado: 'OP_CLIENTE_REGISTRADO',
          tipoClienteId: de(tipoCliente, 'Mayorista'),
          vendedorId: usuarios.vendedor1,
          bodegaId: de(bodega, 'BOD-02'),
          condicionPago: 'COMPLETO',
          partes: [],
        },
      })

      const { id: clienteId } = await enBase.cliente(RUC_NUEVO)
      expect((await enBase.auditoria('clientes', clienteId)).at(-1)).toMatchObject({
        accion: 'REGISTRAR',
        usuario_id: usuarios.contabilidad,
        datos_antes: { estado: 'PRE_REGISTRO', razonSocial: 'Tec. del Valle', tipoClienteId: null, bodegaId: null },
        datos_despues: { estado: 'REGISTRADO', razonSocial: NOMBRE_SEGUN_SRI, tipoClienteId: de(tipoCliente, 'Mayorista') },
      })
    })

    it('una orden ya registrada no se registra otra vez: 409', async () => {
      const registro = await registroDe(ordenNueva.id)
      expect(registro.puedeRegistrar).toBe(false)

      const respuesta = await registrar('contabilidad', ordenNueva.id, cuerpoDeRegistro(registro, { bodegaId: de(bodega, 'BOD-01') }))
      expect(respuesta.statusCode).toBe(409)
      expect(error(respuesta).mensaje).toBe('El cliente de esta orden ya fue registrado por Contabilidad')
      expect((await enBase.orden(ordenNueva.id)).bodega_id).toBe(de(bodega, 'BOD-02'))
      expect(await enBase.revisiones(ordenNueva.id)).toHaveLength(1)
    })

    it('pago por partes: guarda el número de partes y el monto de cada una (D32)', async () => {
      // 39.90 + 6.90 = 46.80
      const orden = await crearOrden('vendedor1', clienteDelSeed(PAREDES), [
        { sku: 'AUD-001', cantidad: 1 },
        { sku: 'CAB-001', cantidad: 1 },
      ])
      const registro = await registroDe(orden.id, 'multirol')
      expect(registro.orden.totalPagar).toBe('46.80')

      const respuesta = await registrar(
        'multirol',
        orden.id,
        cuerpoDeRegistro(registro, {
          tipoClienteId: de(tipoCliente, 'Consumidor final'),
          condicionPago: 'POR_PARTES',
          partes: ['20', 16.8, '10.00'],
        }),
      )
      expect(respuesta.statusCode, respuesta.body).toBe(200)

      expect(await enBase.orden(orden.id)).toMatchObject({ estado: 'OP_CLIENTE_REGISTRADO', condicion_pago: 'POR_PARTES' })
      expect(await enBase.partes(orden.id)).toEqual([
        { numero_parte: 1, monto: '20.00' },
        { numero_parte: 2, monto: '16.80' },
        { numero_parte: 3, monto: '10.00' },
      ])
      expect((await ordenDe(orden.id, 'finanzas')).registro).toMatchObject({
        tipoCliente: 'Consumidor final',
        condicionPago: 'POR_PARTES',
        partes: [
          { numero: 1, monto: '20.00' },
          { numero: 2, monto: '16.80' },
          { numero: 3, monto: '10.00' },
        ],
        registradoPor: 'Contabilidad y Finanzas de ejemplo',
      })
      expect(await enBase.cliente(PAREDES)).toMatchObject({ estado: 'REGISTRADO', registrado_por: usuarios.multirol })
    })

    it('un cliente que ya estaba registrado conserva quién y cuándo lo registró; la revisión queda como edición', async () => {
      const antes = await enBase.cliente(LOS_ANDES)
      const orden = await crearOrden('vendedor1', clienteDelSeed(LOS_ANDES), [{ sku: 'CAB-001', cantidad: 3 }])
      const registro = await registroDe(orden.id, 'admin')

      const respuesta = await registrar(
        'admin',
        orden.id,
        cuerpoDeRegistro(registro, { tipoClienteId: de(tipoCliente, 'Corporativo'), bodegaId: de(bodega, 'BOD-01') }),
      )
      expect(respuesta.statusCode, respuesta.body).toBe(200)

      const despues = await enBase.cliente(LOS_ANDES)
      expect(despues).toMatchObject({
        estado: 'REGISTRADO',
        tipo_cliente_id: de(tipoCliente, 'Corporativo'),
        bodega_id: de(bodega, 'BOD-01'),
        registrado_por: antes.registrado_por,
      })
      expect(despues.registrado_por).not.toBe(usuarios.admin)
      expect(despues.registrado_en).toEqual(antes.registrado_en)
      expect((await enBase.auditoria('clientes', despues.id)).at(-1)).toMatchObject({ accion: 'EDITAR', usuario_id: usuarios.admin })
      expect(await enBase.revisiones(orden.id)).toMatchObject([{ usuario_id: usuarios.admin }])
    })
  })
})

describe('Cambiar el vendedor asignado (6.2, solo Contabilidad / Admin)', () => {
  let orden: OrdenCreada

  it('la orden y el cliente pasan al vendedor nuevo y la revisión guarda quién era antes', async () => {
    orden = await crearOrden('vendedor1', clienteDelSeed(MENDOZA), [{ sku: 'SOP-001', cantidad: 1 }])
    const registro = await registroDe(orden.id)
    expect(registro.vendedor.id).toBe(usuarios.vendedor1)

    const respuesta = await registrar('contabilidad', orden.id, cuerpoDeRegistro(registro, { vendedorId: usuarios.vendedor2 }))
    expect(respuesta.statusCode, respuesta.body).toBe(200)

    expect((await enBase.orden(orden.id)).vendedor_id).toBe(usuarios.vendedor2)
    expect((await enBase.cliente(MENDOZA)).vendedor_id).toBe(usuarios.vendedor2)
    expect(await enBase.revisiones(orden.id)).toMatchObject([
      { vendedor_anterior_id: usuarios.vendedor1, vendedor_nuevo_id: usuarios.vendedor2 },
    ])
    expect((await enBase.auditoria('ordenes_pedido', orden.id)).at(-1)).toMatchObject({
      accion: 'REGISTRAR_CLIENTE',
      datos_antes: { vendedorId: usuarios.vendedor1 },
      datos_despues: { vendedorId: usuarios.vendedor2 },
    })
  })

  it('el vendedor nuevo ve la orden y el anterior deja de verla (D21); la cotización sigue siendo de quien la hizo', async () => {
    const paraElNuevo = await ordenDe(orden.id, 'vendedor2')
    expect(paraElNuevo).toMatchObject({
      vendedor: { id: usuarios.vendedor2 },
      cotizacion: { id: orden.cotizacionId, visible: false },
      registro: { vendedorAnterior: 'Vendedor Uno de ejemplo' },
    })
    expect((await get('vendedor1', `/api/ordenes/${orden.id}`)).statusCode).toBe(404)

    expect((await get('vendedor2', `/api/cotizaciones/${orden.cotizacionId}`)).statusCode).toBe(404)
    expect((await get('vendedor1', `/api/cotizaciones/${orden.cotizacionId}`)).statusCode).toBe(200)
    expect((await ordenDe(orden.id, 'contabilidad')).cotizacion.visible).toBe(true)
  })

  it('sin el permiso de cambiar el vendedor solo se puede conservar el que tiene la orden: 403', async () => {
    const otra = await crearOrden('vendedor1', clienteDelSeed(MENDOZA), [{ sku: 'SOP-001', cantidad: 2 }])
    const quitar = (codigo: string) =>
      entorno.db
        .deleteFrom('erp.rol_permisos')
        .where('rol_id', '=', (eb) => eb.selectFrom('erp.roles').select('id').where('codigo', '=', 'CONTABILIDAD'))
        .where('permiso_id', '=', (eb) => eb.selectFrom('erp.permisos').select('id').where('codigo', '=', codigo))
        .execute()

    await quitar('orden.cambiar_vendedor')
    try {
      const registro = await registroDe(otra.id)
      expect(registro.puedeCambiarVendedor).toBe(false)

      const cambiando = await registrar('contabilidad', otra.id, cuerpoDeRegistro(registro, { vendedorId: usuarios.vendedor2 }))
      expect(cambiando.statusCode).toBe(403)
      expect((await enBase.orden(otra.id)).estado).toBe('OP_ENVIADA')

      // Sin poder definir la condición de pago tampoco se registra (D28).
      await quitar('orden.condicion_pago')
      expect((await registroDe(otra.id)).puedeRegistrar).toBe(false)
      expect((await registrar('contabilidad', otra.id, cuerpoDeRegistro(registro))).statusCode).toBe(403)
    } finally {
      await sembrar(entorno.db, { archivoCredenciales: null })
      await restablecerUsuarios(entorno.db)
      for (const username of TODOS) sesiones[username] = await iniciarSesion(entorno.app, username)
    }

    const registro = await registroDe(otra.id)
    expect((await registrar('contabilidad', otra.id, cuerpoDeRegistro(registro))).statusCode).toBe(200)
  })
})

describe('Agregar bodegas (6.2: "se pueden agregar más")', () => {
  let orden: OrdenCreada
  let nueva: BodegaApi

  it('gestionar bodegas: Admin y Contabilidad; 403 para los demás y 401 sin sesión (PLAN §2)', async () => {
    for (const username of TODOS) {
      const esperado = PUEDEN_REGISTRAR.includes(username) ? 400 : 403
      expect((await post(username, '/api/bodegas', {})).statusCode, username).toBe(esperado)
    }
    expect((await post(null, '/api/bodegas', {})).statusCode).toBe(401)
  })

  it('pide el nombre y un encargado con el rol de Bodega', async () => {
    expect(error(await post('contabilidad', '/api/bodegas', {})).campos).toEqual({
      nombre: 'Ingresa el nombre de la bodega',
      encargadoUsuarioId: 'Elige al encargado de la bodega',
    })
    const sinRol = await post('contabilidad', '/api/bodegas', { nombre: 'Bodega Norte', encargadoUsuarioId: usuarios.vendedor1 })
    expect(sinRol.statusCode).toBe(400)
    expect(error(sinRol).campos).toEqual({ encargadoUsuarioId: 'Elige un usuario activo con el rol de Bodega' })
  })

  it('crea la bodega con el siguiente código y queda disponible para registrar', async () => {
    const respuesta = await post('contabilidad', '/api/bodegas', {
      nombre: '  Bodega Norte  ',
      direccion: 'Av. Supuesta 900, Ibarra',
      encargadoUsuarioId: usuarios.bodega,
    })
    expect(respuesta.statusCode, respuesta.body).toBe(201)
    nueva = (respuesta.json() as { bodega: BodegaApi }).bodega
    expect(nueva).toMatchObject({
      codigo: 'BOD-03',
      nombre: 'Bodega Norte',
      direccion: 'Av. Supuesta 900, Ibarra',
      esDefault: false,
      encargado: { id: usuarios.bodega },
    })
    expect((await enBase.auditoria('bodegas', nueva.id)).at(-1)).toMatchObject({
      accion: 'CREAR',
      usuario_id: usuarios.contabilidad,
      datos_despues: { codigo: 'BOD-03', nombre: 'Bodega Norte', encargadoUsuarioId: usuarios.bodega },
    })

    orden = await crearOrden('vendedor1', clienteDelSeed(LOS_ANDES), [{ sku: 'SOP-002', cantidad: 1 }])
    const registro = await registroDe(orden.id)
    expect(registro.opciones.bodegas.map((b) => b.codigo)).toEqual(['BOD-01', 'BOD-02', 'BOD-03'])
    // La bodega por defecto sigue siendo la misma.
    expect(registro.opciones.bodegas.filter((b) => b.esDefault).map((b) => b.codigo)).toEqual(['BOD-01'])

    expect((await registrar('contabilidad', orden.id, cuerpoDeRegistro(registro, { bodegaId: nueva.id }))).statusCode).toBe(200)
    expect((await ordenDe(orden.id)).registro?.bodega).toEqual({ id: nueva.id, codigo: 'BOD-03', nombre: 'Bodega Norte' })
  })

  it('no admite dos bodegas con el mismo nombre: 409', async () => {
    const repetida = await post('admin', '/api/bodegas', { nombre: 'bodega norte', encargadoUsuarioId: usuarios.bodega })
    expect(repetida.statusCode).toBe(409)
    expect(error(repetida).campos).toEqual({ nombre: 'Ya existe una bodega con ese nombre' })

    const otra = await post('admin', '/api/bodegas', { nombre: 'Bodega Sur', encargadoUsuarioId: usuarios.bodega })
    expect((otra.json() as { bodega: BodegaApi }).bodega).toMatchObject({ codigo: 'BOD-04', direccion: null })
  })

  it('una bodega desactivada ya no se puede asignar', async () => {
    const pendiente = await crearOrden('vendedor1', clienteDelSeed(LOS_ANDES), [{ sku: 'SOP-002', cantidad: 2 }])
    await entorno.db.updateTable('erp.bodegas').set({ activo: false }).where('id', '=', nueva.id).execute()

    const registro = await registroDe(pendiente.id)
    expect(registro.opciones.bodegas.map((b) => b.codigo)).not.toContain('BOD-03')
    // El cliente tenía esa bodega: al no estar disponible se precarga la de por defecto.
    expect(registro.bodegaId).toBe(de(bodega, 'BOD-01'))

    const respuesta = await registrar('contabilidad', pendiente.id, cuerpoDeRegistro(registro, { bodegaId: nueva.id }))
    expect(respuesta.statusCode).toBe(400)
    expect(error(respuesta).campos).toEqual({ bodegaId: 'Elige una bodega de la lista' })
  })
})
