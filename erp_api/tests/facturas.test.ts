import { randomBytes } from 'node:crypto'
import net from 'node:net'
import { createTransport } from 'nodemailer'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { env } from '../src/config/env.ts'
import { crearAlmacen } from '../src/modules/archivos/almacen.ts'
import { crearCatalogoLocal } from '../src/modules/catalogo/catalogo.local.ts'
import { type BuzonDeFacturas, type CorreoRecibido, crearBuzonImap } from '../src/modules/correo/buzon.ts'
import { type FacturaDeEjemplo, facturaDeEjemplo, type LineaDeEjemplo } from '../src/modules/facturas-proveedor/ejemplo.ts'
import { crearServicioFacturas } from '../src/modules/facturas-proveedor/facturas.service.ts'
import { CLIENTES, PRODUCTOS, PROVEEDORES } from '../src/seeds/datos.ts'
import { sembrar } from '../src/seeds/index.ts'
import { borrarCotizaciones, cerrarPool } from './ayudas.ts'
import {
  type ArchivoDePrueba,
  type Cookies,
  type Entorno,
  type ErrorApi,
  iniciarSesion,
  pedir,
  pedirConArchivos,
  prepararApi,
  restablecerUsuarios,
} from './ayudas-api.ts'

// ── Formas de las respuestas que se revisan ──────────────────────────────────
interface EnLista {
  id: number
  numeroFactura: string
  estado: string
  origen: string
  proveedor: { id: number | null; ruc: string; nombre: string | null }
  orden: { id: number; numero: string } | null
  total: string
  totalEsperado: string | null
  diferencia: string | null
  tienePdf: boolean
}
interface Lista {
  facturas: EnLista[]
  correosConProblema: { id: number; remitente: string; asunto: string | null; procesado: boolean; problema: string }[]
  buzon: { direccion: string; revisionAutomaticaMinutos: number | null; ultimaRevision: string | null; ultimoError: string | null }
  puedeSubir: boolean
  puedeRevisarBuzon: boolean
}
interface Producto {
  codigo: string | null
  nombre: string
  cantidadPedida: number | null
  cantidadFacturada: string | null
  esperado: string
  facturado: string
  diferencia: string
  estado: string
}
interface Detalle {
  id: number
  numeroFactura: string
  claveAcceso: string
  fechaEmision: string
  estado: string
  origen: string
  proveedor: { id: number | null; ruc: string; nombre: string; enCatalogo: boolean }
  importes: { subtotal: string; iva: string; total: string }
  infoAdicional: { nombre: string; valor: string }[]
  correo: { remitente: string; asunto: string | null } | null
  archivos: { xml: string; pdf: string | null }
  lineas: { codigo: string | null; cantidad: string; subtotal: string }[]
  orden: {
    id: number
    numero: string
    cliente: string
    vendedor: string
    fuenteNumero: string
    pedido: { sku: string; cantidad: number; sueltas: number; enBoxes: { box: string; cantidad: number }[]; costoUnitario: string; total: string }[]
  } | null
  conciliacion: {
    totalEsperado: string
    totalFacturado: string
    diferencia: string
    totalCoincide: boolean
    coincide: boolean
    requiereObservacion: boolean
    productos: Producto[]
  } | null
  otrasFacturas: { id: number; numeroFactura: string; estado: string }[]
  sinAsociar: {
    motivo: string | null
    numeros: string[]
    fuente: string | null
    ordenes: { id: number; numero: string; totalEsperado: string; facturas: number }[]
  } | null
  revision: { estado: string; por: string; observacion: string | null } | null
  puedeAsignarOrden: boolean
  puedeRevisar: boolean
}
interface Revision {
  revisados: number
  nuevos: number
  facturas: number
  conProblema: number
}
interface OrdenCreada {
  id: number
  numero: string
}

// ── Buzón en memoria ─────────────────────────────────────────────────────────
interface BuzonDePrueba extends BuzonDeFacturas {
  correos: (CorreoRecibido & { uid: number; leido: boolean; sinIdEnSobre: boolean })[]
  /** `true` = el servidor de correo no responde. */
  caido: boolean
  descargas: number
}

function crearBuzonDePrueba(): BuzonDePrueba {
  const buzon: BuzonDePrueba = {
    direccion: 'facturas@pruebas.test',
    correos: [],
    caido: false,
    descargas: 0,
    async abrir() {
      if (buzon.caido) throw new Error('connect ECONNREFUSED')
      const buscar = (uid: number) => {
        const correo = buzon.correos.find((candidato) => candidato.uid === uid)
        if (!correo) throw new Error(`No existe el correo ${uid}`)
        return correo
      }
      return {
        cabeceras: async () => buzon.correos.map((correo) => ({ uid: correo.uid, messageId: correo.sinIdEnSobre ? null : correo.messageId })),
        descargar: async (uid) => {
          buzon.descargas += 1
          return buscar(uid)
        },
        marcarLeido: async (uid) => {
          buscar(uid).leido = true
        },
        cerrar: async () => {},
      }
    },
  }
  return buzon
}

// ── Preparación ──────────────────────────────────────────────────────────────
let entorno: Entorno
const buzon = crearBuzonDePrueba()
const sesiones: Record<string, Cookies> = {}
const producto: Record<string, number> = {}
const posiBox: Record<string, number> = {}
let ultimaCotizacionPrevia = 0

const LOS_ANDES = '1799900056001'
const TODOS = ['admin', 'vendedor1', 'vendedor2', 'contabilidad', 'finanzas', 'bodega', 'multirol']
/** Ver facturas de proveedor: Admin, Contabilidad y Finanzas (PLAN §2). */
const VEN = ['admin', 'contabilidad', 'finanzas', 'multirol']
const NO_VEN = ['vendedor1', 'vendedor2', 'bodega']
/** Subir y conciliar: Admin y Contabilidad. */
const CONCILIAN = ['admin', 'contabilidad', 'multirol']

const proveedorDe = (ruc: string) => {
  const proveedor = PROVEEDORES.find((p) => p.ruc === ruc)
  if (!proveedor) throw new Error(`El seed no tiene al proveedor ${ruc}`)
  return { ruc: proveedor.ruc, nombre: proveedor.razon_social, email: proveedor.email_facturacion }
}
const ANDINA = proveedorDe('1799900013001')
const ELECTROQUITO = proveedorDe('1799900021001')
const PACIFICO = proveedorDe('0999900038001')
const TECNOSUR = proveedorDe('0199900048001')

beforeAll(async () => {
  entorno = await prepararApi({ buzon })
  await restablecerUsuarios(entorno.db)
  for (const username of TODOS) sesiones[username] = await iniciarSesion(entorno.app, username)
  for (const fila of await entorno.db.selectFrom('catalogo.productos').select(['id', 'sku']).execute()) producto[fila.sku] = fila.id
  for (const fila of await entorno.db.selectFrom('catalogo.posi_box_preestablecidas').select(['id', 'codigo']).execute()) {
    posiBox[fila.codigo] = fila.id
  }
  const ultima = await entorno.db
    .selectFrom('erp.cotizaciones')
    .select((eb) => eb.fn.max('id').as('id'))
    .executeTakeFirst()
  ultimaCotizacionPrevia = ultima?.id ?? 0
})

