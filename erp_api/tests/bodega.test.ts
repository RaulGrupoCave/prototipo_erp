import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { alcanceIncluye } from '../src/modules/auth/visibilidad.ts'
import { ordenDeEmpaque } from '../src/modules/bodega/empaque.ts'
import { CLIENTES } from '../src/seeds/datos.ts'
import { sembrar } from '../src/seeds/index.ts'
import { borrarCotizaciones, cerrarPool } from './ayudas.ts'
import { type Cookies, type Entorno, type ErrorApi, iniciarSesion, pedir, pedirConArchivo, prepararApi, restablecerUsuarios } from './ayudas-api.ts'

// ── Formas de las respuestas que se revisan ──────────────────────────────────
interface Opcion {
  id: number
  nombre: string
}
interface Despacho {
  id: number
  transportista: string
  numeroGuia: string
  observacion: string | null
  bodega: { id: number; codigo: string; nombre: string }
  por: string
  en: string
}
interface Empaque {
  orden: { id: number; numero: string; estado: string; creadaEn: string }
  cliente: {
    id: number
    tipoIdentificacion: string
    identificacion: string
    nombre: string
    direccion: string | null
    ciudad: string | null
    telefono: string | null
  }
  vendedor: Opcion
  bodega: { id: number; codigo: string; nombre: string; direccion: string | null } | null
  aprobacion: { por: string; en: string; comentario: string | null } | null
  sueltos: { productoId: number; sku: string; nombre: string; cantidad: number }[]
  boxes: {
    tipo: 'PREESTABLECIDA' | 'PERSONALIZADA'
    nombre: string
    cantidad: number
    unidadesPorBox: number
    items: { productoId: number; sku: string; nombre: string; cantidad: number; cantidadTotal: number }[]
  }[]
  productos: { productoId: number; sku: string; nombre: string; sueltas: number; enBoxes: number; total: number }[]
  totales: { unidades: number; boxes: number; productosDistintos: number }
  despacho: Despacho | null
  puedeDespachar: boolean
}
interface EnBandeja {
  id: number
  numero: string
  estado: string
  cliente: { id: number; identificacion: string; nombre: string; ciudad: string | null }
  vendedor: Opcion
  bodega: { id: number; codigo: string; nombre: string } | null
  aprobacion: { por: string; en: string; comentario: string | null }
  unidades: number
  boxes: number
}
interface OrdenApi {
  id: number
  estado: string
  despacho: Despacho | null
  puedeVerEmpaque: boolean
  puedeDespachar: boolean
}
interface OrdenCreada {
  id: number
  numero: string
}
interface Contenido {
  items?: { sku: string; cantidad: number }[]
  boxes?: {
    codigo?: string
    nombre?: string
    cantidad: number
    precioUnitario?: string
    items: { sku: string; cantidad: number }[]
  }[]
}

// ── Preparación ──────────────────────────────────────────────────────────────
let entorno: Entorno
const sesiones: Record<string, Cookies> = {}
const usuarios: Record<string, number> = {}
const producto: Record<string, number> = {}
const posiBox: Record<string, number> = {}
let tipoClienteId = 0
let formaPagoId = 0
let bodegaPrincipalId = 0
let ultimaCotizacionPrevia = 0

const LOS_ANDES = '1799900056001'
const TODOS = ['admin', 'vendedor1', 'vendedor2', 'contabilidad', 'finanzas', 'bodega', 'multirol']
/** Despachar (guía y transportista): Admin y Bodega (PLAN §2). */
const DE_BODEGA = ['admin', 'bodega']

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
  for (const fila of await entorno.db.selectFrom('catalogo.posi_box_preestablecidas').select(['id', 'codigo']).execute()) {
    posiBox[fila.codigo] = fila.id
  }
  tipoClienteId = (await entorno.db.selectFrom('erp.tipos_cliente').select('id').orderBy('id').executeTakeFirstOrThrow()).id
  formaPagoId = (await entorno.db.selectFrom('erp.formas_pago').select('id').orderBy('id').executeTakeFirstOrThrow()).id
  bodegaPrincipalId = (
    await entorno.db.selectFrom('erp.bodegas').select('id').where('codigo', '=', 'BOD-01').executeTakeFirstOrThrow()
  ).id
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

