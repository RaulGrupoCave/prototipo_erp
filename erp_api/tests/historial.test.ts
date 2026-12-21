import { randomBytes } from 'node:crypto'
import { sql } from 'kysely'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { facturaDeEjemplo } from '../src/modules/facturas-proveedor/ejemplo.ts'
import { aEvento, type Contexto, type Evento } from '../src/modules/historial/eventos.ts'
import type { FilaEvento } from '../src/modules/historial/historial.repository.ts'
import { ORDENES_POR_PAGINA } from '../src/modules/historial/historial.service.ts'
import { CLIENTES, PRODUCTOS } from '../src/seeds/datos.ts'
import { sembrar } from '../src/seeds/index.ts'
import { borrarCotizaciones, cerrarPool, crearOrden as crearOrdenEnBase, obtenerPool } from './ayudas.ts'
import {
  type Cookies,
  type Entorno,
  type ErrorApi,
  iniciarSesion,
  pedir,
  pedirConArchivo,
  pedirConArchivos,
  prepararApi,
  restablecerUsuarios,
} from './ayudas-api.ts'

interface Pagina {
  ordenes: { id: number; numero: string; estado: string; vendedor: { id: number; nombre: string } }[]
  total: number
  pagina: number
  paginas: number
  vendedores: { id: number; nombre: string }[]
}
type Paso = Omit<Evento, 'en'> & { en: string }
interface Historial {
  orden: { id: number; numero: string; estado: string }
  eventos: Paso[]
}
interface OrdenCreada {
  id: number
  numero: string
}

let entorno: Entorno
const sesiones: Record<string, Cookies> = {}
const usuarios: Record<string, { id: number; nombre: string }> = {}
const producto: Record<string, number> = {}
let ultimaCotizacionPrevia = 0

const LOS_ANDES = '1799900056001'
const VEN = ['admin', 'contabilidad', 'finanzas', 'multirol']
const NO_VEN = ['vendedor1', 'vendedor2', 'bodega']