afterAll(async () => {
  // Primero lo que no cuelga de ninguna orden: facturas sin asociar y los correos anotados.
  const sueltas = await entorno.db.selectFrom('erp.facturas_proveedor').select(['archivo_xml_id', 'archivo_pdf_id']).where('orden_id', 'is', null).execute()
  await entorno.db.deleteFrom('erp.facturas_proveedor').where('orden_id', 'is', null).execute()
  const creadas = await entorno.db.selectFrom('erp.cotizaciones').select('id').where('id', '>', ultimaCotizacionPrevia).execute()
  await borrarCotizaciones(creadas.map((c) => c.id))
  const archivos = sueltas.flatMap((fila) => [fila.archivo_xml_id, fila.archivo_pdf_id]).filter((id): id is number => id !== null)
  if (archivos.length > 0) {
    await entorno.db
      .deleteFrom('erp.archivos')
      .where('id', 'in', archivos)
      .where((eb) =>
        eb.not(
          eb.exists(
            eb
              .selectFrom('erp.facturas_proveedor as f')
              .select('f.id')
              .where((e) => e.or([e('f.archivo_xml_id', '=', e.ref('erp.archivos.id')), e('f.archivo_pdf_id', '=', e.ref('erp.archivos.id'))])),
          ),
        ),
      )
      .execute()
  }
  await entorno.db.deleteFrom('erp.correos_entrantes').execute()
  await entorno.db.deleteFrom('erp.auditoria').where('entidad', '=', 'facturas_proveedor').execute().catch(() => {})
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
const get = (username: string | null, url: string) => pedir(entorno.app, username === null ? null : sesion(username), 'GET', url)
const error = (respuesta: { json: () => unknown }) => (respuesta.json() as ErrorApi).error

interface Contenido {
  items?: { sku: string; cantidad: number }[]
  boxes?: { codigo: string; cantidad: number }[]
}

/** Cotiza y aprueba como el vendedor: deja una orden en OP_ENVIADA con sus proveedores. */
async function crearOrden({ items = [], boxes = [] }: Contenido): Promise<OrdenCreada> {
  const cliente = CLIENTES.find((c) => c.identificacion === LOS_ANDES)
  if (!cliente) throw new Error('El seed no tiene al cliente de las pruebas')
  const contenidoDe = (codigo: string) => {
    throw new Error(`Define el contenido de ${codigo}`)
  }
  const creada = await post('vendedor1', '/api/cotizaciones', {
    cliente: {
      identificacion: cliente.identificacion,
      razonSocial: cliente.razon_social,
      direccion: cliente.direccion,
      ciudad: cliente.ciudad,
      email: cliente.email,
      telefono: cliente.telefono,
    },
    descuentoPorcentaje: '0',
    items: items.map(({ sku, cantidad }) => ({ productoId: de(producto, sku), cantidad })),
    boxes: boxes.map((box) => ({
      posiBoxOrigenId: de(posiBox, box.codigo),
      nombre: null,
      cantidad: box.cantidad,
      precioUnitario: null,
      items: (CONTENIDO_DE_BOX[box.codigo] ?? contenidoDe(box.codigo)).map(({ sku, cantidad }) => ({ productoId: de(producto, sku), cantidad })),
    })),
  })
  expect(creada.statusCode, creada.body).toBe(201)
  const cotizacionId = (creada.json() as { cotizacion: { id: number } }).cotizacion.id
  const aprobada = await post('vendedor1', `/api/cotizaciones/${cotizacionId}/aprobar`)
  expect(aprobada.statusCode, aprobada.body).toBe(200)
  return (aprobada.json() as { orden: OrdenCreada }).orden
}

/** Contenido de la Posi Box preestablecida del seed que usan estas pruebas. */
const CONTENIDO_DE_BOX: Record<string, { sku: string; cantidad: number }[]> = {
  'PB-001': [
    { sku: 'CAR-001', cantidad: 1 },
    { sku: 'CAB-001', cantidad: 2 },
    { sku: 'BAT-001', cantidad: 1 },
  ],
}

/** Líneas de una factura al costo acordado del seed (con IVA). */
const lineas = (pedido: Record<string, number>, precios: Record<string, string> = {}): LineaDeEjemplo[] =>
  Object.entries(pedido).map(([sku, cantidad]) => {
    const delSeed = PRODUCTOS.find((p) => p.sku === sku)
    if (!delSeed) throw new Error(`El seed no tiene el producto ${sku}`)
    return { sku, nombre: delSeed.nombre, cantidad, precioConIva: precios[sku] ?? delSeed.costo_proveedor }
  })

let secuencial = 0
function facturar(
  proveedor: { ruc: string; nombre: string },
  pedido: Record<string, number>,
  opciones: { orden?: string | null; ordenEnPdf?: string | null; precios?: Record<string, string>; autorizada?: boolean } = {},
): Promise<FacturaDeEjemplo> {
  secuencial += 1
  return facturaDeEjemplo({
    proveedor,
    lineas: lineas(pedido, opciones.precios),
    secuencial,
    fecha: new Date(),
    ordenEnInfoAdicional: opciones.orden ?? null,
    ordenEnPdf: opciones.ordenEnPdf ?? null,
    autorizada: opciones.autorizada ?? false,
  })
}

let uid = 0
/** Deja un correo en el buzón, como si lo hubiera enviado el proveedor. */
function recibirCorreo(
  facturas: FacturaDeEjemplo[],
  opciones: { asunto?: string; remitente?: string; adjuntos?: CorreoRecibido['adjuntos']; sinPdf?: boolean; sinIdEnSobre?: boolean } = {},
) {
  uid += 1
  const correo = {
    uid,
    leido: false,
    sinIdEnSobre: opciones.sinIdEnSobre ?? false,
    messageId: `${randomBytes(8).toString('hex')}@proveedor.test`,
    remitente: opciones.remitente ?? ANDINA.email,
    asunto: opciones.asunto ?? 'Factura electrónica',
    recibidoEn: new Date(),
    adjuntos:
      opciones.adjuntos ??
      facturas.flatMap((factura) => [
        { nombre: `${factura.nombreBase}.xml`, mime: 'text/xml', contenido: factura.xml },
        ...(opciones.sinPdf ? [] : [{ nombre: `${factura.nombreBase}.pdf`, mime: 'application/pdf', contenido: factura.pdf }]),
      ]),
  }
  buzon.correos.push(correo)
  return correo
}

async function revisarBuzon(username = 'contabilidad'): Promise<Revision> {
  const respuesta = await post(username, '/api/facturas-proveedor/buzon/revisar')
  expect(respuesta.statusCode, respuesta.body).toBe(200)
  return (respuesta.json() as { revision: Revision }).revision
}

async function lista(username = 'contabilidad'): Promise<Lista> {
  const respuesta = await get(username, '/api/facturas-proveedor')
  expect(respuesta.statusCode, respuesta.body).toBe(200)
  return respuesta.json() as Lista
}

async function detalle(id: number, username = 'contabilidad'): Promise<Detalle> {
  const respuesta = await get(username, `/api/facturas-proveedor/${id}`)
  expect(respuesta.statusCode, respuesta.body).toBe(200)
  return (respuesta.json() as { factura: Detalle }).factura
}

/** La factura registrada con ese número (el de la factura de ejemplo). */
async function registrada(factura: FacturaDeEjemplo): Promise<Detalle> {
  const fila = await entorno.db
    .selectFrom('erp.facturas_proveedor')
    .select('id')
    .where('clave_acceso', '=', factura.claveAcceso)
    .executeTakeFirst()
  if (!fila) throw new Error(`No se registró la factura ${factura.numeroFactura}`)
  return detalle(fila.id)
}

/** Llega por correo y se registra: el camino normal de una factura. */
async function recibida(factura: FacturaDeEjemplo, opciones: Parameters<typeof recibirCorreo>[1] = {}): Promise<Detalle> {
  recibirCorreo([factura], opciones)
  await revisarBuzon()
  return registrada(factura)
}

const xmlDe = (factura: FacturaDeEjemplo): ArchivoDePrueba => ({ nombre: 'factura.xml', mime: 'text/xml', contenido: factura.xml })
const pdfDe = (factura: FacturaDeEjemplo): ArchivoDePrueba => ({ nombre: 'factura.pdf', mime: 'application/pdf', contenido: factura.pdf })
const subir = (username: string | null, archivos: { xml?: ArchivoDePrueba | null; pdf?: ArchivoDePrueba | null }) =>
  pedirConArchivos(entorno.app, username === null ? null : sesion(username), '/api/facturas-proveedor', archivos)

const revisar = (username: string | null, id: number, datos: Record<string, unknown>) =>
  post(username, `/api/facturas-proveedor/${id}/revision`, datos)
const asignar = (username: string | null, id: number, ordenId: unknown) => post(username, `/api/facturas-proveedor/${id}/orden`, { ordenId })

const auditoriaDe = (facturaId: number) =>
  entorno.db
    .selectFrom('erp.auditoria as a')
    .leftJoin('erp.usuarios as u', 'u.id', 'a.usuario_id')
    .select(['a.accion', 'u.username', 'a.datos_antes', 'a.datos_despues'])
    .where('a.entidad', '=', 'facturas_proveedor')
    .where('a.entidad_id', '=', facturaId)
    .orderBy('a.id')
    .execute()

/** 3 audífonos de Andina: se espera una factura de 72.00. */
const SOLO_ANDINA: Contenido = { items: [{ sku: 'AUD-001', cantidad: 3 }] }

// ── Permisos ─────────────────────────────────────────────────────────────────
describe('Permisos de las facturas de proveedor (PLAN §2)', () => {
  it.each(VEN)('%s ve la bandeja de facturas', async (username) => {
    const datos = await lista(username)
    expect(datos.puedeSubir).toBe(CONCILIAN.includes(username))
    expect(datos.buzon.direccion).toBe('facturas@pruebas.test')
    // En las pruebas nadie revisa el buzón por su cuenta: solo cuando se pide.
    expect(datos.buzon.revisionAutomaticaMinutos).toBeNull()
  })

  it.each(NO_VEN)('%s no ve facturas de proveedor (403)', async (username) => {
    expect((await get(username, '/api/facturas-proveedor')).statusCode).toBe(403)
    expect((await get(username, '/api/facturas-proveedor/1')).statusCode).toBe(403)
    expect((await get(username, '/api/facturas-proveedor/1/pdf')).statusCode).toBe(403)
    expect((await get(username, '/api/ordenes/1/facturas-proveedor')).statusCode).toBe(403)
  })

  it('Finanzas solo consulta: no sube, no revisa el buzón, no asigna ni concilia (403)', async () => {
    expect((await subir('finanzas', {})).statusCode).toBe(403)
    expect((await post('finanzas', '/api/facturas-proveedor/buzon/revisar')).statusCode).toBe(403)
    expect((await asignar('finanzas', 1, 1)).statusCode).toBe(403)
    expect((await revisar('finanzas', 1, { decision: 'CONFORME' })).statusCode).toBe(403)
  })

  it('sin sesión responde 401', async () => {
    expect((await get(null, '/api/facturas-proveedor')).statusCode).toBe(401)
    expect((await subir(null, {})).statusCode).toBe(401)
    expect((await post(null, '/api/facturas-proveedor/buzon/revisar')).statusCode).toBe(401)
  })

  it('una factura que no existe responde 404', async () => {
    expect((await get('contabilidad', '/api/facturas-proveedor/999999')).statusCode).toBe(404)
    expect((await get('contabilidad', '/api/facturas-proveedor/abc')).statusCode).toBe(404)
    expect((await revisar('contabilidad', 999999, { decision: 'CONFORME' })).statusCode).toBe(404)
  })
})

// ── Extracción desde el correo ───────────────────────────────────────────────
describe('Facturas que llegan al buzón (PLAN 9.1–9.6)', () => {
  it('un correo con XML + PDF deja la factura asociada a su orden y conciliada', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero })
    const correo = recibirCorreo([factura], { asunto: 'Factura de diciembre' })

    expect(await revisarBuzon()).toEqual({ revisados: buzon.correos.length, nuevos: 1, facturas: 1, conProblema: 0 })
    expect(correo.leido).toBe(true)

    const registradaAhora = await registrada(factura)
    expect(registradaAhora).toMatchObject({
      numeroFactura: factura.numeroFactura,
      claveAcceso: factura.claveAcceso,
      estado: 'ASOCIADA',
      origen: 'CORREO',
      proveedor: { ruc: ANDINA.ruc, nombre: ANDINA.nombre, enCatalogo: true },
      importes: { subtotal: '62.61', iva: '9.39', total: '72.00' },
      correo: { remitente: ANDINA.email, asunto: 'Factura de diciembre' },
      orden: { id: orden.id, numero: orden.numero, fuenteNumero: 'INFO_ADICIONAL', vendedor: 'Vendedor Uno de ejemplo' },
      conciliacion: { totalEsperado: '72.00', totalFacturado: '72.00', diferencia: '0.00', coincide: true, requiereObservacion: false },
      sinAsociar: null,
      revision: null,
      puedeRevisar: true,
      puedeAsignarOrden: false,
    })
    expect(registradaAhora.infoAdicional).toContainEqual({ nombre: 'Orden de pedido', valor: orden.numero })
    expect(registradaAhora.orden?.pedido).toEqual([
      expect.objectContaining({ sku: 'AUD-001', cantidad: 3, sueltas: 3, enBoxes: [], costoUnitario: '24.00', total: '72.00' }),
    ])
    expect(registradaAhora.conciliacion?.productos).toEqual([
      expect.objectContaining({ codigo: 'AUD-001', cantidadPedida: 3, cantidadFacturada: '3', esperado: '62.61', facturado: '62.61', estado: 'COINCIDE' }),
    ])

    // En la base: lo esperado, la diferencia y la comparación de cada línea.
    const fila = await entorno.db
      .selectFrom('erp.facturas_proveedor')
      .selectAll()
      .where('id', '=', registradaAhora.id)
      .executeTakeFirstOrThrow()
    expect(fila).toMatchObject({ total_esperado: '72.00', diferencia: '0.00', fuente_n_orden: 'INFO_ADICIONAL', origen: 'CORREO', orden_id: orden.id })
    expect(fila.correo_entrante_id).not.toBeNull()
    const detalles = await entorno.db
      .selectFrom('erp.factura_proveedor_detalles')
      .selectAll()
      .where('factura_id', '=', registradaAhora.id)
      .execute()
    expect(detalles).toEqual([
      expect.objectContaining({ codigo: 'AUD-001', cantidad: '3.000000', precio_unitario: '20.869565', subtotal: '62.61', producto_id: de(producto, 'AUD-001'), costo_esperado: '62.61', diferencia: '0.00' }),
    ])
    const entrante = await entorno.db
      .selectFrom('erp.correos_entrantes')
      .selectAll()
      .where('message_id', '=', correo.messageId)
      .executeTakeFirstOrThrow()
    expect(entrante).toMatchObject({ procesado: true, error: null, remitente: ANDINA.email, asunto: 'Factura de diciembre' })

    expect(await auditoriaDe(registradaAhora.id)).toEqual([
      expect.objectContaining({ accion: 'RECIBIR', username: null, datos_despues: expect.objectContaining({ estado: 'ASOCIADA', numeroOrden: orden.numero, origen: 'CORREO' }) }),
    ])
  })

  it('los archivos guardados son, byte a byte, los que llegaron en el correo', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero })
    const { id, archivos } = await recibida(factura)

    const pdf = await get('finanzas', `/api${archivos.pdf}`)
    expect(pdf.statusCode).toBe(200)
    expect(pdf.headers['content-type']).toBe('application/pdf')
    expect(pdf.headers['content-disposition']).toContain(`Factura-${ANDINA.ruc}-${factura.numeroFactura}.pdf`)
    expect(pdf.rawPayload.equals(factura.pdf)).toBe(true)

    const xml = await get('finanzas', `/api/facturas-proveedor/${id}/xml`)
    expect(xml.statusCode).toBe(200)
    expect(xml.rawPayload.equals(factura.xml)).toBe(true)
  })

  it('un correo ya procesado no se vuelve a procesar ni a descargar', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero })
    await recibida(factura)

    const descargas = buzon.descargas
    expect(await revisarBuzon()).toMatchObject({ nuevos: 0, facturas: 0 })
    expect(buzon.descargas).toBe(descargas)
    const veces = await entorno.db.selectFrom('erp.facturas_proveedor').select('id').where('clave_acceso', '=', factura.claveAcceso).execute()
    expect(veces).toHaveLength(1)
  })

  it('un correo sin Message-ID en el sobre se reconoce por su contenido y tampoco se repite', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero })
    recibirCorreo([factura], { sinIdEnSobre: true })
    expect(await revisarBuzon()).toMatchObject({ nuevos: 1, facturas: 1 })
    expect(await revisarBuzon()).toMatchObject({ nuevos: 0, facturas: 0 })
  })

  it('una orden con tres proveedores espera tres facturas: cada una se concilia con lo suyo (D26)', async () => {
    // Sueltos: 3 AUD-001 (Andina) y 2 CAR-001 (ElectroQuito). 2 Posi Box "Carga Total": CAR-001 + 2 CAB-001 + BAT-001 cada una.
    const orden = await crearOrden({
      items: [
        { sku: 'AUD-001', cantidad: 3 },
        { sku: 'CAR-001', cantidad: 2 },
      ],
      boxes: [{ codigo: 'PB-001', cantidad: 2 }],
    })
    const deAndina = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero })
    // ElectroQuito: 2 sueltos + 2 dentro de boxes = 4 cargadores, y 2 baterías dentro de boxes.
    const deElectro = await facturar(ELECTROQUITO, { 'CAR-001': 4, 'BAT-001': 2 }, { orden: orden.numero, autorizada: true })
    recibirCorreo([deAndina])
    recibirCorreo([deElectro], { remitente: ELECTROQUITO.email })
    expect(await revisarBuzon()).toMatchObject({ nuevos: 2, facturas: 2, conProblema: 0 })

    const electro = await registrada(deElectro)
    expect(electro.estado).toBe('ASOCIADA')
    expect(electro.conciliacion).toMatchObject({ totalEsperado: '66.80', totalFacturado: '66.80', coincide: true })
    expect(electro.orden?.pedido).toEqual([
      expect.objectContaining({ sku: 'BAT-001', cantidad: 2, sueltas: 0, enBoxes: [{ box: 'Posi Box Carga Total', cantidad: 2 }] }),
      expect.objectContaining({ sku: 'CAR-001', cantidad: 4, sueltas: 2, enBoxes: [{ box: 'Posi Box Carga Total', cantidad: 2 }] }),
    ])

    // El bloque de la orden: un renglón por proveedor, con lo esperado y lo que ya llegó.
    const bloque = await get('finanzas', `/api/ordenes/${orden.id}/facturas-proveedor`)
    expect(bloque.statusCode).toBe(200)
    const { proveedores } = bloque.json() as {
      proveedores: { proveedor: { ruc: string }; totalEsperado: string; facturas: { numeroFactura: string; estado: string; diferencia: string }[] }[]
    }
    const porRuc = Object.fromEntries(proveedores.map((p) => [p.proveedor.ruc, p]))
    expect(Object.keys(porRuc).sort()).toEqual([ANDINA.ruc, ELECTROQUITO.ruc, PACIFICO.ruc].sort())
    expect(porRuc[ANDINA.ruc]).toMatchObject({ totalEsperado: '72.00', facturas: [{ numeroFactura: deAndina.numeroFactura, estado: 'ASOCIADA', diferencia: '0.00' }] })
    expect(porRuc[ELECTROQUITO.ruc]).toMatchObject({ totalEsperado: '66.80', facturas: [{ numeroFactura: deElectro.numeroFactura }] })
    // Accesorios del Pacífico (4 cables dentro de las boxes) todavía no factura.
    expect(porRuc[PACIFICO.ruc]).toMatchObject({ totalEsperado: '12.40', facturas: [] })
  })

  it('un correo con dos facturas registra las dos, cada una con su PDF', async () => {
    const orden = await crearOrden({ items: [{ sku: 'AUD-001', cantidad: 3 }, { sku: 'CAB-001', cantidad: 4 }] })
    const una = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero })
    const otra = await facturar(PACIFICO, { 'CAB-001': 4 }, { orden: orden.numero })
    recibirCorreo([una, otra])
    expect(await revisarBuzon()).toMatchObject({ nuevos: 1, facturas: 2, conProblema: 0 })

    for (const factura of [una, otra]) {
      const { id, estado } = await registrada(factura)
      expect(estado).toBe('ASOCIADA')
      expect((await get('contabilidad', `/api/facturas-proveedor/${id}/pdf`)).rawPayload.equals(factura.pdf)).toBe(true)
    }
  })

  it('si el número no está en el XML, se toma del texto del PDF', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(ANDINA, { 'AUD-001': 3 }, { ordenEnPdf: orden.numero })
    const registradaAhora = await recibida(factura, { asunto: 'Factura OP-2026-999999' })
    expect(registradaAhora).toMatchObject({ estado: 'ASOCIADA', orden: { id: orden.id, fuenteNumero: 'PDF' } })
  })

  it('si tampoco está en el PDF, se toma del asunto del correo', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(ANDINA, { 'AUD-001': 3 })
    const registradaAhora = await recibida(factura, { asunto: `Factura del pedido ${orden.numero.toLowerCase().replace(/-/g, ' ')}` })
    expect(registradaAhora).toMatchObject({ estado: 'ASOCIADA', orden: { id: orden.id, fuenteNumero: 'ASUNTO' } })
  })

  it('una factura sin PDF se registra igual: los valores salen del XML', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero })
    const registradaAhora = await recibida(factura, { sinPdf: true })
    expect(registradaAhora).toMatchObject({ estado: 'ASOCIADA', archivos: { pdf: null } })
    expect((await get('contabilidad', `/api/facturas-proveedor/${registradaAhora.id}/pdf`)).statusCode).toBe(404)
    expect((await lista()).facturas.find((f) => f.id === registradaAhora.id)?.tienePdf).toBe(false)
  })

  it('las diferencias contra lo acordado se calculan al recibirla', async () => {
    const orden = await crearOrden({ items: [{ sku: 'AUD-001', cantidad: 3 }, { sku: 'AUD-002', cantidad: 2 }] })
    // El proveedor cobra el AUD-001 a 25.00 (acordado: 24.00) y factura 1 AUD-002 de los 2 pedidos.
    const factura = await facturar(ANDINA, { 'AUD-001': 3, 'AUD-002': 1 }, { orden: orden.numero, precios: { 'AUD-001': '25.00' } })
    const registradaAhora = await recibida(factura)

    // Esperado: 3 × 24.00 + 2 × 6.80 = 85.60. Facturado: 75.00 + 6.80 = 81.80.
    expect(registradaAhora.conciliacion).toMatchObject({
      totalEsperado: '85.60',
      totalFacturado: '81.80',
      diferencia: '-3.80',
      totalCoincide: false,
      coincide: false,
      requiereObservacion: true,
    })
    expect(registradaAhora.conciliacion?.productos).toEqual([
      expect.objectContaining({ codigo: 'AUD-001', estado: 'DIFERENCIA_VALOR', esperado: '62.61', facturado: '65.22', diferencia: '2.61' }),
      expect.objectContaining({ codigo: 'AUD-002', estado: 'DIFERENCIA_CANTIDAD', cantidadPedida: 2, cantidadFacturada: '1' }),
    ])
    const enLista = (await lista('finanzas')).facturas.find((f) => f.id === registradaAhora.id)
    expect(enLista).toMatchObject({ estado: 'ASOCIADA', total: '81.80', totalEsperado: '85.60', diferencia: '-3.80', orden: { numero: orden.numero } })
  })
})

