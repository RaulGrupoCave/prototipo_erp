import { randomBytes } from 'node:crypto'
import { existsSync } from 'node:fs'
import net from 'node:net'
import path from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import { env } from '../src/config/env.ts'
import { iniciarColaDeCorreos } from '../src/jobs/cola-correos.ts'
import { crearAlmacen, directorioDeAlmacenamiento } from '../src/modules/archivos/almacen.ts'
import { crearServicioCorreo, type ServicioCorreo } from '../src/modules/correo/correo.service.ts'
import { crearTransporteSmtp, type MensajeCorreo, type TransporteCorreo } from '../src/modules/correo/transporte.ts'
import { crearServicioDocumentos } from '../src/modules/documentos/documentos.service.ts'
import { crearServicioNotificaciones } from '../src/modules/notificaciones/notificaciones.service.ts'
import { sembrar } from '../src/seeds/index.ts'
import { borrarCotizaciones, cerrarPool } from './ayudas.ts'
import { type Cookies, type Entorno, type ErrorApi, iniciarSesion, pedir, prepararApi, restablecerUsuarios } from './ayudas-api.ts'
import { leerPdf } from './ayudas-pdf.ts'

const textoDe = async (pdf: Buffer) => (await leerPdf(pdf)).texto

// ── Formas de las respuestas que se revisan ──────────────────────────────────
interface CorreoApi {
  id: number
  tipo: 'ORDEN_CLIENTE' | 'ORDEN_VENDEDOR' | 'ORDEN_PROVEEDOR' | 'AVISO_BODEGA'
  proveedor: { id: number; nombre: string } | null
  destinatario: string
  asunto: string
  estado: 'PENDIENTE' | 'ENVIADO' | 'ERROR'
  intentos: number
  error: string | null
  enviadoEn: string | null
  adjunto: string | null
}
interface Bitacora {
  correos: CorreoApi[]
  puedeReenviar: boolean
}
interface Aprobada {
  orden: { id: number; numero: string }
  correos: { enviados: number; conError: number }
}
interface Bandeja {
  notificaciones: { id: number; tipo: string; titulo: string; mensaje: string; entidad: string | null; entidadId: number | null; leida: boolean }[]
  noLeidas: number
}

// ── Preparación ──────────────────────────────────────────────────────────────
const MAX_INTENTOS = 2
const REMITENTE = 'ERP de pruebas <erp@pruebas.test>'

let entorno: Entorno
/** La misma cola que el servidor pone a reintentar cada cierto tiempo (`jobs/cola-correos.ts`). */
let cola: ServicioCorreo
const sesiones: Record<string, Cookies> = {}
const usuarios: Record<string, number> = {}
const producto: Record<string, number> = {}
const posiBox: Record<string, number> = {}
const proveedor: Record<string, number> = {}
let ultimaCotizacionPrevia = 0

const LOS_ANDES = {
  identificacion: '1799900056001',
  razonSocial: 'Comercial Los Andes S.A. (ejemplo)',
  direccion: 'Av. Inventada 100 y Calle Uno',
  ciudad: 'Quito',
  email: 'compras@losandes.cliente.test',
  telefono: '0220000101',
}
const CORREO_VENDEDOR1 = 'vendedor1@positronics.test'
const ANDINA = 'pedidos@andina.proveedor.test'
const ELECTROQUITO = 'pedidos@electroquito.proveedor.test'
const PACIFICO = 'pedidos@pacifico.proveedor.test'

function servicioDeCorreo(transporte: TransporteCorreo): ServicioCorreo {
  const almacen = crearAlmacen()
  return crearServicioCorreo({
    db: entorno.db,
    transporte,
    almacen,
    documentos: crearServicioDocumentos({ db: entorno.db, almacen }),
    notificaciones: crearServicioNotificaciones({ db: entorno.db }),
    config: { maxIntentos: MAX_INTENTOS, remitente: REMITENTE },
  })
}

beforeAll(async () => {
  entorno = await prepararApi({ configCorreo: { maxIntentos: MAX_INTENTOS, remitente: REMITENTE } })
  cola = servicioDeCorreo(entorno.correo)
  await restablecerUsuarios(entorno.db)

  for (const username of ['admin', 'vendedor1', 'vendedor2', 'contabilidad', 'finanzas', 'bodega']) {
    sesiones[username] = await iniciarSesion(entorno.app, username)
    usuarios[username] = (
      await entorno.db.selectFrom('erp.usuarios').select('id').where('username', '=', username).executeTakeFirstOrThrow()
    ).id
  }
  for (const fila of await entorno.db.selectFrom('catalogo.productos').select(['id', 'sku']).execute()) producto[fila.sku] = fila.id
  for (const fila of await entorno.db.selectFrom('catalogo.posi_box_preestablecidas').select(['id', 'codigo']).execute()) {
    posiBox[fila.codigo] = fila.id
  }
  for (const fila of await entorno.db.selectFrom('catalogo.proveedores').select(['id', 'email_pedidos']).execute()) {
    proveedor[fila.email_pedidos] = fila.id
  }
  const ultima = await entorno.db
    .selectFrom('erp.cotizaciones')
    .select((eb) => eb.fn.max('id').as('id'))
    .executeTakeFirst()
  ultimaCotizacionPrevia = ultima?.id ?? 0
})