beforeAll(async () => {
  entorno = await prepararApi()
  await restablecerUsuarios(entorno.db)
  for (const username of [...VEN, ...NO_VEN]) {
    sesiones[username] = await iniciarSesion(entorno.app, username)
    usuarios[username] = await entorno.db
      .selectFrom('erp.usuarios')
      .select(['id', 'nombre'])
      .where('username', '=', username)
      .executeTakeFirstOrThrow()
  }
  for (const fila of await entorno.db.selectFrom('catalogo.productos').select(['id', 'sku']).execute()) producto[fila.sku] = fila.id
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

const sesion = (username: string): Cookies => sesiones[username] ?? {}
const usuario = (username: string) => usuarios[username] ?? { id: 0, nombre: '' }
const post = (username: string, url: string, cuerpo: Record<string, unknown> = {}) =>
  pedir(entorno.app, sesion(username), 'POST', url, cuerpo)
const get = (username: string | null, url: string) => pedir(entorno.app, username === null ? null : sesion(username), 'GET', url)

/** Hace la petición y exige que salga bien. */
async function bien<T>(respuesta: ReturnType<typeof post>): Promise<T> {
  const { statusCode, body } = await respuesta
  expect(statusCode, body).toBeLessThan(300)
  return JSON.parse(body) as T
}
const historialDe = (username: string, ordenId: number) => bien<Historial>(get(username, `/api/historial/ordenes/${ordenId}`))
const buscar = (filtros: Record<string, string | number> = {}) =>
  bien<Pagina>(get('contabilidad', `/api/historial/ordenes?${new URLSearchParams(Object.entries(filtros).map(([k, v]) => [k, String(v)]))}`))

function clienteDelSeed(cambios: { telefono?: string } = {}) {
  const cliente = CLIENTES.find((c) => c.identificacion === LOS_ANDES)
  if (!cliente) throw new Error('El seed no tiene al cliente de las pruebas')
  const { identificacion, razon_social: razonSocial, direccion, ciudad, email, telefono } = cliente
  return { identificacion, razonSocial, direccion, ciudad, email, telefono, ...cambios }
}
const cables = (cantidad: number) => [{ productoId: producto['CAB-001'], cantidad }]

const paso = (historial: Historial, titulo: string | RegExp): Paso => {
  const encontrado = historial.eventos.find((e) => (typeof titulo === 'string' ? e.titulo === titulo : titulo.test(e.titulo)))
  if (!encontrado) throw new Error(`No está el paso ${titulo}: ${historial.eventos.map((e) => e.titulo).join(' | ')}`)
  return encontrado
}
const dato = (evento: Paso, etiqueta: string) => evento.datos.find((d) => d.etiqueta === etiqueta)?.valor

// ── Redacción de los pasos (sin base de datos) ───────────────────────────────
describe('Redacción de cada paso a partir de la auditoría', () => {
  const contexto: Contexto = {
    nombres: { usuarios: new Map([[1, 'Ana']]), clientes: new Map(), bodegas: new Map(), tiposCliente: new Map(), proveedores: new Map() },
    verDetalleDePagos: true,
    facturas: new Map(),
  }
  const fila = (cambios: Partial<FilaEvento>): FilaEvento => ({
    id: 1,
    entidad: 'cotizaciones',
    entidad_id: 1,
    accion: 'EDITAR',
    datos_antes: null,
    datos_despues: null,
    created_at: new Date(),
    usuario_nombre: 'Ana',
    ...cambios,
  })

  it('una edición dice solo lo que cambió, con su valor anterior', () => {
    const evento = aEvento(
      fila({
        datos_antes: { descuentoPorcentaje: '5.00', totalPagar: '10.00', observacion: null, productos: [{ nombre: 'Cable', cantidad: 1 }] },
        datos_despues: { descuentoPorcentaje: '5.00', totalPagar: '20.00', observacion: 'Urgente', productos: [{ nombre: 'Cable', cantidad: 2 }] },
      }),
      contexto,
    )
    expect(evento.cambios).toEqual([
      { campo: 'Productos', antes: '1 × Cable', despues: '2 × Cable' },
      { campo: 'Total', antes: '$10,00', despues: '$20,00' },
      { campo: 'Observación', antes: null, despues: 'Urgente' },
    ])
  })

  it('un registro anterior a la Fase 10 no inventa cambios en lo que no se guardaba', () => {
    const evento = aEvento(
      fila({ datos_antes: { totalPagar: '10.00' }, datos_despues: { totalPagar: '10.00', productos: [{ nombre: 'Cable', cantidad: 2 }] } }),
      contexto,
    )
    expect(evento.cambios).toEqual([])
    expect(evento.datos).toEqual([])
  })

  it('si se guardó sin cambiar nada, lo dice', () => {
    const iguales = { razonSocial: 'Ejemplo S.A.', email: 'a@ejemplo.test' }
    const evento = aEvento(fila({ entidad: 'clientes', datos_antes: iguales, datos_despues: iguales }), contexto)
    expect(evento).toMatchObject({ cambios: [], datos: [{ etiqueta: 'Cambios', valor: 'ninguno' }] })
  })

  it('las diferencias negativas de una factura se leen bien', () => {
    const evento = aEvento(
      fila({ entidad: 'facturas_proveedor', accion: 'REVISAR', datos_despues: { estado: 'OBSERVADA', diferencia: '-1234.50' } }),
      contexto,
    )
    expect(evento.datos).toEqual([{ etiqueta: 'Diferencia', valor: '−$1.234,50' }])
  })

  it('una acción desconocida o con datos raros se muestra igual, sin fallar', () => {
    expect(aEvento(fila({ accion: 'ALGO_NUEVO' }), contexto).titulo).toBe('algo nuevo (cotizaciones)')
    expect(() => aEvento(fila({ datos_antes: [1, 2], datos_despues: 'texto' }), contexto)).not.toThrow()
    expect(aEvento(fila({ usuario_nombre: null }), contexto).por).toBeNull()
  })
})

// ── Línea de tiempo ──────────────────────────────────────────────────────────
describe('Línea de tiempo de una orden (PLAN 10.1 y 10.2)', () => {
  let orden: OrdenCreada
  let otraOrden: OrdenCreada
  let numeroFactura = ''

  beforeAll(async () => {
    const { cotizacion } = await bien<{ cotizacion: { id: number } }>(
      post('vendedor1', '/api/cotizaciones', { cliente: clienteDelSeed(), descuentoPorcentaje: '10', items: cables(2) }),
    )
    await bien(
      pedir(entorno.app, sesion('vendedor1'), 'PUT', `/api/cotizaciones/${cotizacion.id}`, {
        cliente: clienteDelSeed({ telefono: '0999000111' }),
        descuentoPorcentaje: '0',
        observacion: 'Entregar en la tarde',
        items: cables(3),
      }),
    )

    // El correo del cliente falla al aprobar; después el vendedor lo reenvía a mano.
    entorno.correo.fallarSi = (mensaje) => (mensaje.destinatario === clienteDelSeed().email ? 'buzón lleno' : null)
    orden = (await bien<{ orden: OrdenCreada }>(post('vendedor1', `/api/cotizaciones/${cotizacion.id}/aprobar`))).orden
    entorno.correo.fallarSi = null
    const { correos } = await bien<{ correos: { id: number; estado: string }[] }>(get('vendedor1', `/api/ordenes/${orden.id}/correos`))
    const fallido = correos.find((correo) => correo.estado === 'ERROR')
    await bien(post('vendedor1', `/api/ordenes/${orden.id}/correos/${fallido?.id}/reenviar`))

    // Otra orden del MISMO cliente, que además le cambia el teléfono: no es de esta historia.
    const otra = await bien<{ cotizacion: { id: number } }>(
      post('vendedor2', '/api/cotizaciones', { cliente: clienteDelSeed({ telefono: '0888000222' }), descuentoPorcentaje: '0', items: cables(1) }),
    )
    otraOrden = (await bien<{ orden: OrdenCreada }>(post('vendedor2', `/api/cotizaciones/${otra.cotizacion.id}/aprobar`))).orden

    const { registro } = await bien<{ registro: { bodegaId: number } }>(get('contabilidad', `/api/ordenes/${orden.id}/registro-cliente`))
    const { id: tipoClienteId } = await entorno.db.selectFrom('erp.tipos_cliente').select('id').orderBy('id').executeTakeFirstOrThrow()
    const { razonSocial, direccion, ciudad, email } = clienteDelSeed()
    await bien(
      post('contabilidad', `/api/ordenes/${orden.id}/registro-cliente`, {
        cliente: { razonSocial, direccion, ciudad, email, telefono: '0777000333' },
        tipoClienteId,
        vendedorId: usuario('vendedor2').id,
        bodegaId: registro.bodegaId,
        condicionPago: 'POR_PARTES',
        partes: ['10.00', '10.70'],
        observacion: null,
      }),
    )
    await bien(post('finanzas', `/api/ordenes/${orden.id}/despacho/rechazar`, { comentario: 'Falta el primer pago' }))

    const { id: formaPagoId } = await entorno.db
      .selectFrom('erp.formas_pago')
      .select('id')
      .where('nombre', '=', 'Transferencia')
      .executeTakeFirstOrThrow()
    const { id: partePagoId } = await entorno.db
      .selectFrom('erp.orden_partes_pago')
      .select('id')
      .where('orden_id', '=', orden.id)
      .orderBy('numero_parte')
      .executeTakeFirstOrThrow()
    await bien(
      pedirConArchivo(
        entorno.app,
        sesion('finanzas'),
        `/api/ordenes/${orden.id}/pagos`,
        { formaPagoId: String(formaPagoId), referencia: 'TRF-HISTORIAL', monto: '10.00', partePagoId: String(partePagoId) },
        { nombre: 'pago.pdf', mime: 'application/pdf', contenido: Buffer.concat([Buffer.from('%PDF-1.4\n% '), randomBytes(24)]) },
      ),
    )
    await bien(post('finanzas', `/api/ordenes/${orden.id}/despacho/aprobar`))
    await bien(post('bodega', `/api/ordenes/${orden.id}/despacho`, { transportista: 'Transportes de Ejemplo', numeroGuia: 'GUIA-77' }))

    // La factura llega sin N.º de orden: Contabilidad la asigna y la observa.
    const { proveedor_ruc: ruc, proveedor_nombre: nombre } = await entorno.db
      .selectFrom('erp.orden_items')
      .select(['proveedor_ruc', 'proveedor_nombre'])
      .where('orden_id', '=', orden.id)
      .executeTakeFirstOrThrow()
    const costo = PRODUCTOS.find((p) => p.sku === 'CAB-001')?.costo_proveedor ?? '0'
    const factura = await facturaDeEjemplo({
      proveedor: { ruc, nombre },
      lineas: [{ sku: 'CAB-001', nombre: 'Cable', cantidad: 3, precioConIva: costo }],
      secuencial: 900_000_001,
      fecha: new Date(),
    })
    numeroFactura = factura.numeroFactura
    const subida = await bien<{ factura: { id: number } }>(
      pedirConArchivos(entorno.app, sesion('contabilidad'), '/api/facturas-proveedor', {
        xml: { nombre: 'factura.xml', mime: 'text/xml', contenido: factura.xml },
      }),
    )
    await bien(post('contabilidad', `/api/facturas-proveedor/${subida.factura.id}/orden`, { ordenId: orden.id }))
    await bien(
      post('contabilidad', `/api/facturas-proveedor/${subida.factura.id}/revision`, { decision: 'OBSERVADA', observacion: 'Falta el sello' }),
    )
  })

  it('cuenta todo el recorrido, en el orden en que ocurrió', async () => {
    const { eventos } = await historialDe('finanzas', orden.id)
    const sinCorreos = eventos.filter((e) => e.tipo !== 'CORREO').map((e) => e.titulo.replace(/(COT|OP)-\d{4}-\d{6}/, '$1'))
    expect(sinCorreos).toEqual([
      'Cotización COT creada',
      'Datos del cliente revisados',
      'Cotización editada',
      'Descuento del cliente actualizado',
      'Cotización aprobada',
      'Orden de pedido OP creada',
      'Datos del cliente revisados',
      'Cliente registrado por Contabilidad',
      'Despacho rechazado por Finanzas',
      'Pago registrado por $10,00',
      'Despacho aprobado por Finanzas',
      'Orden despachada por Bodega',
      `Factura de proveedor ${numeroFactura} recibida`,
      `Factura ${numeroFactura} asignada a la orden`,
      `Factura ${numeroFactura} marcada observada`,
    ])
    expect(eventos.map((e) => e.id)).toEqual(eventos.map((e) => e.id).sort((a, b) => a - b))
  })

  it('cada cambio de estado de la orden queda registrado, sin saltos y con su autor', async () => {
    const historial = await historialDe('contabilidad', orden.id)
    expect(historial.eventos.filter((e) => e.estadoOrden !== null).map((e) => [e.estadoOrden, e.por])).toEqual([
      ['OP_ENVIADA', usuario('vendedor1').nombre],
      ['OP_CLIENTE_REGISTRADO', usuario('contabilidad').nombre],
      ['OP_DESPACHO_RECHAZADO', usuario('finanzas').nombre],
      ['OP_DESPACHO_APROBADO', usuario('finanzas').nombre],
      ['OP_DESPACHADA', usuario('bodega').nombre],
    ])
    expect(historial.orden).toMatchObject({ id: orden.id, numero: orden.numero, estado: 'OP_DESPACHADA' })
  })

  it('la edición de la cotización dice qué cambió: productos, descuento, total y observación', async () => {
    const editada = paso(await historialDe('contabilidad', orden.id), 'Cotización editada')
    const nombre = PRODUCTOS.find((p) => p.sku === 'CAB-001')?.nombre ?? ''
    expect(editada.cambios).toEqual([
      { campo: 'Productos', antes: `2 × ${nombre}`, despues: `3 × ${nombre}` },
      { campo: 'Descuento', antes: '10 %', despues: '0 %' },
      { campo: 'Total', antes: '$12,42', despues: '$20,70' },
      { campo: 'Observación', antes: null, despues: 'Entregar en la tarde' },
    ])
  })

  it('el % que se le guarda al cliente al aprobar queda auditado (D23)', async () => {
    const actualizado = paso(await historialDe('contabilidad', orden.id), 'Descuento del cliente actualizado')
    expect(actualizado.cambios).toEqual([{ campo: 'Descuento para su próxima cotización', antes: '10 %', despues: '0 %' }])
    // La otra orden lo deja igual: no hay nada que registrar.
    const otra = await historialDe('contabilidad', otraOrden.id)
    expect(otra.eventos.some((e) => e.titulo === 'Descuento del cliente actualizado')).toBe(false)
  })

  it('los identificadores se muestran con su nombre', async () => {
    const historial = await historialDe('contabilidad', orden.id)
    const registro = paso(historial, 'Cliente registrado por Contabilidad')
    expect(registro.cambios).toEqual([
      { campo: 'Vendedor de la orden', antes: usuario('vendedor1').nombre, despues: usuario('vendedor2').nombre },
    ])
    expect(dato(registro, 'Condición de pago')).toBe('Por partes')
    expect(dato(registro, 'Partes')).toBe('1.ª $10,00 · 2.ª $10,70')
    expect(dato(paso(historial, 'Orden despachada por Bodega'), 'Número de guía')).toBe('GUIA-77')
    expect(dato(paso(historial, 'Despacho rechazado por Finanzas'), 'Comentario')).toBe('Falta el primer pago')
    expect(dato(paso(historial, /recibida$/), 'Orden')).toBe('Llegó sin asociar')
    expect(JSON.stringify(historial.eventos)).not.toMatch(/N\.º \d/)
  })

  it('del cliente solo muestra lo que se cambió desde esta orden, no desde otra', async () => {
    const telefonos = async (id: number) =>
      (await historialDe('contabilidad', id)).eventos.flatMap((e) => e.cambios.filter((c) => c.campo === 'Teléfono').map((c) => c.despues))
    expect(await telefonos(orden.id)).toEqual(['0999000111', '0777000333'])
    expect(await telefonos(otraOrden.id)).toEqual(['0888000222'])
  })

  it('los correos: los automáticos sin autor, el que falló con su motivo y el reenvío con quién lo pidió', async () => {
    const correos = (await historialDe('contabilidad', orden.id)).eventos.filter((e) => e.tipo === 'CORREO')
    const resumen = correos.map((e) => [e.titulo, e.por])
    expect(resumen).toContainEqual(['Correo enviado al vendedor', null])
    expect(resumen).toContainEqual(['Correo enviado al proveedor', null])
    expect(resumen).toContainEqual(['No se pudo enviar el correo al cliente', null])
    expect(resumen).toContainEqual(['Correo reenviado al cliente', usuario('vendedor1').nombre])
    expect(resumen).toContainEqual(['Correo enviado al encargado de bodega', null])
    expect(correos).toHaveLength(5)
    expect(correos.find((e) => e.titulo.startsWith('No se pudo'))?.datos).toContainEqual({ etiqueta: 'Motivo', valor: 'buzón lleno' })
  })

  it('Contabilidad ve cuánto se pagó, pero la forma de pago y la referencia son de Finanzas', async () => {
    const enFinanzas = paso(await historialDe('finanzas', orden.id), /^Pago registrado/)
    expect(dato(enFinanzas, 'Forma de pago')).toBe('Transferencia')
    expect(dato(enFinanzas, 'Referencia')).toBe('TRF-HISTORIAL')

    const respuesta = await get('contabilidad', `/api/historial/ordenes/${orden.id}`)
    expect(respuesta.body).not.toContain('TRF-HISTORIAL')
    const enContabilidad = paso(respuesta.json() as Historial, /^Pago registrado/)
    expect(dato(enContabilidad, 'Saldo pendiente')).toBe('$10,70')
    expect(dato(enContabilidad, 'Forma de pago')).toBeUndefined()
  })

  it('solo Admin, Contabilidad y Finanzas ven el historial (PLAN §2)', async () => {
    for (const url of ['/api/historial/ordenes', `/api/historial/ordenes/${orden.id}`]) {
      expect((await get(null, url)).statusCode).toBe(401)
      for (const username of VEN) expect((await get(username, url)).statusCode, `${username} ${url}`).toBe(200)
      // Ni siquiera el vendedor de la orden o quien la despachó.
      for (const username of NO_VEN) expect((await get(username, url)).statusCode, `${username} ${url}`).toBe(403)
    }
  })

  it('una orden que no existe responde 404', async () => {
    for (const id of ['999999999', 'abc', '0']) expect((await get('admin', `/api/historial/ordenes/${id}`)).statusCode, id).toBe(404)
  })

  // ── Búsqueda ──
  it('filtra por N.º de orden, completo o en parte, sin tratar % ni _ como comodines', async () => {
    expect((await buscar({ numero: orden.numero })).ordenes.map((o) => o.id)).toEqual([orden.id])
    expect((await buscar({ numero: orden.numero.toLowerCase().slice(3) })).ordenes.map((o) => o.id)).toContain(orden.id)
    expect((await buscar({ numero: '%' })).total).toBe(0)
    expect((await buscar({ numero: '_' })).total).toBe(0)
  })

  it('filtra por cliente: nombre o identificación', async () => {
    const { razonSocial } = clienteDelSeed()
    for (const cliente of [razonSocial.toUpperCase(), LOS_ANDES, LOS_ANDES.slice(2, 10)]) {
      expect((await buscar({ cliente })).ordenes.map((o) => o.id), cliente).toEqual([otraOrden.id, orden.id])
    }
    expect((await buscar({ cliente: 'nadie con este nombre' })).ordenes).toEqual([])
  })

  it('filtra por vendedor (el que tiene asignado hoy) y por estado, y los filtros se suman', async () => {
    const vendedor2 = usuario('vendedor2')
    const suyas = await buscar({ vendedorId: vendedor2.id })
    // Contabilidad le pasó la primera orden.
    expect(suyas.ordenes.map((o) => o.id)).toEqual([otraOrden.id, orden.id])
    expect(suyas.vendedores).toContainEqual(vendedor2)
    expect((await buscar({ estado: 'OP_DESPACHADA' })).ordenes.map((o) => o.id)).toEqual([orden.id])
    expect((await buscar({ vendedorId: vendedor2.id, estado: 'OP_ENVIADA' })).ordenes.map((o) => o.id)).toEqual([otraOrden.id])
  })

  it('filtra por fechas con los días de Ecuador, ambos incluidos', async () => {
    // 5 de marzo a las 04:59 UTC todavía es 4 de marzo en Ecuador (UTC−5).
    await sql`UPDATE erp.ordenes_pedido SET created_at = '2020-03-05T04:59:00Z' WHERE id = ${otraOrden.id}`.execute(entorno.db)
    const ids = async (filtros: Record<string, string>) => (await buscar(filtros)).ordenes.map((o) => o.id)
    expect(await ids({ desde: '2020-03-04', hasta: '2020-03-04' })).toEqual([otraOrden.id])
    expect(await ids({ desde: '2020-03-05', hasta: '2020-03-05' })).toEqual([])
    expect(await ids({ hasta: '2020-03-03' })).toEqual([])
    expect(await ids({ desde: '2020-03-05' })).toEqual([orden.id])
  })

  it('un filtro vacío no filtra y uno no válido responde 400 en su campo', async () => {
    expect((await buscar({ numero: ' ', cliente: '', vendedorId: '', estado: '', desde: '', hasta: '', pagina: '' })).total).toBe(2)
    for (const [consulta, campo] of [
      ['estado=OTRO', 'estado'],
      ['vendedorId=abc', 'vendedorId'],
      ['desde=2026-02-30', 'desde'],
      ['desde=2026-05-02&hasta=2026-05-01', 'hasta'],
      ['pagina=0', 'pagina'],
    ] as const) {
      const respuesta = await get('finanzas', `/api/historial/ordenes?${consulta}`)
      expect(respuesta.statusCode, consulta).toBe(400)
      expect(Object.keys((respuesta.json() as ErrorApi).error.campos ?? {}), consulta).toEqual([campo])
    }
  })

  it('entrega las órdenes por páginas, de la más nueva a la más antigua', async () => {
    const cliente = await obtenerPool().connect()
    try {
      for (let i = 0; i < ORDENES_POR_PAGINA; i++) await crearOrdenEnBase(cliente)
    } finally {
      cliente.release()
    }
    const primera = await buscar()
    const segunda = await buscar({ pagina: 2 })
    expect(primera).toMatchObject({ total: ORDENES_POR_PAGINA + 2, pagina: 1, paginas: 2 })
    expect(primera.ordenes).toHaveLength(ORDENES_POR_PAGINA)
    expect(segunda.ordenes.map((o) => o.id)).toEqual([otraOrden.id, orden.id])
    expect((await buscar({ pagina: 3 })).ordenes).toEqual([])
    // Una orden sin auditoría (creada directamente en la base) no rompe la pantalla.
    expect((await historialDe('admin', primera.ordenes[0]?.id ?? 0)).eventos).toEqual([])
  })
})