// ── Sin asociar y asignación manual ──────────────────────────────────────────
describe('Facturas sin asociar (PLAN 9.5)', () => {
  it('sin N.º de orden en ninguna parte queda SIN_ASOCIAR; Contabilidad le asigna la orden', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(ANDINA, { 'AUD-001': 3 })
    const sinOrden = await recibida(factura, { asunto: 'Factura del mes' })

    expect(sinOrden).toMatchObject({
      estado: 'SIN_ASOCIAR',
      orden: null,
      conciliacion: null,
      sinAsociar: { motivo: 'SIN_NUMERO', numeros: [], fuente: null },
      puedeAsignarOrden: true,
      puedeRevisar: false,
    })
    // Solo se ofrecen órdenes en las que ese proveedor tiene productos.
    expect(sinOrden.sinAsociar?.ordenes[0]).toMatchObject({ id: orden.id, numero: orden.numero, totalEsperado: '72.00', facturas: 0 })
    expect((await detalle(sinOrden.id, 'finanzas')).puedeAsignarOrden).toBe(false)

    // Sin orden no se puede dar por revisada.
    const prematura = await revisar('contabilidad', sinOrden.id, { decision: 'CONFORME' })
    expect(prematura.statusCode).toBe(409)
    expect(error(prematura).mensaje).toMatch(/asignar la orden/)

    const asignada = await asignar('contabilidad', sinOrden.id, orden.id)
    expect(asignada.statusCode, asignada.body).toBe(200)
    expect((asignada.json() as { factura: Detalle }).factura).toMatchObject({
      estado: 'ASOCIADA',
      orden: { id: orden.id, fuenteNumero: 'MANUAL' },
      conciliacion: { totalEsperado: '72.00', diferencia: '0.00', coincide: true },
      sinAsociar: null,
    })
    const fila = await entorno.db
      .selectFrom('erp.factura_proveedor_detalles')
      .select(['producto_id', 'costo_esperado', 'diferencia'])
      .where('factura_id', '=', sinOrden.id)
      .execute()
    expect(fila).toEqual([{ producto_id: de(producto, 'AUD-001'), costo_esperado: '62.61', diferencia: '0.00' }])

    // Una vez asociada no se reasigna.
    const otraVez = await asignar('contabilidad', sinOrden.id, orden.id)
    expect(otraVez.statusCode).toBe(409)

    expect((await auditoriaDe(sinOrden.id)).map((a) => [a.accion, a.username])).toEqual([
      ['RECIBIR', null],
      ['ASIGNAR_ORDEN', 'contabilidad'],
    ])
  })

  it('un número de orden que no existe la deja sin asociar y lo explica', async () => {
    const factura = await facturar(ANDINA, { 'AUD-001': 1 }, { orden: 'OP-2026-999999' })
    expect(await recibida(factura)).toMatchObject({
      estado: 'SIN_ASOCIAR',
      sinAsociar: { motivo: 'ORDEN_INEXISTENTE', numeros: ['OP-2026-999999'], fuente: 'INFO_ADICIONAL' },
    })
  })

  it('una orden en la que no se le pidió nada a ese proveedor no sirve: ni sola ni asignada a mano', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(TECNOSUR, { 'MOU-001': 1 }, { orden: orden.numero })
    const ajena = await recibida(factura, { remitente: TECNOSUR.email })
    expect(ajena).toMatchObject({ estado: 'SIN_ASOCIAR', sinAsociar: { motivo: 'PROVEEDOR_AJENO', numeros: [orden.numero] } })
    expect(ajena.sinAsociar?.ordenes.map((o) => o.id)).not.toContain(orden.id)

    const forzada = await asignar('contabilidad', ajena.id, orden.id)
    expect(forzada.statusCode).toBe(400)
    expect(error(forzada).campos?.ordenId).toMatch(/no se le pidió nada/)
    expect((await asignar('contabilidad', ajena.id, 999999)).statusCode).toBe(400)
    expect((await asignar('contabilidad', ajena.id, 'abc')).statusCode).toBe(400)
  })

  it('dos números de orden distintos: no se adivina cuál es', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: `${orden.numero} y OP-2026-999998` })
    expect(await recibida(factura)).toMatchObject({ estado: 'SIN_ASOCIAR', sinAsociar: { motivo: 'VARIOS_NUMEROS', numeros: [orden.numero, 'OP-2026-999998'] } })
  })

  it('un emisor que no es proveedor del catálogo se registra con el nombre del XML', async () => {
    const factura = await facturar({ ruc: '1790000000001', nombre: 'Proveedor Desconocido S.A. (ejemplo)' }, { 'AUD-001': 1 })
    const desconocida = await recibida(factura, { remitente: 'ventas@desconocido.test' })
    expect(desconocida).toMatchObject({
      estado: 'SIN_ASOCIAR',
      proveedor: { id: null, ruc: '1790000000001', nombre: 'Proveedor Desconocido S.A. (ejemplo)', enCatalogo: false },
    })
    expect(desconocida.sinAsociar?.ordenes).toEqual([])
    expect((await lista()).facturas.find((f) => f.id === desconocida.id)?.proveedor).toEqual({ id: null, ruc: '1790000000001', nombre: null })
  })
})