/** Cotiza y aprueba como el vendedor: deja una orden en OP_ENVIADA. */
async function crearOrden({ items = [], boxes = [] }: Contenido, vendedor = 'vendedor1'): Promise<OrdenCreada> {
  const cliente = CLIENTES.find((c) => c.identificacion === LOS_ANDES)
  if (!cliente) throw new Error('El seed no tiene al cliente de las pruebas')
  const lineas = (lista: { sku: string; cantidad: number }[]) =>
    lista.map(({ sku, cantidad }) => ({ productoId: de(producto, sku), cantidad }))

  const creada = await post(vendedor, '/api/cotizaciones', {
    cliente: {
      identificacion: cliente.identificacion,
      razonSocial: cliente.razon_social,
      direccion: cliente.direccion,
      ciudad: cliente.ciudad,
      email: cliente.email,
      telefono: cliente.telefono,
    },
    descuentoPorcentaje: '0',
    items: lineas(items),
    boxes: boxes.map((box) => ({
      posiBoxOrigenId: box.codigo === undefined ? null : de(posiBox, box.codigo),
      nombre: box.nombre ?? null,
      cantidad: box.cantidad,
      precioUnitario: box.precioUnitario ?? null,
      items: lineas(box.items),
    })),
  })
  expect(creada.statusCode, creada.body).toBe(201)
  const cotizacionId = (creada.json() as { cotizacion: { id: number } }).cotizacion.id
  const aprobada = await post(vendedor, `/api/cotizaciones/${cotizacionId}/aprobar`)
  expect(aprobada.statusCode, aprobada.body).toBe(200)
  return (aprobada.json() as { orden: OrdenCreada }).orden
}

/** Contabilidad registra al cliente: la orden queda en OP_CLIENTE_REGISTRADO, con su bodega. */
async function registrarCliente(ordenId: number): Promise<void> {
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
    condicionPago: 'COMPLETO',
    partes: [],
    observacion: null,
  })
  expect(registrada.statusCode, registrada.body).toBe(200)
}

const UNA_LINEA: Contenido = { items: [{ sku: 'CAB-001', cantidad: 2 }] }

/** Orden con el cliente ya registrado por Contabilidad: espera la decisión de Finanzas. */
async function ordenRegistrada(contenido: Contenido = UNA_LINEA): Promise<OrdenCreada> {
  const orden = await crearOrden(contenido)
  await registrarCliente(orden.id)
  return orden
}

async function aprobarDespacho(ordenId: number, comentario?: string): Promise<void> {
  const respuesta = await post('finanzas', `/api/ordenes/${ordenId}/despacho/aprobar`, comentario === undefined ? {} : { comentario })
  expect(respuesta.statusCode, respuesta.body).toBe(200)
}

/** Orden lista para Bodega: Finanzas ya aprobó su despacho. */
async function ordenAprobada(contenido: Contenido = UNA_LINEA, comentario?: string): Promise<OrdenCreada> {
  const orden = await ordenRegistrada(contenido)
  await aprobarDespacho(orden.id, comentario)
  return orden
}

async function empaqueDe(ordenId: number, username = 'bodega'): Promise<Empaque> {
  const respuesta = await get(username, `/api/ordenes/${ordenId}/empaque`)
  expect(respuesta.statusCode, respuesta.body).toBe(200)
  return (respuesta.json() as { empaque: Empaque }).empaque
}

async function bandeja(username = 'bodega'): Promise<EnBandeja[]> {
  const respuesta = await get(username, '/api/bodega/ordenes')
  expect(respuesta.statusCode, respuesta.body).toBe(200)
  return (respuesta.json() as { ordenes: EnBandeja[] }).ordenes
}

const despachar = (username: string | null, ordenId: number, datos: Record<string, unknown> = {}) =>
  post(username, `/api/ordenes/${ordenId}/despacho`, datos)

const despachoValido = (cambios: Record<string, unknown> = {}) => ({
  transportista: 'Transportes de Ejemplo',
  numeroGuia: `GUIA-${randomBytes(4).toString('hex')}`,
  ...cambios,
})