afterAll(async () => {
  // Se borra todo lo que crearon estas pruebas y se restauran clientes y plantillas del seed.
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
const id = (mapa: Record<string, number>, clave: string): number => {
  const valor = mapa[clave]
  if (valor === undefined) throw new Error(`No existe ${clave} en los datos de ejemplo`)
  return valor
}
const item = (sku: string, cantidad: number) => ({ productoId: id(producto, sku), cantidad })

const post = (username: string | null, url: string, cuerpo: Record<string, unknown> = {}) =>
  pedir(entorno.app, username === null ? null : sesion(username), 'POST', url, cuerpo)
const get = (username: string | null, url: string) => pedir(entorno.app, username === null ? null : sesion(username), 'GET', url)
const error = (respuesta: { json: () => unknown }) => (respuesta.json() as ErrorApi).error

/**
 * Cotización con productos de TRES proveedores, sueltos y dentro de una Posi Box:
 *
 * - 2 × AUD-001 (Andina: venta 39.90, costo 24.00) y 1 × CAB-001 (Pacífico: venta 6.90, costo 3.10) sueltos.
 * - 2 Posi Box PB-001 (49.90): cada una 1 × CAR-001 y 1 × BAT-001 (ElectroQuito: costos 8.20 y 17.00) y 2 × CAB-001.
 *
 * Con 10 % de descuento: productos 186.50 − 18.65 = 167.85 a pagar.
 * Se espera de Andina 48.00, de ElectroQuito 50.40 y de Pacífico 15.50 (5 cables).
 */
const CONTENIDO = () => ({
  descuentoPorcentaje: '10',
  items: [item('AUD-001', 2), item('CAB-001', 1)],
  boxes: [{ posiBoxOrigenId: id(posiBox, 'PB-001'), cantidad: 2, items: [item('CAR-001', 1), item('CAB-001', 2), item('BAT-001', 1)] }],
})

/** Crea la cotización y la aprueba. Antes vacía lo "enviado" para revisar solo lo de esta orden. */
async function aprobarNueva({ username = 'vendedor1', cliente = LOS_ANDES }: { username?: string; cliente?: typeof LOS_ANDES } = {}) {
  const creada = await post(username, '/api/cotizaciones', { cliente, ...CONTENIDO() })
  expect(creada.statusCode, creada.body).toBe(201)
  const cotizacionId = (creada.json() as { cotizacion: { id: number } }).cotizacion.id

  entorno.correo.enviados.length = 0
  const respuesta = await post(username, `/api/cotizaciones/${cotizacionId}/aprobar`)
  expect(respuesta.statusCode, respuesta.body).toBe(200)
  return respuesta.json() as Aprobada
}

const enviadoA = (destinatario: string): MensajeCorreo => {
  const mensaje = entorno.correo.enviados.find((m) => m.destinatario === destinatario)
  if (!mensaje) throw new Error(`No se envió ningún correo a ${destinatario}`)
  return mensaje
}
const pdfAdjunto = (mensaje: MensajeCorreo): Buffer => {
  expect(mensaje.adjuntos, mensaje.destinatario).toHaveLength(1)
  const adjunto = mensaje.adjuntos[0]
  if (!adjunto) throw new Error('Sin adjunto')
  expect(adjunto.mime).toBe('application/pdf')
  expect(adjunto.contenido.subarray(0, 5).toString('latin1')).toBe('%PDF-')
  return adjunto.contenido
}

async function bitacora(username: string, ordenId: number): Promise<Bitacora> {
  const respuesta = await get(username, `/api/ordenes/${ordenId}/correos`)
  expect(respuesta.statusCode, respuesta.body).toBe(200)
  return respuesta.json() as Bitacora
}
const correoDe = (lista: Bitacora, destinatario: string): CorreoApi => {
  const correo = lista.correos.find((c) => c.destinatario === destinatario)
  if (!correo) throw new Error(`La bitácora no tiene un correo para ${destinatario}`)
  return correo
}

/** Simula el servidor de correo rechazando lo que va a `destinatario`; al terminar, vuelve a funcionar. */
async function conFalloPara<T>(destinatario: string | 'TODOS', prueba: () => Promise<T>): Promise<T> {
  entorno.correo.fallarSi = (mensaje) =>
    destinatario === 'TODOS' || mensaje.destinatario === destinatario ? 'connect ECONNREFUSED (servidor de correo de prueba caído)' : null
  try {
    return await prueba()
  } finally {
    entorno.correo.fallarSi = null
  }
}

// ── Al aprobar: PDF y correos ────────────────────────────────────────────────
describe('Aprobar la cotización: PDF adjunto a cliente, vendedor y cada proveedor (5.1, 5.3, D12, D26)', () => {
  let aprobada: Aprobada

  it('envía un correo al cliente, otro al vendedor y uno a cada proveedor, todos con su PDF', async () => {
    aprobada = await aprobarNueva()
    expect(aprobada.correos).toEqual({ enviados: 5, conError: 0 })

    expect(entorno.correo.enviados.map((m) => m.destinatario).sort()).toEqual(
      [LOS_ANDES.email, CORREO_VENDEDOR1, ANDINA, ELECTROQUITO, PACIFICO].sort(),
    )
    for (const mensaje of entorno.correo.enviados) {
      expect(mensaje.remitente).toBe(REMITENTE)
      expect(mensaje.asunto).toContain(aprobada.orden.numero)
      expect(mensaje.html).toContain(aprobada.orden.numero)
      expect(mensaje.texto).toContain(aprobada.orden.numero)
      pdfAdjunto(mensaje)
    }
    expect(enviadoA(LOS_ANDES.email).adjuntos[0]?.nombre).toBe(`${aprobada.orden.numero}.pdf`)
    expect(enviadoA(ANDINA).adjuntos[0]?.nombre).toBe(`${aprobada.orden.numero}-proveedor-1799900013001.pdf`)
  })

  it('el cliente y el vendedor reciben el mismo PDF, con precios de venta, descuento e IVA', async () => {
    const delCliente = pdfAdjunto(enviadoA(LOS_ANDES.email))
    expect(pdfAdjunto(enviadoA(CORREO_VENDEDOR1)).equals(delCliente)).toBe(true)

    const texto = await textoDe(delCliente)
    for (const esperado of [aprobada.orden.numero, LOS_ANDES.razonSocial, 'Posi Box Carga Total', '$39,90', '$49,90', 'Descuento (10 %)', '- $18,65', 'IVA 15 %', '$167,85']) {
      expect(texto, esperado).toContain(esperado)
    }
    // Ni costos ni proveedores.
    for (const prohibido of ['$24,00', '$17,00', '$50,40', 'Precio acordado', 'ElectroQuito']) {
      expect(texto, prohibido).not.toContain(prohibido)
    }
    expect(enviadoA(LOS_ANDES.email).texto).toContain('$167,85')
  })

  it('cada proveedor recibe un PDF distinto, solo con sus productos y el precio acordado (D27)', async () => {
    const pdfs = { andina: pdfAdjunto(enviadoA(ANDINA)), electroquito: pdfAdjunto(enviadoA(ELECTROQUITO)), pacifico: pdfAdjunto(enviadoA(PACIFICO)) }
    expect(pdfs.andina.equals(pdfs.electroquito)).toBe(false)
    expect(pdfs.electroquito.equals(pdfs.pacifico)).toBe(false)

    const andina = await textoDe(pdfs.andina)
    expect(andina).toContain('AUD-001')
    expect(andina).toContain('$24,00')
    expect(andina).toContain('$48,00')
    expect(andina).not.toContain('CAB-001')

    // ElectroQuito: lo suyo va DENTRO de las Posi Box (1 por box × 2 boxes).
    const electroquito = await textoDe(pdfs.electroquito)
    for (const esperado of ['CAR-001', '$8,20', '$16,40', 'BAT-001', '$17,00', '$34,00', '$50,40']) {
      expect(electroquito, esperado).toContain(esperado)
    }

    // Pacífico: 1 cable suelto + 2 por box × 2 boxes = 5, en una sola línea.
    const pacifico = await textoDe(pdfs.pacifico)
    expect(pacifico).toContain('CAB-001')
    expect(pacifico).toMatch(/ 5 \$\d+,\d\d \$15,50/)

    for (const [nombre, texto] of Object.entries({ andina, electroquito, pacifico })) {
      expect(texto, nombre).toContain(aprobada.orden.numero)
      // Nada de lo que ve el cliente: precios de venta, descuento, total de la orden, ni quién compra.
      for (const prohibido of ['$39,90', '$6,90', '$49,90', '$167,85', 'Descuento', 'Posi Box', 'Los Andes', LOS_ANDES.email]) {
        expect(texto, `${nombre}: ${prohibido}`).not.toContain(prohibido)
      }
    }
    // El correo del proveedor tampoco menciona el total de la venta.
    expect(enviadoA(ELECTROQUITO).html).not.toContain('167,85')
    expect(enviadoA(ELECTROQUITO).texto).toContain('Distribuidora ElectroQuito')
  })

  it('el total del PDF de cada proveedor es el que se espera que facture', async () => {
    const documentos = await entorno.db
      .selectFrom('erp.orden_proveedor_documentos')
      .select(['proveedor_id', 'total_costo_esperado', 'archivo_pdf_id'])
      .where('orden_id', '=', aprobada.orden.id)
      .execute()
    const porProveedor = new Map(documentos.map((d) => [d.proveedor_id, d]))
    expect(porProveedor.get(id(proveedor, ANDINA))?.total_costo_esperado).toBe('48.00')
    expect(porProveedor.get(id(proveedor, ELECTROQUITO))?.total_costo_esperado).toBe('50.40')
    expect(porProveedor.get(id(proveedor, PACIFICO))?.total_costo_esperado).toBe('15.50')
    expect(documentos.every((d) => d.archivo_pdf_id !== null)).toBe(true)
  })

  it('los PDF quedan guardados con nombre aleatorio y su huella SHA-256', async () => {
    const orden = await entorno.db
      .selectFrom('erp.ordenes_pedido')
      .select(['estado', 'archivo_pdf_id'])
      .where('id', '=', aprobada.orden.id)
      .executeTakeFirstOrThrow()
    expect(orden.estado).toBe('OP_ENVIADA')
    if (orden.archivo_pdf_id === null) throw new Error('La orden quedó sin PDF')

    const archivo = await entorno.db.selectFrom('erp.archivos').selectAll().where('id', '=', orden.archivo_pdf_id).executeTakeFirstOrThrow()
    expect(archivo).toMatchObject({ nombre_original: `${aprobada.orden.numero}.pdf`, mime: 'application/pdf', creado_por: null })
    expect(archivo.sha256).toMatch(/^[0-9a-f]{64}$/)
    expect(Number(archivo.tamano)).toBe(pdfAdjunto(enviadoA(LOS_ANDES.email)).length)
    // En disco no lleva el número de orden ni el nombre original (PLAN §8).
    expect(archivo.ruta_almacenamiento).toMatch(/^\d{4}-\d{2}\/[0-9a-f]{32}\.pdf$/)
    expect(existsSync(path.join(directorioDeAlmacenamiento(), archivo.ruta_almacenamiento))).toBe(true)
  })

  it('la bitácora de la orden registra cada correo como ENVIADO', async () => {
    const lista = await bitacora('vendedor1', aprobada.orden.id)
    expect(lista.correos.map((c) => [c.tipo, c.destinatario, c.estado, c.intentos])).toEqual([
      ['ORDEN_CLIENTE', LOS_ANDES.email, 'ENVIADO', 1],
      ['ORDEN_VENDEDOR', CORREO_VENDEDOR1, 'ENVIADO', 1],
      // Los proveedores, en el orden en que aparecen sus productos en la orden.
      ['ORDEN_PROVEEDOR', ANDINA, 'ENVIADO', 1],
      ['ORDEN_PROVEEDOR', PACIFICO, 'ENVIADO', 1],
      ['ORDEN_PROVEEDOR', ELECTROQUITO, 'ENVIADO', 1],
    ])
    for (const correo of lista.correos) {
      expect(correo.enviadoEn).toEqual(expect.any(String))
      expect(correo.error).toBeNull()
      expect(correo.asunto).toContain(aprobada.orden.numero)
    }
    expect(correoDe(lista, ELECTROQUITO).proveedor).toEqual({
      id: id(proveedor, ELECTROQUITO),
      nombre: 'Distribuidora ElectroQuito Cía. Ltda. (ejemplo)',
    })
    expect(correoDe(lista, LOS_ANDES.email).proveedor).toBeNull()
  })

  it('volver a encolar o a pasar la cola no duplica ni reenvía nada', async () => {
    await entorno.db.transaction().execute((trx) => cola.encolarDeOrden(trx, aprobada.orden.id))
    expect(await cola.enviarPendientes({ ordenId: aprobada.orden.id })).toEqual({ enviados: 0, conError: 0 })
    expect((await bitacora('vendedor1', aprobada.orden.id)).correos).toHaveLength(5)
    expect(entorno.correo.enviados).toHaveLength(5)
  })

  it('el Administrador aprueba la cotización de un vendedor: el respaldo va al vendedor, no al administrador', async () => {
    const borrador = await post('vendedor2', '/api/cotizaciones', { cliente: LOS_ANDES, ...CONTENIDO() })
    const cotizacionId = (borrador.json() as { cotizacion: { id: number } }).cotizacion.id
    entorno.correo.enviados.length = 0
    expect((await post('admin', `/api/cotizaciones/${cotizacionId}/aprobar`)).statusCode).toBe(200)

    const destinatarios = entorno.correo.enviados.map((m) => m.destinatario)
    expect(destinatarios).toContain('vendedor2@positronics.test')
    expect(destinatarios).not.toContain('admin@positronics.test')
  })
})

describe('Plantillas de correo guardadas en la base (5.4)', () => {
  it('el seed carga una plantilla provisional por cada tipo de correo', async () => {
    const tipos = await entorno.db.selectFrom('erp.plantillas_correo').select('tipo').orderBy('tipo').execute()
    expect(tipos.map((t) => t.tipo)).toEqual(['AVISO_BODEGA', 'ORDEN_CLIENTE', 'ORDEN_PROVEEDOR', 'ORDEN_VENDEDOR'])
  })

  it('cambiar la plantilla en la base cambia el correo, sin tocar código', async () => {
    const plantilla = entorno.db.updateTable('erp.plantillas_correo').where('tipo', '=', 'ORDEN_CLIENTE')
    const original = await entorno.db
      .selectFrom('erp.plantillas_correo')
      .select(['asunto', 'cuerpo_html'])
      .where('tipo', '=', 'ORDEN_CLIENTE')
      .executeTakeFirstOrThrow()
    await plantilla
      .set({ asunto: 'Tu pedido {{numeroOrden}} va en camino', cuerpo_html: '<p>Hola {{clienteNombre}}, formato nuevo: {{totalPagar}}.</p>' })
      .execute()

    try {
      const { orden } = await aprobarNueva()
      const mensaje = enviadoA(LOS_ANDES.email)
      expect(mensaje.asunto).toBe(`Tu pedido ${orden.numero} va en camino`)
      expect(mensaje.html).toBe(`<p>Hola ${LOS_ANDES.razonSocial}, formato nuevo: $167,85.</p>`)
      expect(mensaje.texto).toBe(`Hola ${LOS_ANDES.razonSocial}, formato nuevo: $167,85.`)
      // Las demás plantillas siguen igual.
      expect(enviadoA(CORREO_VENDEDOR1).asunto).toContain('Respaldo de la orden de pedido')
    } finally {
      await plantilla.set(original).execute()
    }
  })
})

// ── Fallos, reintentos y reenvío ─────────────────────────────────────────────
describe('Cola de correos: un fallo no revierte la orden y se reintenta (5.2)', () => {
  let aprobada: Aprobada

  const fila = async (destinatario: string) =>
    entorno.db
      .selectFrom('erp.correos_salientes')
      .select(['id', 'estado', 'intentos', 'error', 'enviado_en'])
      .where('orden_id', '=', aprobada.orden.id)
      .where('destinatario', '=', destinatario)
      .executeTakeFirstOrThrow()

  const bandeja = async (username: string) => (await get(username, '/api/notificaciones')).json() as Bandeja

  it('si falla el correo de un proveedor, la orden se crea igual y ese correo queda en ERROR', async () => {
    aprobada = await conFalloPara(ELECTROQUITO, () => aprobarNueva())

    expect(aprobada.correos).toEqual({ enviados: 4, conError: 1 })
    expect(aprobada.orden.numero).toMatch(/^OP-\d{4}-\d{6}$/)
    expect((await get('vendedor1', `/api/ordenes/${aprobada.orden.id}`)).statusCode).toBe(200)

    expect(await fila(ELECTROQUITO)).toMatchObject({ estado: 'ERROR', intentos: 1, enviado_en: null })
    expect((await fila(ELECTROQUITO)).error).toContain('ECONNREFUSED')
    expect(await fila(LOS_ANDES.email)).toMatchObject({ estado: 'ENVIADO', intentos: 1, error: null })
    expect(entorno.correo.enviados.map((m) => m.destinatario)).not.toContain(ELECTROQUITO)
  })

  it('con el servidor de correo caído del todo, la orden también se crea y todo queda por reintentar', async () => {
    const caida = await conFalloPara('TODOS', () => aprobarNueva())
    expect(caida.correos).toEqual({ enviados: 0, conError: 5 })
    const lista = await bitacora('vendedor1', caida.orden.id)
    expect(lista.correos.map((c) => c.estado)).toEqual(['ERROR', 'ERROR', 'ERROR', 'ERROR', 'ERROR'])

    // Vuelve el servidor: la cola los saca en su siguiente vuelta.
    entorno.correo.enviados.length = 0
    expect(await cola.enviarPendientes({ ordenId: caida.orden.id })).toEqual({ enviados: 5, conError: 0 })
    expect((await bitacora('vendedor1', caida.orden.id)).correos.every((c) => c.estado === 'ENVIADO' && c.intentos === 2)).toBe(true)
    expect(entorno.correo.enviados).toHaveLength(5)
  })

  it('al agotar los intentos automáticos deja de reintentar y avisa al vendedor en la campana', async () => {
    const antes = (await bandeja('vendedor1')).noLeidas

    // Segundo intento (el último automático), todavía con el servidor rechazando a ese proveedor.
    const resultado = await conFalloPara(ELECTROQUITO, () => cola.enviarPendientes({ ordenId: aprobada.orden.id }))
    expect(resultado).toEqual({ enviados: 0, conError: 1 })
    expect(await fila(ELECTROQUITO)).toMatchObject({ estado: 'ERROR', intentos: MAX_INTENTOS })

    const despues = await bandeja('vendedor1')
    expect(despues.noLeidas).toBe(antes + 1)
    expect(despues.notificaciones[0]).toMatchObject({
      tipo: 'CORREO_NO_ENVIADO',
      titulo: `No se pudo enviar un correo de la orden ${aprobada.orden.numero}`,
      entidad: 'ordenes_pedido',
      entidadId: aprobada.orden.id,
      leida: false,
    })
    expect(despues.notificaciones[0]?.mensaje).toContain(ELECTROQUITO)
    // El aviso es solo para el vendedor de la orden.
    expect((await bandeja('vendedor2')).notificaciones.some((n) => n.entidadId === aprobada.orden.id)).toBe(false)

    // La cola ya no lo toca (ni vuelve a avisar), aunque el servidor ya funcione.
    expect(await cola.enviarPendientes({ ordenId: aprobada.orden.id })).toEqual({ enviados: 0, conError: 0 })
    expect(await fila(ELECTROQUITO)).toMatchObject({ estado: 'ERROR', intentos: MAX_INTENTOS })
    expect((await bandeja('vendedor1')).noLeidas).toBe(antes + 1)
  })

  it('solo el vendedor de la orden o un Administrador pueden reenviar', async () => {
    const { id: correoId } = await fila(ELECTROQUITO)
    const url = `/api/ordenes/${aprobada.orden.id}/correos/${correoId}/reenviar`

    expect((await post(null, url)).statusCode).toBe(401)
    // Contabilidad, Finanzas y Bodega no generan órdenes: no reenvían sus correos.
    for (const username of ['contabilidad', 'finanzas', 'bodega']) {
      expect((await post(username, url)).statusCode, username).toBe(403)
    }
    // Para otro vendedor la orden no existe.
    expect((await post('vendedor2', url)).statusCode).toBe(404)
    expect(await fila(ELECTROQUITO)).toMatchObject({ estado: 'ERROR', intentos: MAX_INTENTOS })
  })

  it('si el reenvío vuelve a fallar, sigue en ERROR con el motivo a la vista', async () => {
    const { id: correoId } = await fila(ELECTROQUITO)
    const respuesta = await conFalloPara(ELECTROQUITO, () =>
      post('vendedor1', `/api/ordenes/${aprobada.orden.id}/correos/${correoId}/reenviar`),
    )
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    const correo = correoDe(respuesta.json() as Bitacora, ELECTROQUITO)
    expect(correo).toMatchObject({ estado: 'ERROR', intentos: MAX_INTENTOS + 1, enviadoEn: null })
    expect(correo.error).toContain('ECONNREFUSED')
  })

  it('el vendedor lo reenvía a mano: sale con su PDF y queda ENVIADO y auditado', async () => {
    const { id: correoId } = await fila(ELECTROQUITO)
    entorno.correo.enviados.length = 0

    const respuesta = await post('vendedor1', `/api/ordenes/${aprobada.orden.id}/correos/${correoId}/reenviar`)
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    const lista = respuesta.json() as Bitacora
    expect(correoDe(lista, ELECTROQUITO)).toMatchObject({ estado: 'ENVIADO', intentos: MAX_INTENTOS + 2, error: null })
    expect(lista.correos.every((c) => c.estado === 'ENVIADO')).toBe(true)

    expect(entorno.correo.enviados.map((m) => m.destinatario)).toEqual([ELECTROQUITO])
    expect(await textoDe(pdfAdjunto(enviadoA(ELECTROQUITO)))).toContain('$50,40')

    const auditoria = await entorno.db
      .selectFrom('erp.auditoria')
      .select(['accion', 'usuario_id', 'datos_despues'])
      .where('entidad', '=', 'correos_salientes')
      .where('entidad_id', '=', correoId)
      .orderBy('id', 'desc')
      .executeTakeFirstOrThrow()
    expect(auditoria).toMatchObject({ accion: 'REENVIAR', usuario_id: usuarios.vendedor1, datos_despues: { estado: 'ENVIADO' } })
  })

  it('un correo ya enviado no se vuelve a enviar', async () => {
    const { id: correoId } = await fila(ELECTROQUITO)
    entorno.correo.enviados.length = 0
    const respuesta = await post('vendedor1', `/api/ordenes/${aprobada.orden.id}/correos/${correoId}/reenviar`)
    expect(respuesta.statusCode).toBe(409)
    expect(error(respuesta).mensaje).toBe('Este correo ya fue enviado')
    expect(entorno.correo.enviados).toHaveLength(0)
  })

  it('no se puede reenviar un correo usando el número de otra orden', async () => {
    const otra = await conFalloPara(PACIFICO, () => aprobarNueva({ username: 'vendedor2' }))
    const ajeno = (await bitacora('admin', otra.orden.id)).correos.find((c) => c.destinatario === PACIFICO)
    if (!ajeno) throw new Error('Falta el correo de la otra orden')

    // El correo es de la orden de vendedor2: colgado de la orden de vendedor1 no existe.
    expect((await post('vendedor1', `/api/ordenes/${aprobada.orden.id}/correos/${ajeno.id}/reenviar`)).statusCode).toBe(404)
    expect((await post('vendedor1', `/api/ordenes/${aprobada.orden.id}/correos/abc/reenviar`)).statusCode).toBe(404)

    // El Administrador sí puede reenviar el de cualquier orden.
    const respuesta = await post('admin', `/api/ordenes/${otra.orden.id}/correos/${ajeno.id}/reenviar`)
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    expect(correoDe(respuesta.json() as Bitacora, PACIFICO).estado).toBe('ENVIADO')
  })
})

describe('Reintento automático de la cola (jobs/cola-correos.ts)', () => {
  it('pasa la cola cada N segundos, sin encimar una vuelta con la anterior, y se puede detener', async () => {
    vi.useFakeTimers()
    try {
      let terminar: () => void = () => {}
      const enviarPendientes = vi.fn(
        () =>
          new Promise<{ enviados: number; conError: number }>((resolver) => {
            terminar = () => resolver({ enviados: 0, conError: 0 })
          }),
      )
      const detener = iniciarColaDeCorreos({ enviarPendientes }, 30)

      expect(enviarPendientes).not.toHaveBeenCalled()
      await vi.advanceTimersByTimeAsync(30_000)
      expect(enviarPendientes).toHaveBeenCalledTimes(1)

      // La primera vuelta sigue en curso (servidor lento): la siguiente se salta.
      await vi.advanceTimersByTimeAsync(30_000)
      expect(enviarPendientes).toHaveBeenCalledTimes(1)

      terminar()
      await vi.advanceTimersByTimeAsync(30_000)
      expect(enviarPendientes).toHaveBeenCalledTimes(2)

      terminar()
      detener()
      await vi.advanceTimersByTimeAsync(120_000)
      expect(enviarPendientes).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})

// ── Bitácora y descargas: quién ve qué ───────────────────────────────────────
describe('Bitácora de correos y descarga de los PDF (5.6, PLAN §2)', () => {
  let aprobada: Aprobada

  beforeAll(async () => {
    aprobada = await aprobarNueva()
  })

  it('la bitácora la ve quien puede ver la orden; para los demás la orden no existe', async () => {
    const url = `/api/ordenes/${aprobada.orden.id}/correos`
    expect((await get(null, url)).statusCode).toBe(401)
    for (const username of ['vendedor1', 'admin', 'contabilidad', 'finanzas']) {
      expect((await get(username, url)).statusCode, username).toBe(200)
    }
    // Otro vendedor (D21) y Bodega (la orden aún no tiene despacho aprobado): 404.
    expect((await get('vendedor2', url)).statusCode).toBe(404)
    expect((await get('bodega', url)).statusCode).toBe(404)
    expect((await get('vendedor1', '/api/ordenes/999999/correos')).statusCode).toBe(404)
  })

  it('indica quién puede reenviar: el vendedor de la orden y el Administrador', async () => {
    expect((await bitacora('vendedor1', aprobada.orden.id)).puedeReenviar).toBe(true)
    expect((await bitacora('admin', aprobada.orden.id)).puedeReenviar).toBe(true)
    expect((await bitacora('contabilidad', aprobada.orden.id)).puedeReenviar).toBe(false)
    expect((await bitacora('finanzas', aprobada.orden.id)).puedeReenviar).toBe(false)
  })

  it('el enlace al PDF del proveedor (con costos) solo se da a quien revisa facturas de proveedor', async () => {
    const delVendedor = await bitacora('vendedor1', aprobada.orden.id)
    expect(correoDe(delVendedor, LOS_ANDES.email).adjunto).toBe(`/ordenes/${aprobada.orden.id}/pdf`)
    expect(correoDe(delVendedor, CORREO_VENDEDOR1).adjunto).toBe(`/ordenes/${aprobada.orden.id}/pdf`)
    expect(correoDe(delVendedor, ANDINA).adjunto).toBeNull()

    for (const username of ['contabilidad', 'finanzas', 'admin']) {
      expect(correoDe(await bitacora(username, aprobada.orden.id), ANDINA).adjunto, username).toBe(
        `/ordenes/${aprobada.orden.id}/proveedores/${id(proveedor, ANDINA)}/pdf`,
      )
    }
    // La bitácora nunca trae importes de costo.
    expect((await get('vendedor1', `/api/ordenes/${aprobada.orden.id}/correos`)).body.toLowerCase()).not.toContain('costo')
  })

  it('el PDF de la orden lo descarga quien puede verla, y es el mismo que se envió', async () => {
    const url = `/api/ordenes/${aprobada.orden.id}/pdf`
    const respuesta = await get('vendedor1', url)
    expect(respuesta.statusCode).toBe(200)
    expect(respuesta.headers['content-type']).toBe('application/pdf')
    expect(respuesta.headers['content-disposition']).toBe(`attachment; filename="${aprobada.orden.numero}.pdf"`)
    expect(respuesta.headers['cache-control']).toBe('private, no-store')
    expect(respuesta.rawPayload.equals(pdfAdjunto(enviadoA(LOS_ANDES.email)))).toBe(true)

    for (const username of ['admin', 'contabilidad', 'finanzas']) expect((await get(username, url)).statusCode, username).toBe(200)
    expect((await get(null, url)).statusCode).toBe(401)
    expect((await get('vendedor2', url)).statusCode).toBe(404)
    expect((await get('bodega', url)).statusCode).toBe(404)
    expect((await get('vendedor1', '/api/ordenes/999999/pdf')).statusCode).toBe(404)
  })

  it('el PDF de un proveedor lo descargan Contabilidad, Finanzas y Admin; el vendedor no (lleva costos)', async () => {
    const url = `/api/ordenes/${aprobada.orden.id}/proveedores/${id(proveedor, ANDINA)}/pdf`
    for (const username of ['contabilidad', 'finanzas', 'admin']) {
      const respuesta = await get(username, url)
      expect(respuesta.statusCode, username).toBe(200)
      expect(respuesta.rawPayload.equals(pdfAdjunto(enviadoA(ANDINA))), username).toBe(true)
    }
    expect((await get('vendedor1', url)).statusCode).toBe(403)
    expect((await get('bodega', url)).statusCode).toBe(403)
    expect((await get(null, url)).statusCode).toBe(401)

    // Un proveedor que no participa en la orden (TecnoSur) no tiene PDF en ella.
    const tecnosur = id(proveedor, 'pedidos@tecnosur.proveedor.test')
    expect((await get('contabilidad', `/api/ordenes/${aprobada.orden.id}/proveedores/${tecnosur}/pdf`)).statusCode).toBe(404)
  })

  it('una orden creada antes de que existieran los PDF los recibe al pedirlos, idénticos', async () => {
    const antes = await entorno.db
      .selectFrom('erp.ordenes_pedido')
      .select('archivo_pdf_id')
      .where('id', '=', aprobada.orden.id)
      .executeTakeFirstOrThrow()
    await entorno.db.updateTable('erp.ordenes_pedido').set({ archivo_pdf_id: null }).where('id', '=', aprobada.orden.id).execute()
    await entorno.db
      .updateTable('erp.orden_proveedor_documentos')
      .set({ archivo_pdf_id: null })
      .where('orden_id', '=', aprobada.orden.id)
      .execute()

    const respuesta = await get('vendedor1', `/api/ordenes/${aprobada.orden.id}/pdf`)
    expect(respuesta.statusCode).toBe(200)
    expect(respuesta.rawPayload.equals(pdfAdjunto(enviadoA(LOS_ANDES.email)))).toBe(true)

    // Es el mismo contenido: no se guarda dos veces, se reutiliza el archivo que ya existía.
    const despues = await entorno.db
      .selectFrom('erp.ordenes_pedido')
      .select('archivo_pdf_id')
      .where('id', '=', aprobada.orden.id)
      .executeTakeFirstOrThrow()
    expect(despues.archivo_pdf_id).toBe(antes.archivo_pdf_id)
    const documentos = await entorno.db
      .selectFrom('erp.orden_proveedor_documentos')
      .select('archivo_pdf_id')
      .where('orden_id', '=', aprobada.orden.id)
      .execute()
    expect(documentos.every((d) => d.archivo_pdf_id !== null)).toBe(true)
  })
})

// ── Envío real por SMTP ──────────────────────────────────────────────────────
/** ¿Está levantado GreenMail (`pnpm servicios:up`)? Sin él, la prueba de SMTP real se omite. */
const greenmailDisponible = await new Promise<boolean>((resolver) => {
  const conexion = net.connect({ host: env.SMTP_HOST, port: env.SMTP_PORT })
  const terminar = (disponible: boolean) => {
    conexion.destroy()
    resolver(disponible)
  }
  conexion.setTimeout(1500, () => terminar(false))
  conexion.once('connect', () => terminar(true))
  conexion.once('error', () => terminar(false))
})
const GREENMAIL_API = `http://${env.SMTP_HOST}:${process.env.GREENMAIL_API_PORT || '8081'}/api`

describe('Envío real por SMTP a GreenMail (D14)', () => {
  it.skipIf(!greenmailDisponible)('el correo llega al buzón del cliente con el PDF de la orden adjunto', async () => {
    // Buzón único: no se mezcla con los correos de ejemplo que haya en GreenMail.
    const buzon = `prueba-smtp-${randomBytes(6).toString('hex')}@pruebas.test`
    // El primer intento (transporte en memoria) falla solo para ese buzón: queda en cola.
    const { orden } = await conFalloPara(buzon, () => aprobarNueva({ cliente: { ...LOS_ANDES, email: buzon } }))

    const smtp = crearTransporteSmtp()
    try {
      expect(await servicioDeCorreo(smtp).enviarPendientes({ ordenId: orden.id })).toEqual({ enviados: 1, conError: 0 })
    } finally {
      smtp.cerrar?.()
    }

    try {
      const recibidos = (await (await fetch(`${GREENMAIL_API}/user/${encodeURIComponent(buzon)}/messages/INBOX`)).json()) as {
        subject: string
        mimeMessage: string
      }[]
      expect(recibidos).toHaveLength(1)
      const mensaje = recibidos[0]
      if (!mensaje) throw new Error('GreenMail no recibió el correo')
      expect(mensaje.subject).toContain(orden.numero)
      expect(mensaje.mimeMessage).toContain(`To: ${buzon}`)
      expect(mensaje.mimeMessage).toContain('From: ERP de pruebas <erp@pruebas.test>')
      expect(mensaje.mimeMessage).toContain(`filename=${orden.numero}.pdf`)

      // El adjunto que llegó es, byte a byte, el PDF de la orden.
      const base64 = /Content-Type: application\/pdf[\s\S]*?\r\n\r\n([A-Za-z0-9+/=\r\n]+?)\r\n--/.exec(mensaje.mimeMessage)?.[1]
      if (!base64) throw new Error('El correo recibido no trae el PDF adjunto')
      const delServidor = (await get('vendedor1', `/api/ordenes/${orden.id}/pdf`)).rawPayload
      expect(Buffer.from(base64.replace(/\s/g, ''), 'base64').equals(delServidor)).toBe(true)
    } finally {
      await fetch(`${GREENMAIL_API}/user/${encodeURIComponent(buzon)}`, { method: 'DELETE' })
    }

    expect(correoDe(await bitacora('vendedor1', orden.id), buzon)).toMatchObject({ estado: 'ENVIADO', intentos: 2 })
  })
})