// ── Correos con problema ─────────────────────────────────────────────────────
describe('Correos de los que no sale una factura', () => {
  const problemaDe = async (messageId: string) => {
    const fila = await entorno.db.selectFrom('erp.correos_entrantes').select(['id', 'procesado', 'error']).where('message_id', '=', messageId).executeTakeFirstOrThrow()
    const enLista = (await lista()).correosConProblema.find((correo) => correo.id === fila.id)
    return { fila, enLista }
  }

  it('un correo sin XML queda anotado con su motivo y no se vuelve a intentar', async () => {
    const factura = await facturar(ANDINA, { 'AUD-001': 1 })
    const correo = recibirCorreo([], {
      asunto: 'Le envío la factura',
      adjuntos: [{ nombre: 'factura.pdf', mime: 'application/pdf', contenido: factura.pdf }],
    })
    expect(await revisarBuzon()).toMatchObject({ nuevos: 1, facturas: 0, conProblema: 1 })

    const { fila, enLista } = await problemaDe(correo.messageId)
    expect(fila).toMatchObject({ procesado: false, error: 'El correo no trae ningún XML adjunto' })
    expect(enLista).toMatchObject({ remitente: ANDINA.email, asunto: 'Le envío la factura', procesado: false })
    expect(await revisarBuzon()).toMatchObject({ nuevos: 0 })
  })

  it('un XML que no es una factura se informa con el nombre del archivo', async () => {
    const correo = recibirCorreo([], { adjuntos: [{ nombre: 'retencion.xml', mime: 'text/xml', contenido: Buffer.from('<comprobanteRetencion/>') }] })
    await revisarBuzon()
    const { fila } = await problemaDe(correo.messageId)
    expect(fila.procesado).toBe(false)
    expect(fila.error).toMatch(/^retencion\.xml: .*no es una factura/)
  })

  it('la misma factura en un segundo correo no se duplica', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero })
    await recibida(factura)

    const reenvio = recibirCorreo([factura], { asunto: 'Reenvío de la factura' })
    expect(await revisarBuzon()).toMatchObject({ nuevos: 1, facturas: 0, conProblema: 1 })
    const { fila } = await problemaDe(reenvio.messageId)
    expect(fila.procesado).toBe(true)
    expect(fila.error).toContain(`La factura ${factura.numeroFactura} ya estaba cargada`)
    const veces = await entorno.db.selectFrom('erp.facturas_proveedor').select('id').where('clave_acceso', '=', factura.claveAcceso).execute()
    expect(veces).toHaveLength(1)
  })

  it('en un correo con una factura buena y un XML dañado, la buena se registra', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const buena = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero })
    const correo = recibirCorreo([], {
      adjuntos: [
        { nombre: 'buena.xml', mime: 'text/xml', contenido: buena.xml },
        { nombre: 'buena.pdf', mime: 'application/pdf', contenido: buena.pdf },
        { nombre: 'rota.xml', mime: 'text/xml', contenido: Buffer.from('<factura><infoTributaria>') },
      ],
    })
    expect(await revisarBuzon()).toMatchObject({ nuevos: 1, facturas: 1, conProblema: 1 })
    expect((await registrada(buena)).estado).toBe('ASOCIADA')
    const { fila } = await problemaDe(correo.messageId)
    expect(fila.procesado).toBe(true)
    expect(fila.error).toMatch(/^rota\.xml: /)
  })

  it('si el servidor de correo no responde, se avisa (503) y no se pierde nada', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero })
    recibirCorreo([factura])

    buzon.caido = true
    try {
      const respuesta = await post('contabilidad', '/api/facturas-proveedor/buzon/revisar')
      expect(respuesta.statusCode).toBe(503)
      expect(error(respuesta).codigo).toBe('BUZON_NO_DISPONIBLE')
      expect((await lista()).buzon.ultimoError).toMatch(/no respondió/)
    } finally {
      buzon.caido = false
    }

    // Cuando vuelve, el correo sigue ahí y se procesa.
    expect(await revisarBuzon()).toMatchObject({ nuevos: 1, facturas: 1 })
    const estado = (await lista()).buzon
    expect(estado.ultimoError).toBeNull()
    expect(estado.ultimaRevision).not.toBeNull()
  })

  it('dos revisiones a la vez no registran dos veces el mismo correo', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero })
    recibirCorreo([factura])
    const [una, otra] = await Promise.all([revisarBuzon('contabilidad'), revisarBuzon('admin')])
    expect(una).toEqual(otra)
    expect(una).toMatchObject({ nuevos: 1, facturas: 1 })
    const veces = await entorno.db.selectFrom('erp.facturas_proveedor').select('id').where('clave_acceso', '=', factura.claveAcceso).execute()
    expect(veces).toHaveLength(1)
  })
})