const enBase = {
  orden: (id: number) => entorno.db.selectFrom('erp.ordenes_pedido').select(['estado', 'bodega_id']).where('id', '=', id).executeTakeFirstOrThrow(),
  despachos: (ordenId: number) =>
    entorno.db
      .selectFrom('erp.despachos')
      .select(['id', 'bodega_id', 'usuario_id', 'transportista', 'numero_guia', 'observacion'])
      .where('orden_id', '=', ordenId)
      .execute(),
  correos: (ordenId: number) =>
    entorno.db.selectFrom('erp.correos_salientes').select(['tipo']).where('orden_id', '=', ordenId).orderBy('id').execute(),
  avisos: (ordenId: number) =>
    entorno.db
      .selectFrom('erp.notificaciones')
      .select(['tipo'])
      .where('entidad', '=', 'ordenes_pedido')
      .where('entidad_id', '=', ordenId)
      .execute(),
  auditoria: (ordenId: number) =>
    entorno.db
      .selectFrom('erp.auditoria')
      .select(['accion', 'usuario_id', 'datos_antes', 'datos_despues'])
      .where('entidad', '=', 'ordenes_pedido')
      .where('entidad_id', '=', ordenId)
      .orderBy('id')
      .execute(),
}

// ── Orden de empaque (sin base de datos) ─────────────────────────────────────
describe('Orden de empaque: productos sueltos, Posi Box y total por producto (8.2)', () => {
  const BOXES = [
    { id: 7, tipo: 'PREESTABLECIDA' as const, nombre: 'Posi Box Carga Total', cantidad: 3 },
    { id: 8, tipo: 'PERSONALIZADA' as const, nombre: 'Kit a medida', cantidad: 2 },
  ]
  const ITEMS = [
    { box_id: null, producto_id: 11, sku: 'CAB-001', nombre: 'Cable USB-C', cantidad: 2 },
    { box_id: null, producto_id: 1, sku: 'AUD-001', nombre: 'Audífonos', cantidad: 1 },
    { box_id: 7, producto_id: 6, sku: 'CAR-001', nombre: 'Cargador', cantidad: 1 },
    { box_id: 7, producto_id: 11, sku: 'CAB-001', nombre: 'Cable USB-C', cantidad: 2 },
    { box_id: 8, producto_id: 11, sku: 'CAB-001', nombre: 'Cable USB-C', cantidad: 1 },
    { box_id: 8, producto_id: 19, sku: 'MOU-001', nombre: 'Mouse', cantidad: 3 },
  ]

  it('separa lo suelto de lo que va dentro de cada Posi Box, con las unidades para armar todas las boxes', () => {
    const empaque = ordenDeEmpaque(BOXES, ITEMS)

    expect(empaque.sueltos).toEqual([
      { productoId: 11, sku: 'CAB-001', nombre: 'Cable USB-C', cantidad: 2 },
      { productoId: 1, sku: 'AUD-001', nombre: 'Audífonos', cantidad: 1 },
    ])
    expect(empaque.boxes).toEqual([
      {
        tipo: 'PREESTABLECIDA',
        nombre: 'Posi Box Carga Total',
        cantidad: 3,
        unidadesPorBox: 3,
        items: [
          { productoId: 6, sku: 'CAR-001', nombre: 'Cargador', cantidad: 1, cantidadTotal: 3 },
          { productoId: 11, sku: 'CAB-001', nombre: 'Cable USB-C', cantidad: 2, cantidadTotal: 6 },
        ],
      },
      {
        tipo: 'PERSONALIZADA',
        nombre: 'Kit a medida',
        cantidad: 2,
        unidadesPorBox: 4,
        items: [
          { productoId: 11, sku: 'CAB-001', nombre: 'Cable USB-C', cantidad: 1, cantidadTotal: 2 },
          { productoId: 19, sku: 'MOU-001', nombre: 'Mouse', cantidad: 3, cantidadTotal: 6 },
        ],
      },
    ])
  })

  it('suma cada producto una sola vez: sueltas + dentro de boxes × N.º de boxes, por SKU', () => {
    const empaque = ordenDeEmpaque(BOXES, ITEMS)

    expect(empaque.productos).toEqual([
      { productoId: 1, sku: 'AUD-001', nombre: 'Audífonos', sueltas: 1, enBoxes: 0, total: 1 },
      { productoId: 11, sku: 'CAB-001', nombre: 'Cable USB-C', sueltas: 2, enBoxes: 8, total: 10 },
      { productoId: 6, sku: 'CAR-001', nombre: 'Cargador', sueltas: 0, enBoxes: 3, total: 3 },
      { productoId: 19, sku: 'MOU-001', nombre: 'Mouse', sueltas: 0, enBoxes: 6, total: 6 },
    ])
    expect(empaque.totales).toEqual({ unidades: 20, boxes: 5, productosDistintos: 4 })
    expect(ordenDeEmpaque([], [])).toEqual({
      sueltos: [],
      boxes: [],
      productos: [],
      totales: { unidades: 0, boxes: 0, productosDistintos: 0 },
    })
  })

  it('la visibilidad de una orden ya leída sigue la misma regla que los listados', () => {
    const deBodega = { todas: false, propiasDe: null, despacho: true }
    expect(alcanceIncluye(deBodega, { vendedorId: 5, estado: 'OP_DESPACHO_APROBADO' })).toBe(true)
    expect(alcanceIncluye(deBodega, { vendedorId: 5, estado: 'OP_DESPACHADA' })).toBe(true)
    expect(alcanceIncluye(deBodega, { vendedorId: 5, estado: 'OP_CLIENTE_REGISTRADO' })).toBe(false)
    expect(alcanceIncluye(deBodega, { vendedorId: 5, estado: 'OP_DESPACHO_RECHAZADO' })).toBe(false)
    // Vendedor que además es Bodega: lo propio en cualquier estado + lo que está por despachar.
    const vendedorYBodega = { todas: false, propiasDe: 5, despacho: true }
    expect(alcanceIncluye(vendedorYBodega, { vendedorId: 5, estado: 'OP_ENVIADA' })).toBe(true)
    expect(alcanceIncluye(vendedorYBodega, { vendedorId: 6, estado: 'OP_ENVIADA' })).toBe(false)
    expect(alcanceIncluye({ todas: true, propiasDe: null, despacho: false }, { vendedorId: 6, estado: 'OP_ENVIADA' })).toBe(true)
    expect(alcanceIncluye({ todas: false, propiasDe: null, despacho: false }, { vendedorId: 6, estado: 'OP_DESPACHADA' })).toBe(false)
  })
})