// ── Carga manual ─────────────────────────────────────────────────────────────
describe('Carga manual de XML + PDF (PLAN 9.7)', () => {
  it.each(CONCILIAN)('%s sube una factura y queda igual que si hubiera llegado por correo', async (username) => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero })
    const respuesta = await subir(username, { xml: xmlDe(factura), pdf: pdfDe(factura) })
    expect(respuesta.statusCode, respuesta.body).toBe(201)

    const subida = (respuesta.json() as { factura: Detalle }).factura
    expect(subida).toMatchObject({
      numeroFactura: factura.numeroFactura,
      estado: 'ASOCIADA',
      origen: 'MANUAL',
      correo: null,
      orden: { id: orden.id, fuenteNumero: 'INFO_ADICIONAL' },
      conciliacion: { coincide: true },
    })
    expect((await get(username, `/api/facturas-proveedor/${subida.id}/pdf`)).rawPayload.equals(factura.pdf)).toBe(true)
    expect(await auditoriaDe(subida.id)).toEqual([expect.objectContaining({ accion: 'RECIBIR', username })])
    const archivo = await entorno.db
      .selectFrom('erp.facturas_proveedor as f')
      .innerJoin('erp.archivos as a', 'a.id', 'f.archivo_xml_id')
      .innerJoin('erp.usuarios as u', 'u.id', 'a.creado_por')
      .select(['a.mime', 'a.nombre_original', 'u.username'])
      .where('f.id', '=', subida.id)
      .executeTakeFirstOrThrow()
    expect(archivo).toEqual({ mime: 'application/xml', nombre_original: `Factura-${ANDINA.ruc}-${factura.numeroFactura}.xml`, username })
  })

  it('el PDF es opcional; sin número de orden queda sin asociar', async () => {
    const factura = await facturar(ANDINA, { 'AUD-001': 1 })
    const respuesta = await subir('contabilidad', { xml: xmlDe(factura) })
    expect(respuesta.statusCode, respuesta.body).toBe(201)
    expect((respuesta.json() as { factura: Detalle }).factura).toMatchObject({ estado: 'SIN_ASOCIAR', origen: 'MANUAL', archivos: { pdf: null } })
  })

  it('no se puede subir dos veces la misma factura (409)', async () => {
    const factura = await facturar(ANDINA, { 'AUD-001': 1 })
    expect((await subir('contabilidad', { xml: xmlDe(factura), pdf: pdfDe(factura) })).statusCode).toBe(201)
    const repetida = await subir('admin', { xml: xmlDe(factura), pdf: pdfDe(factura) })
    expect(repetida.statusCode).toBe(409)
    expect(error(repetida).mensaje).toContain(factura.numeroFactura)
    expect(error(repetida).campos?.xml).toMatch(/ya está cargada/)
  })

  it('rechaza un formulario sin XML, un XML que no es factura y un PDF que no es PDF (400)', async () => {
    const factura = await facturar(ANDINA, { 'AUD-001': 1 })
    const antes = await entorno.db.selectFrom('erp.facturas_proveedor').select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirstOrThrow()

    const sinXml = await subir('contabilidad', { pdf: pdfDe(factura) })
    expect(sinXml.statusCode).toBe(400)
    expect(error(sinXml).campos?.xml).toBe('Adjunta el XML de la factura')

    const noFactura = await subir('contabilidad', { xml: { nombre: 'x.xml', mime: 'text/xml', contenido: Buffer.from('<nota>hola</nota>') } })
    expect(noFactura.statusCode).toBe(400)
    expect(error(noFactura).campos?.xml).toMatch(/no es una factura/)

    // El PDF viaja en el campo del XML: no es un XML válido.
    const cruzado = await subir('contabilidad', { xml: { ...pdfDe(factura), nombre: 'factura.xml' } })
    expect(cruzado.statusCode).toBe(400)

    const noPdf = await subir('contabilidad', { xml: xmlDe(factura), pdf: { nombre: 'factura.pdf', mime: 'application/pdf', contenido: Buffer.from('no soy un PDF') } })
    expect(noPdf.statusCode).toBe(400)
    expect(error(noPdf).campos?.pdf).toMatch(/no es un PDF/)

    const sinFormulario = await post('contabilidad', '/api/facturas-proveedor', {})
    expect(sinFormulario.statusCode).toBe(400)

    const despues = await entorno.db.selectFrom('erp.facturas_proveedor').select((eb) => eb.fn.countAll<number>().as('n')).executeTakeFirstOrThrow()
    expect(Number(despues.n)).toBe(Number(antes.n))
  })
})

// ── Revisión de Contabilidad ─────────────────────────────────────────────────
describe('Revisión: CONFORME u OBSERVADA (PLAN 9.8)', () => {
  it('una factura que coincide se marca conforme sin más', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const { id } = await recibida(await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero }))

    const respuesta = await revisar('contabilidad', id, { decision: 'CONFORME' })
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    expect((respuesta.json() as { factura: Detalle }).factura).toMatchObject({
      estado: 'CONFORME',
      revision: { estado: 'CONFORME', por: 'Contabilidad de ejemplo', observacion: null },
      puedeRevisar: false,
    })
    const fila = await entorno.db.selectFrom('erp.facturas_proveedor').select(['estado', 'revisado_en']).where('id', '=', id).executeTakeFirstOrThrow()
    expect(fila.estado).toBe('CONFORME')
    expect(fila.revisado_en).not.toBeNull()

    // Conforme es el final: no se vuelve a revisar.
    expect((await revisar('contabilidad', id, { decision: 'OBSERVADA', observacion: 'Me equivoqué' })).statusCode).toBe(409)
    expect((await revisar('admin', id, { decision: 'CONFORME' })).statusCode).toBe(409)

    expect((await auditoriaDe(id)).at(-1)).toMatchObject({
      accion: 'REVISAR',
      username: 'contabilidad',
      datos_antes: { estado: 'ASOCIADA' },
      datos_despues: { estado: 'CONFORME', diferencia: '0.00' },
    })
  })

  it('con diferencias: observarla exige explicar qué se observa, y luego se puede dejar conforme', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const cara = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero, precios: { 'AUD-001': '26.00' } })
    const { id, conciliacion } = await recibida(cara)
    expect(conciliacion).toMatchObject({ diferencia: '6.00', requiereObservacion: true })

    const sinMotivo = await revisar('contabilidad', id, { decision: 'OBSERVADA' })
    expect(sinMotivo.statusCode).toBe(400)
    expect(error(sinMotivo).campos?.observacion).toMatch(/qué se observa/)

    // Dejarla conforme con diferencias también exige explicarlo.
    const conformeSinMotivo = await revisar('contabilidad', id, { decision: 'CONFORME', observacion: '   ' })
    expect(conformeSinMotivo.statusCode).toBe(400)
    expect(error(conformeSinMotivo).campos?.observacion).toMatch(/no coincide con lo acordado/)

    const observada = await revisar('contabilidad', id, { decision: 'OBSERVADA', observacion: 'Cobra 26.00 por unidad; lo acordado es 24.00.' })
    expect(observada.statusCode, observada.body).toBe(200)
    expect((observada.json() as { factura: Detalle }).factura).toMatchObject({
      estado: 'OBSERVADA',
      revision: { estado: 'OBSERVADA', observacion: 'Cobra 26.00 por unidad; lo acordado es 24.00.' },
      puedeRevisar: true,
    })
    expect((await revisar('contabilidad', id, { decision: 'OBSERVADA', observacion: 'Otra vez' })).statusCode).toBe(409)

    // El proveedor envía la factura corregida: llega como otra factura de la misma orden.
    const corregida = await recibida(await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero }))
    expect(corregida.conciliacion?.coincide).toBe(true)
    expect(corregida.otrasFacturas).toEqual([expect.objectContaining({ id, numeroFactura: cara.numeroFactura, estado: 'OBSERVADA' })])

    const resuelta = await revisar('admin', id, { decision: 'CONFORME', observacion: 'El proveedor emitió nota de crédito por la diferencia.' })
    expect(resuelta.statusCode, resuelta.body).toBe(200)
    expect((resuelta.json() as { factura: Detalle }).factura.revision).toMatchObject({ estado: 'CONFORME', por: 'Administrador de ejemplo' })
    expect((await auditoriaDe(id)).map((a) => [a.accion, a.username])).toEqual([
      ['RECIBIR', null],
      ['REVISAR', 'contabilidad'],
      ['REVISAR', 'admin'],
    ])
  })

  it('rechaza una decisión que no existe (400)', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const { id } = await recibida(await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero }))
    const respuesta = await revisar('contabilidad', id, { decision: 'APROBADA' })
    expect(respuesta.statusCode).toBe(400)
    expect(error(respuesta).campos?.decision).toBeDefined()
    expect((await revisar('contabilidad', id, { decision: 'OBSERVADA', observacion: 'x'.repeat(501) })).statusCode).toBe(400)
  })

  it('el vendedor no ve los costos: su orden no cambia y el bloque de facturas le responde 403', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    await recibida(await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero }))
    expect((await get('vendedor1', `/api/ordenes/${orden.id}/facturas-proveedor`)).statusCode).toBe(403)
    const suOrden = await get('vendedor1', `/api/ordenes/${orden.id}`)
    expect(suOrden.statusCode).toBe(200)
    expect(suOrden.body).not.toContain('costo')
    expect((await get('contabilidad', '/api/ordenes/999999/facturas-proveedor')).statusCode).toBe(404)
  })
})