// ── Permisos ─────────────────────────────────────────────────────────────────
describe('Bodega: solo Admin y Bodega (PLAN §2)', () => {
  let orden: OrdenCreada

  it('200 con el permiso, 403 para los demás roles y 401 sin sesión', async () => {
    orden = await ordenAprobada()

    for (const username of TODOS) {
      const permitido = DE_BODEGA.includes(username)
      expect((await get(username, '/api/bodega/ordenes')).statusCode, `${username} en la bandeja`).toBe(permitido ? 200 : 403)
      expect((await get(username, `/api/ordenes/${orden.id}/empaque`)).statusCode, `${username} en el empaque`).toBe(
        permitido ? 200 : 403,
      )
      // Con permiso llega a la validación de los datos; sin permiso se rechaza antes de mirarlos.
      expect((await despachar(username, orden.id)).statusCode, `${username} al despachar`).toBe(permitido ? 400 : 403)
    }

    expect((await get(null, '/api/bodega/ordenes')).statusCode).toBe(401)
    expect((await get(null, `/api/ordenes/${orden.id}/empaque`)).statusCode).toBe(401)
    expect((await despachar(null, orden.id, despachoValido())).statusCode).toBe(401)
    expect(await enBase.despachos(orden.id)).toEqual([])
    expect((await enBase.orden(orden.id)).estado).toBe('OP_DESPACHO_APROBADO')
  })

  it('una orden que no existe responde 404', async () => {
    expect((await get('bodega', '/api/ordenes/999999/empaque')).statusCode).toBe(404)
    expect((await despachar('bodega', 999999, despachoValido())).statusCode).toBe(404)
    expect((await get('bodega', '/api/ordenes/abc/empaque')).statusCode).toBe(404)
  })
})