// ── Buzón real ───────────────────────────────────────────────────────────────
/** ¿Está levantado GreenMail (`pnpm servicios:up`)? Sin él, la prueba del buzón real se omite. */
const puertoAbierto = (puerto: number) =>
  new Promise<boolean>((resolver) => {
    const conexion = net.connect({ host: env.IMAP_HOST, port: puerto })
    const terminar = (disponible: boolean) => {
      conexion.destroy()
      resolver(disponible)
    }
    conexion.setTimeout(1500, () => terminar(false))
    conexion.once('connect', () => terminar(true))
    conexion.once('error', () => terminar(false))
  })
const greenmailDisponible = (await puertoAbierto(env.IMAP_PORT)) && (await puertoAbierto(env.SMTP_PORT))
const GREENMAIL_API = `http://${env.SMTP_HOST}:${process.env.GREENMAIL_API_PORT || '8081'}/api`

describe('Extraer la factura de un correo real: SMTP → GreenMail → IMAP (criterio de aceptación, D14)', () => {
  it.skipIf(!greenmailDisponible)('el correo del proveedor con XML + PDF termina como factura asociada, con su PDF', async () => {
    const orden = await crearOrden(SOLO_ANDINA)
    const factura = await facturar(ANDINA, { 'AUD-001': 3 }, { orden: orden.numero })
    // Buzón único: no se mezcla con los correos de ejemplo que haya en GreenMail.
    const direccion = `facturas-${randomBytes(6).toString('hex')}@pruebas.test`

    const smtp = createTransport({ host: env.SMTP_HOST, port: env.SMTP_PORT, secure: false })
    try {
      await smtp.sendMail({
        from: `Facturación Andina <${ANDINA.email}>`,
        to: direccion,
        subject: 'Factura electrónica de su pedido',
        text: 'Adjuntamos su factura electrónica.',
        attachments: [
          { filename: `${factura.nombreBase}.xml`, content: factura.xml, contentType: 'text/xml' },
          { filename: `${factura.nombreBase}.pdf`, content: factura.pdf, contentType: 'application/pdf' },
        ],
      })
    } finally {
      smtp.close()
    }

    try {
      const servicio = crearServicioFacturas({
        db: entorno.db,
        almacen: crearAlmacen(),
        catalogo: crearCatalogoLocal(entorno.db),
        buzon: crearBuzonImap({ usuario: direccion }),
      })
      expect(await servicio.revisarBuzon()).toEqual({ revisados: 1, nuevos: 1, facturas: 1, conProblema: 0 })
      // La segunda vuelta reconoce el correo por su Message-ID.
      expect(await servicio.revisarBuzon()).toEqual({ revisados: 1, nuevos: 0, facturas: 0, conProblema: 0 })

      const registradaAhora = await registrada(factura)
      expect(registradaAhora).toMatchObject({
        estado: 'ASOCIADA',
        origen: 'CORREO',
        correo: { remitente: ANDINA.email, asunto: 'Factura electrónica de su pedido' },
        orden: { id: orden.id, fuenteNumero: 'INFO_ADICIONAL' },
        conciliacion: { totalEsperado: '72.00', totalFacturado: '72.00', coincide: true },
      })
      const pdf = await get('contabilidad', `/api/facturas-proveedor/${registradaAhora.id}/pdf`)
      expect(pdf.rawPayload.equals(factura.pdf)).toBe(true)
      const xml = await get('contabilidad', `/api/facturas-proveedor/${registradaAhora.id}/xml`)
      expect(xml.rawPayload.equals(factura.xml)).toBe(true)
    } finally {
      await fetch(`${GREENMAIL_API}/user/${encodeURIComponent(direccion)}`, { method: 'DELETE' }).catch(() => {})
    }
  })

  it('con el servidor de correo apagado, abrir el buzón falla en vez de quedarse esperando', async () => {
    const original = { host: env.IMAP_HOST, port: env.IMAP_PORT }
    // Puerto 9 (discard): en la máquina de desarrollo no hay nada escuchando.
    Object.assign(env, { IMAP_HOST: '127.0.0.1', IMAP_PORT: 9 })
    try {
      await expect(crearBuzonImap().abrir()).rejects.toThrow()
    } finally {
      Object.assign(env, { IMAP_HOST: original.host, IMAP_PORT: original.port })
    }
  })
})