// ── Regla dura: sin aprobación de Finanzas no se despacha ────────────────────
describe('Sin la aprobación de Finanzas no se despacha (§1.4, D34)', () => {
  it('Bodega no ve una orden sin aprobar (404); a un Administrador se le dice por qué no se puede (409)', async () => {
    const enviada = await crearOrden(UNA_LINEA)
    const registrada = await ordenRegistrada()
    const rechazada = await ordenRegistrada()
    const rechazo = await post('finanzas', `/api/ordenes/${rechazada.id}/despacho/rechazar`, { comentario: 'Falta el pago' })
    expect(rechazo.statusCode, rechazo.body).toBe(200)

    const casos = [
      { orden: enviada, estado: 'OP_ENVIADA', mensaje: 'Finanzas todavía no aprueba el despacho de esta orden' },
      { orden: registrada, estado: 'OP_CLIENTE_REGISTRADO', mensaje: 'Finanzas todavía no aprueba el despacho de esta orden' },
      { orden: rechazada, estado: 'OP_DESPACHO_RECHAZADO', mensaje: 'Finanzas rechazó el despacho de esta orden: no se puede despachar' },
    ]
    for (const { orden, estado, mensaje } of casos) {
      // Bodega solo ve órdenes aprobadas o despachadas: las demás no existen para ella.
      expect((await get('bodega', `/api/ordenes/${orden.id}/empaque`)).statusCode, `bodega ve ${estado}`).toBe(404)
      expect((await despachar('bodega', orden.id, despachoValido())).statusCode, `bodega despacha ${estado}`).toBe(404)

      for (const respuesta of [await get('admin', `/api/ordenes/${orden.id}/empaque`), await despachar('admin', orden.id, despachoValido())]) {
        expect(respuesta.statusCode, `admin con ${estado}: ${respuesta.body}`).toBe(409)
        expect(error(respuesta).mensaje).toBe(mensaje)
      }

      expect((await enBase.orden(orden.id)).estado).toBe(estado)
      expect(await enBase.despachos(orden.id)).toEqual([])
    }

    const enBandeja = (await bandeja()).map((o) => o.id)
    for (const { orden } of casos) expect(enBandeja).not.toContain(orden.id)
  })

  it('en cuanto Finanzas aprueba, Bodega ve la orden y la puede despachar', async () => {
    const orden = await ordenRegistrada()
    expect((await get('bodega', `/api/ordenes/${orden.id}/empaque`)).statusCode).toBe(404)

    await aprobarDespacho(orden.id)
    expect(await empaqueDe(orden.id)).toMatchObject({ orden: { estado: 'OP_DESPACHO_APROBADO' }, despacho: null, puedeDespachar: true })
    expect((await bandeja()).map((o) => o.id)).toContain(orden.id)
  })
})

// ── Bandeja ──────────────────────────────────────────────────────────────────
describe('Bandeja de Bodega (8.1)', () => {
  it('muestra las órdenes con despacho aprobado, en el orden en que Finanzas las aprobó', async () => {
    const primera = await ordenRegistrada({ items: [{ sku: 'CAB-001', cantidad: 2 }] })
    const segunda = await ordenRegistrada({
      items: [{ sku: 'AUD-001', cantidad: 1 }],
      boxes: [{ codigo: 'PB-001', cantidad: 2, items: [{ sku: 'CAR-001', cantidad: 1 }, { sku: 'CAB-001', cantidad: 2 }, { sku: 'BAT-001', cantidad: 1 }] }],
    })
    // Se creó después, pero Finanzas la aprueba antes: sale primero.
    await aprobarDespacho(segunda.id, 'Entregar antes del viernes')
    await aprobarDespacho(primera.id)

    const ordenes = await bandeja()
    const posicion = (id: number) => ordenes.findIndex((o) => o.id === id)
    expect(posicion(segunda.id)).toBeGreaterThanOrEqual(0)
    expect(posicion(segunda.id)).toBeLessThan(posicion(primera.id))
    expect(ordenes.every((o) => o.estado === 'OP_DESPACHO_APROBADO')).toBe(true)

    expect(ordenes.find((o) => o.id === segunda.id)).toMatchObject({
      numero: segunda.numero,
      cliente: { identificacion: LOS_ANDES, ciudad: 'Quito' },
      vendedor: { id: usuarios.vendedor1 },
      bodega: { id: bodegaPrincipalId, codigo: 'BOD-01', nombre: 'Bodega Principal' },
      aprobacion: { por: 'Finanzas de ejemplo', comentario: 'Entregar antes del viernes' },
      // 1 suelta + 2 boxes × 4 unidades.
      unidades: 9,
      boxes: 2,
    })
    expect(ordenes.find((o) => o.id === primera.id)).toMatchObject({ aprobacion: { comentario: null }, unidades: 2, boxes: 0 })
    // La bandeja no lleva importes: Bodega no los necesita.
    expect(ordenes[0]).not.toHaveProperty('totalPagar')

    // Un Administrador ve la misma bandeja.
    expect((await bandeja('admin')).map((o) => o.id)).toEqual(ordenes.map((o) => o.id))
  })
})

// ── Orden de empaque y despacho ──────────────────────────────────────────────
describe('Orden de empaque y registro del despacho (8.2–8.4, D19)', () => {
  let orden: OrdenCreada

  it('la orden de empaque trae los productos sueltos, cada Posi Box con su contenido y el total por producto', async () => {
    orden = await ordenAprobada(
      {
        items: [
          { sku: 'CAB-001', cantidad: 2 },
          { sku: 'AUD-001', cantidad: 1 },
        ],
        boxes: [
          {
            codigo: 'PB-001',
            cantidad: 3,
            items: [{ sku: 'CAR-001', cantidad: 1 }, { sku: 'CAB-001', cantidad: 2 }, { sku: 'BAT-001', cantidad: 1 }],
          },
          {
            nombre: 'Kit de escritorio',
            cantidad: 2,
            precioUnitario: '20',
            items: [{ sku: 'MOU-001', cantidad: 1 }, { sku: 'CAB-001', cantidad: 1 }],
          },
        ],
      },
      'Frágil: embalar con cuidado',
    )

    const empaque = await empaqueDe(orden.id)
    expect(empaque).toMatchObject({
      orden: { id: orden.id, numero: orden.numero, estado: 'OP_DESPACHO_APROBADO' },
      cliente: {
        tipoIdentificacion: 'RUC',
        identificacion: LOS_ANDES,
        nombre: 'Comercial Los Andes S.A. (ejemplo)',
        direccion: 'Av. Inventada 100 y Calle Uno',
        ciudad: 'Quito',
        telefono: '0220000101',
      },
      vendedor: { id: usuarios.vendedor1 },
      bodega: { id: bodegaPrincipalId, codigo: 'BOD-01', nombre: 'Bodega Principal', direccion: 'Av. de Ejemplo N12-34, Quito' },
      aprobacion: { por: 'Finanzas de ejemplo', comentario: 'Frágil: embalar con cuidado' },
      despacho: null,
      puedeDespachar: true,
    })

    expect(empaque.sueltos.map((i) => [i.sku, i.cantidad])).toEqual([
      ['CAB-001', 2],
      ['AUD-001', 1],
    ])
    expect(empaque.boxes.map((b) => [b.tipo, b.nombre, b.cantidad, b.unidadesPorBox])).toEqual([
      ['PREESTABLECIDA', 'Posi Box Carga Total', 3, 4],
      ['PERSONALIZADA', 'Kit de escritorio', 2, 2],
    ])
    expect(empaque.boxes[0]?.items.map((i) => [i.sku, i.cantidad, i.cantidadTotal]).sort()).toEqual([
      ['BAT-001', 1, 3],
      ['CAB-001', 2, 6],
      ['CAR-001', 1, 3],
    ])
    expect(empaque.boxes[1]?.items.map((i) => [i.sku, i.cantidad, i.cantidadTotal]).sort()).toEqual([
      ['CAB-001', 1, 2],
      ['MOU-001', 1, 2],
    ])
    // CAB-001: 2 sueltas + 3 boxes × 2 + 2 boxes × 1.
    expect(empaque.productos.map((p) => [p.sku, p.sueltas, p.enBoxes, p.total])).toEqual([
      ['AUD-001', 1, 0, 1],
      ['BAT-001', 0, 3, 3],
      ['CAB-001', 2, 8, 10],
      ['CAR-001', 0, 3, 3],
      ['MOU-001', 0, 2, 2],
    ])
    expect(empaque.totales).toEqual({ unidades: 19, boxes: 5, productosDistintos: 5 })

    // La orden de empaque no lleva precios ni importes.
    expect(JSON.stringify(empaque)).not.toMatch(/precio|total(Linea|Pagar)|descuento|costo/i)
    expect((await bandeja()).find((o) => o.id === orden.id)).toMatchObject({ unidades: 19, boxes: 5 })
  })

  it('la orden avisa a quien puede despachar; el PDF de la orden se descarga desde Bodega (8.3)', async () => {
    for (const [username, puede] of [
      ['bodega', true],
      ['admin', true],
      ['finanzas', false],
      ['vendedor1', false],
    ] as const) {
      const detalle = ((await get(username, `/api/ordenes/${orden.id}`)).json() as { orden: OrdenApi }).orden
      expect(detalle, username).toMatchObject({ estado: 'OP_DESPACHO_APROBADO', despacho: null, puedeVerEmpaque: puede, puedeDespachar: puede })
    }

    const pdf = await get('bodega', `/api/ordenes/${orden.id}/pdf`)
    expect(pdf.statusCode).toBe(200)
    expect(pdf.headers['content-type']).toBe('application/pdf')
  })

  it('exige transportista y número de guía', async () => {
    const vacio = await despachar('bodega', orden.id)
    expect(vacio.statusCode).toBe(400)
    expect(error(vacio).campos).toEqual({
      transportista: 'Ingresa el transportista',
      numeroGuia: 'Ingresa el número de guía',
    })

    expect(error(await despachar('bodega', orden.id, { transportista: '   ', numeroGuia: '  ' })).campos).toEqual({
      transportista: 'Ingresa el transportista',
      numeroGuia: 'Ingresa el número de guía',
    })
    expect(error(await despachar('bodega', orden.id, despachoValido({ numeroGuia: 12345 }))).campos).toEqual({
      numeroGuia: 'Ingresa el número de guía',
    })
    expect(
      error(
        await despachar('bodega', orden.id, {
          transportista: 'x'.repeat(101),
          numeroGuia: 'x'.repeat(61),
          observacion: 'x'.repeat(501),
        }),
      ).campos,
    ).toEqual({
      transportista: 'Máximo 100 caracteres',
      numeroGuia: 'Máximo 60 caracteres',
      observacion: 'Máximo 500 caracteres',
    })

    expect(await enBase.despachos(orden.id)).toEqual([])
    expect((await enBase.orden(orden.id)).estado).toBe('OP_DESPACHO_APROBADO')
  })

  it('registra el despacho con guía y transportista: la orden pasa a OP_DESPACHADA', async () => {
    const correosAntes = await enBase.correos(orden.id)
    const avisosAntes = await enBase.avisos(orden.id)

    const respuesta = await despachar('bodega', orden.id, {
      transportista: '  Servientrega  ',
      numeroGuia: '  SRV-000123456  ',
      observacion: '  Dos bultos  ',
    })
    expect(respuesta.statusCode, respuesta.body).toBe(201)

    const { empaque } = respuesta.json() as { empaque: Empaque }
    expect(empaque).toMatchObject({
      orden: { id: orden.id, estado: 'OP_DESPACHADA' },
      despacho: {
        transportista: 'Servientrega',
        numeroGuia: 'SRV-000123456',
        observacion: 'Dos bultos',
        bodega: { id: bodegaPrincipalId, codigo: 'BOD-01', nombre: 'Bodega Principal' },
        por: 'Encargado de Bodega de ejemplo',
      },
      puedeDespachar: false,
    })
    expect(Date.parse(empaque.despacho?.en ?? '')).not.toBeNaN()
    // La orden de empaque se sigue pudiendo consultar, con lo mismo que se empacó.
    expect(empaque.totales).toEqual({ unidades: 19, boxes: 5, productosDistintos: 5 })

    expect(await enBase.orden(orden.id)).toEqual({ estado: 'OP_DESPACHADA', bodega_id: bodegaPrincipalId })
    const [despacho] = await enBase.despachos(orden.id)
    expect(despacho).toMatchObject({
      // Sale de la bodega que Contabilidad asignó a la orden.
      bodega_id: bodegaPrincipalId,
      usuario_id: usuarios.bodega,
      transportista: 'Servientrega',
      numero_guia: 'SRV-000123456',
      observacion: 'Dos bultos',
    })

    expect((await enBase.auditoria(orden.id)).at(-1)).toMatchObject({
      accion: 'DESPACHAR',
      usuario_id: usuarios.bodega,
      datos_antes: { estado: 'OP_DESPACHO_APROBADO' },
      datos_despues: {
        estado: 'OP_DESPACHADA',
        despachoId: despacho?.id,
        bodegaId: bodegaPrincipalId,
        transportista: 'Servientrega',
        numeroGuia: 'SRV-000123456',
        observacion: 'Dos bultos',
      },
    })

    // Despachar no envía correos ni avisos nuevos (pregunta 38 de PLAN §6).
    expect(await enBase.correos(orden.id)).toEqual(correosAntes)
    expect(await enBase.avisos(orden.id)).toEqual(avisosAntes)
    // Y el ERP no descuenta stock: eso queda para la integración real (PLAN §1.7).
    const stock = await entorno.db.selectFrom('catalogo.productos').select('stock').where('sku', '=', 'CAB-001').executeTakeFirstOrThrow()
    expect(stock.stock).toBe(300)
  })

  it('una orden despachada sale de la bandeja y no se despacha otra vez: 409', async () => {
    expect((await bandeja()).map((o) => o.id)).not.toContain(orden.id)

    for (const username of DE_BODEGA) {
      const otraVez = await despachar(username, orden.id, despachoValido())
      expect(otraVez.statusCode, username).toBe(409)
      expect(error(otraVez).mensaje).toBe('Esta orden ya fue despachada')
    }
    expect(await enBase.despachos(orden.id)).toHaveLength(1)
    expect((await enBase.orden(orden.id)).estado).toBe('OP_DESPACHADA')

    // Finanzas tampoco puede cambiar ya su decisión.
    expect((await post('finanzas', `/api/ordenes/${orden.id}/despacho/rechazar`, { comentario: 'Tarde' })).statusCode).toBe(409)
  })

  it('la orden muestra el despacho a quien pueda verla', async () => {
    for (const username of ['bodega', 'admin', 'finanzas', 'contabilidad', 'vendedor1']) {
      const respuesta = await get(username, `/api/ordenes/${orden.id}`)
      expect(respuesta.statusCode, `${username}: ${respuesta.body}`).toBe(200)
      expect((respuesta.json() as { orden: OrdenApi }).orden, username).toMatchObject({
        estado: 'OP_DESPACHADA',
        despacho: {
          transportista: 'Servientrega',
          numeroGuia: 'SRV-000123456',
          observacion: 'Dos bultos',
          bodega: { codigo: 'BOD-01' },
          por: 'Encargado de Bodega de ejemplo',
        },
        // La orden de empaque sigue disponible para Bodega y Admin; despachar, ya no.
        puedeVerEmpaque: DE_BODEGA.includes(username),
        puedeDespachar: false,
      })
    }
    // El otro vendedor sigue sin ver una orden ajena.
    expect((await get('vendedor2', `/api/ordenes/${orden.id}`)).statusCode).toBe(404)
    expect(await empaqueDe(orden.id, 'admin')).toMatchObject({ despacho: { numeroGuia: 'SRV-000123456' }, puedeDespachar: false })
  })

  it('después del despacho Finanzas sigue registrando pagos (7.2)', async () => {
    const pago = await pedirConArchivo(
      entorno.app,
      sesion('finanzas'),
      `/api/ordenes/${orden.id}/pagos`,
      { formaPagoId: String(formaPagoId), referencia: 'TRF-DESPUES', monto: '10.00' },
      { nombre: 'pago.pdf', mime: 'application/pdf', contenido: Buffer.concat([Buffer.from('%PDF-1.4\n'), randomBytes(24)]) },
    )
    expect(pago.statusCode, pago.body).toBe(201)
    expect((await enBase.orden(orden.id)).estado).toBe('OP_DESPACHADA')

    const enFinanzas = ((await get('finanzas', '/api/finanzas/ordenes')).json() as { ordenes: { id: number; grupo: string }[] }).ordenes
    expect(enFinanzas.find((o) => o.id === orden.id)).toMatchObject({ grupo: 'CON_SALDO' })
  })

  it('un Administrador también despacha; la observación es opcional', async () => {
    const otra = await ordenAprobada()
    const respuesta = await despachar('admin', otra.id, { transportista: 'Retira el cliente', numeroGuia: 'SIN-GUIA-01' })
    expect(respuesta.statusCode, respuesta.body).toBe(201)
    expect((respuesta.json() as { empaque: Empaque }).empaque.despacho).toMatchObject({
      transportista: 'Retira el cliente',
      numeroGuia: 'SIN-GUIA-01',
      observacion: null,
      por: 'Administrador de ejemplo',
    })
    expect(await enBase.despachos(otra.id)).toMatchObject([{ usuario_id: usuarios.admin, observacion: null }])
  })

  it('dos despachos a la vez de la misma orden: solo uno queda registrado', async () => {
    const disputada = await ordenAprobada()
    const respuestas = await Promise.all([
      despachar('bodega', disputada.id, despachoValido()),
      despachar('admin', disputada.id, despachoValido()),
    ])
    expect(respuestas.map((r) => r.statusCode).sort()).toEqual([201, 409])
    expect(await enBase.despachos(disputada.id)).toHaveLength(1)
  })
})
