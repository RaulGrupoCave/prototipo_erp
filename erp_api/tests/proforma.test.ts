import { readFileSync } from 'node:fs'
import path from 'node:path'
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest'
import { condicionPropuesta, sigueLaPropuesta } from '../src/modules/contabilidad/pago-propuesto.ts'
import { validaHasta } from '../src/modules/cotizaciones/condiciones.ts'
import { conMemoria, descargarImagen } from '../src/modules/documentos/imagenes.ts'
import type { LineaDocumento } from '../src/modules/documentos/formato-pdf.ts'
import { type DatosProforma, pdfProforma } from '../src/modules/documentos/proforma-pdf.ts'
import { sembrar } from '../src/seeds/index.ts'
import { borrarCotizaciones, cerrarPool } from './ayudas.ts'
import { leerPdf } from './ayudas-pdf.ts'
import { type Cookies, type Entorno, type ErrorApi, iniciarSesion, pedir, prepararApi, restablecerUsuarios } from './ayudas-api.ts'

const LOGO = readFileSync(path.join(import.meta.dirname, '../src/modules/documentos/recursos/logo-posi.png'))

const linea = (cambios: Partial<LineaDocumento> = {}): LineaDocumento => ({
  sku: 'AUD-001',
  nombre: 'Audífonos inalámbricos',
  detalle: ['Con estuche de carga'],
  cantidad: 2,
  precioUnitario: '39.90',
  importe: '79.80',
  imagen: null,
  ...cambios,
})

const PROFORMA: DatosProforma = {
  numero: 'COT-2026-000012',
  // 23:30 del 18 en Ecuador, ya 19 en UTC.
  fecha: new Date('2026-12-19T04:30:00Z'),
  cliente: {
    nombre: 'Comercial Los Andes S.A. (ejemplo)',
    identificacion: '1799900056001',
    contacto: 'Andrade Luna Carla',
    email: 'compras@losandes.cliente.test',
    telefono: '0220000101',
    direccion: 'Av. Inventada 100',
    ciudad: 'Quito',
  },
  vendedor: { nombre: 'Vendedor Uno', email: 'vendedor1@positronics.test', telefono: '0990000001' },
  condiciones: { vigenciaDias: 15, formaPago: 'CREDITO', creditoMeses: 3, medioPago: 'TRANSFERENCIA', plazoEntrega: '5 días laborables' },
  observacion: 'Entregar en horario de oficina',
  descuentoPorcentaje: '10.00',
  ivaPorcentaje: '15.00',
  totales: { totalProductos: '79.80', descuentoTotal: '7.98', baseImponible: '62.45', ivaTotal: '9.37', totalPagar: '71.82' },
  lineas: [linea()],
}

describe('PDF de la proforma', () => {
  it('trae los datos del formato: cliente, vendedor, productos, desglose, total y condiciones', async () => {
    const { texto, paginas } = await leerPdf(await pdfProforma(PROFORMA))
    expect(paginas).toBe(1)
    for (const esperado of [
      'PROFORMA', 'COT-2026-000012', 'Comercial Los Andes S.A. (ejemplo)', '1799900056001', 'Andrade Luna Carla',
      '18/12/2026', '02/01/2027', 'Vendedor Uno', '0990000001', 'AUD-001', 'Con estuche de carga', '$39,90', '$79,80',
      'Descuento (10 %)', '- $7,98', 'Base imponible', '$62,45', 'IVA 15 %', '$9,37', 'TOTAL CON IVA', '$71,82',
      'Crédito', 'Transferencia', '5 días laborables', 'Entregar en horario de oficina', 'no válida como factura',
    ]) {
      expect(texto, esperado).toContain(esperado)
    }
    expect(texto).not.toContain('Por confirmar')
  })

  it('lo que falta dice "Por confirmar" y sin descuento no se menciona', async () => {
    const { texto } = await leerPdf(
      await pdfProforma({
        ...PROFORMA,
        observacion: null,
        condiciones: { vigenciaDias: null, formaPago: null, creditoMeses: null, medioPago: null, plazoEntrega: null },
        totales: { ...PROFORMA.totales, descuentoTotal: '0.00' },
      }),
    )
    // Vigencia, válida hasta, forma de pago, medio de pago y plazo.
    expect(texto.match(/Por confirmar/g)).toHaveLength(5)
    expect(texto).not.toContain('Descuento')
    expect(texto).toContain('IVA incluido (15 %)')
  })

  it('con muchos productos sigue en otra página, repite los títulos y no pierde ninguno', async () => {
    const lineas = Array.from({ length: 40 }, (_, i) => linea({ sku: `SKU-${String(i + 1).padStart(3, '0')}` }))
    const { texto, paginas } = await leerPdf(await pdfProforma({ ...PROFORMA, lineas }))
    expect(paginas).toBeGreaterThan(1)
    expect(texto.match(/Código \/ SKU/g)).toHaveLength(paginas)
    for (const { sku } of lineas) expect(texto).toContain(sku)
    expect(texto.match(/TOTAL CON IVA/g)).toHaveLength(1)
  })

  it('admite imágenes y una imagen dañada no impide generarla', async () => {
    const con = await pdfProforma({ ...PROFORMA, lineas: [linea({ imagen: LOGO })] })
    const sin = await pdfProforma({ ...PROFORMA, lineas: [linea({ imagen: Buffer.from('no es una imagen') })] })
    expect(con.toString('latin1').match(/\/Subtype \/Image/g)?.length).toBeGreaterThan(
      sin.toString('latin1').match(/\/Subtype \/Image/g)?.length ?? 0,
    )
    expect((await leerPdf(sin)).texto).toContain('AUD-001')
  })
})

describe('Imágenes del catálogo', () => {
  afterEach(() => vi.unstubAllGlobals())
  const responder = (cuerpo: Buffer, estado = 200) => vi.stubGlobal('fetch', async () => new Response(new Uint8Array(cuerpo), { status: estado }))

  it('acepta PNG o JPEG y descarta lo demás sin fallar', async () => {
    responder(LOGO)
    expect(await descargarImagen('https://catalogo.invalid/a.png')).toEqual(LOGO)
    responder(Buffer.from('<html>'))
    expect(await descargarImagen('https://catalogo.invalid/a.png')).toBeNull()
    responder(LOGO, 404)
    expect(await descargarImagen('https://catalogo.invalid/a.png')).toBeNull()
    responder(Buffer.concat([LOGO, Buffer.alloc(4 * 1024 * 1024)]))
    expect(await descargarImagen('https://catalogo.invalid/enorme.png')).toBeNull()
    vi.stubGlobal('fetch', async () => { throw new TypeError('fetch failed') })
    expect(await descargarImagen('https://catalogo.invalid/a.png')).toBeNull()
    expect(await descargarImagen('file:///etc/passwd')).toBeNull()
  })
})

describe('Memoria de imágenes', () => {
  it('no repite la descarga de la misma dirección', async () => {
    const cargar = vi.fn(async () => LOGO)
    const conRecuerdo = conMemoria(cargar, { maximo: 2 })
    await Promise.all([conRecuerdo('a'), conRecuerdo('a')])
    expect(cargar).toHaveBeenCalledTimes(1)
    await conRecuerdo('b')
    await conRecuerdo('c') // Se llena: sale la más antigua.
    await conRecuerdo('a')
    expect(cargar).toHaveBeenCalledTimes(4)
  })
})

describe('Forma de pago propuesta por el vendedor', () => {
  const de = (forma_pago: 'CONTADO' | 'CREDITO' | null, credito_meses: number | null = null) => ({ forma_pago, credito_meses, medio_pago: null })

  it('contado y crédito a un mes son un solo pago; de 2 meses en adelante, por partes, sin máximo ni montos fijados', () => {
    expect(condicionPropuesta(de(null))).toBeNull()
    expect(condicionPropuesta(de('CONTADO'))).toMatchObject({ condicionPago: 'COMPLETO' })
    expect(condicionPropuesta(de('CREDITO', 1))).toMatchObject({ condicionPago: 'COMPLETO' })
    for (const meses of [2, 12, 36]) {
      const propuesta = condicionPropuesta(de('CREDITO', meses))
      expect(propuesta).toMatchObject({ condicionPago: 'POR_PARTES', creditoMeses: meses })
      expect(propuesta).not.toHaveProperty('partes')
    }
  })

  it('distingue si Contabilidad la aprobó o la cambió', () => {
    const propuesta = condicionPropuesta(de('CREDITO', 2))
    expect(sigueLaPropuesta(propuesta, 'POR_PARTES')).toBe(true)
    expect(sigueLaPropuesta(propuesta, 'COMPLETO')).toBe(false)
    expect(sigueLaPropuesta(null, 'COMPLETO')).toBeNull()
  })

  it('la vigencia se cuenta en días desde la emisión', () => {
    expect(validaHasta(new Date('2026-12-21T15:00:00Z'), 10)?.toISOString()).toBe('2026-12-31T15:00:00.000Z')
    expect(validaHasta(new Date(), null)).toBeNull()
  })
})

// ── Con la API y la base ─────────────────────────────────────────────────────
interface Cotizacion {
  id: number
  numero: string
  cliente: { contacto: string | null }
  condiciones: Record<string, unknown>
}
interface Registro {
  pagoPropuesto: { formaPago: string; creditoMeses: number; condicionPago: string; partes: string[] } | null
  cliente: { contacto: string | null; sri: { representanteLegal: string | null } | null }
}
interface Orden {
  pagoPropuesto: { formaPago: string } | null
  registro: { condicionPago: string; pagoSegunVendedor: boolean | null } | null
}

describe('Proforma y forma de pago en la API', () => {
  let entorno: Entorno
  const sesiones: Record<string, Cookies> = {}
  let previa = 0
  let productoId = 0
  let tipoClienteId = 0
  let bodegaId = 0
  const RUC = '1799900064001'
  const CONDICIONES = { vigenciaDias: 15, formaPago: 'CREDITO', creditoMeses: 3, medioPago: 'TRANSFERENCIA', plazoEntrega: '5 días' }

  beforeAll(async () => {
    entorno = await prepararApi()
    await restablecerUsuarios(entorno.db)
    for (const u of ['admin', 'vendedor1', 'vendedor2', 'contabilidad', 'bodega']) sesiones[u] = await iniciarSesion(entorno.app, u)
    const { db } = entorno
    previa = (await db.selectFrom('erp.cotizaciones').select((eb) => eb.fn.max('id').as('id')).executeTakeFirst())?.id ?? 0
    productoId = (await db.selectFrom('catalogo.productos').select('id').where('sku', '=', 'AUD-001').executeTakeFirstOrThrow()).id
    tipoClienteId = (await db.selectFrom('erp.tipos_cliente').select('id').limit(1).executeTakeFirstOrThrow()).id
    bodegaId = (await db.selectFrom('erp.bodegas').select('id').limit(1).executeTakeFirstOrThrow()).id
  })
  afterAll(async () => {
    const creadas = await entorno.db.selectFrom('erp.cotizaciones').select('id').where('id', '>', previa).execute()
    await borrarCotizaciones(creadas.map((c) => c.id))
    await entorno.db.deleteFrom('erp.clientes').where('identificacion', '=', RUC).execute()
    await sembrar(entorno.db, { archivoCredenciales: null })
    await restablecerUsuarios(entorno.db)
    await entorno.cerrar()
    await cerrarPool()
  })

  const llamar = (u: string, metodo: 'GET' | 'POST' | 'PUT', url: string, cuerpo?: Record<string, unknown>) =>
    pedir(entorno.app, sesiones[u] ?? null, metodo, url, cuerpo)
  const datosCliente = { razonSocial: 'Tecnología del Valle', contacto: 'Valle Torres Diego', direccion: 'Av. 245', ciudad: 'Sangolquí', email: 'compras@tecvalle.cliente.test', telefono: '0220000500' }
  const cuerpo = (condiciones?: Record<string, unknown>) => ({
    cliente: { identificacion: RUC, ...datosCliente },
    items: [{ productoId, cantidad: 2 }],
    ...(condiciones ? { condiciones } : {}),
  })
  async function crear(condiciones?: Record<string, unknown>): Promise<Cotizacion> {
    const respuesta = await llamar('vendedor1', 'POST', '/api/cotizaciones', cuerpo(condiciones))
    expect(respuesta.statusCode, respuesta.body).toBe(201)
    return (respuesta.json() as { cotizacion: Cotizacion }).cotizacion
  }
  async function aprobar(id: number): Promise<number> {
    const respuesta = await llamar('vendedor1', 'POST', `/api/cotizaciones/${id}/aprobar`)
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    return (respuesta.json() as { orden: { id: number } }).orden.id
  }
  const registroDe = async (id: number) =>
    ((await llamar('contabilidad', 'GET', `/api/ordenes/${id}/registro-cliente`)).json() as { registro: Registro }).registro
  const ordenDe = async (id: number) => ((await llamar('vendedor1', 'GET', `/api/ordenes/${id}`)).json() as { orden: Orden }).orden
  const registrar = async (id: number, pago: Record<string, unknown>) => {
    const vendedorId = (await entorno.db.selectFrom('erp.usuarios').select('id').where('username', '=', 'vendedor1').executeTakeFirstOrThrow()).id
    const respuesta = await llamar('contabilidad', 'POST', `/api/ordenes/${id}/registro-cliente`, {
      cliente: datosCliente, tipoClienteId, vendedorId, bodegaId, ...pago,
    })
    expect(respuesta.statusCode, respuesta.body).toBe(200)
  }

  it('el SRI trae al representante legal de una empresa', async () => {
    const respuesta = await llamar('vendedor1', 'POST', '/api/sri/consultar', { identificacion: RUC })
    expect(respuesta.json()).toMatchObject({ contribuyente: { representanteLegal: 'Valle Torres Diego Andrés (ejemplo)' } })
  })

  it('guarda las condiciones y el contacto, y la proforma se descarga con ellos', async () => {
    const cotizacion = await crear(CONDICIONES)
    expect(cotizacion.condiciones).toEqual(CONDICIONES)
    expect(cotizacion.cliente.contacto).toBe('Valle Torres Diego')

    const pdf = await llamar('vendedor1', 'GET', `/api/cotizaciones/${cotizacion.id}/proforma`)
    expect(pdf.statusCode).toBe(200)
    expect(pdf.headers['content-type']).toContain('application/pdf')
    expect(pdf.headers['content-disposition']).toContain(`Proforma-${cotizacion.numero}.pdf`)
    const { texto } = await leerPdf(pdf.rawPayload)
    for (const esperado of [cotizacion.numero, 'Valle Torres Diego', 'Con estuche de carga', '$79,80', '5 días', '0990000001']) {
      expect(texto, esperado).toContain(esperado)
    }
  })

  it('la proforma respeta quién ve la cotización; anulada, no hay proforma', async () => {
    const { id } = await crear()
    const url = `/api/cotizaciones/${id}/proforma`
    expect((await llamar('vendedor2', 'GET', url)).statusCode).toBe(404)
    expect((await llamar('bodega', 'GET', url)).statusCode).toBe(403)
    expect((await pedir(entorno.app, null, 'GET', url)).statusCode).toBe(401)
    expect((await llamar('contabilidad', 'GET', url)).statusCode).toBe(200)
    await llamar('vendedor1', 'POST', `/api/cotizaciones/${id}/anular`)
    expect((await llamar('vendedor1', 'GET', url)).statusCode).toBe(409)
  })

  it('envía la proforma por correo al cliente, con el PDF adjunto, y queda en el historial', async () => {
    const { id, numero } = await crear(CONDICIONES)
    const url = `/api/cotizaciones/${id}/enviar-correo`
    entorno.correo.enviados = []
    const respuesta = await llamar('vendedor1', 'POST', url)
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    expect(respuesta.json()).toEqual({ destinatario: datosCliente.email })

    expect(entorno.correo.enviados).toHaveLength(1)
    const [mensaje] = entorno.correo.enviados
    expect(mensaje).toMatchObject({ destinatario: datosCliente.email, asunto: `Proforma ${numero} - Posi` })
    expect(mensaje?.texto).toContain('$79,80')
    expect(mensaje?.html).not.toContain('{{')
    expect(mensaje?.adjuntos.map((a) => a.nombre)).toEqual([`Proforma-${numero}.pdf`])
    expect((await leerPdf(mensaje?.adjuntos[0]?.contenido as Buffer)).texto).toContain(numero)

    // Ya aprobada se puede volver a enviar, y el historial de la orden lo cuenta.
    const ordenId = await aprobar(id)
    expect((await llamar('vendedor1', 'POST', url)).statusCode).toBe(200)
    expect((await llamar('contabilidad', 'GET', `/api/historial/ordenes/${ordenId}`)).body).toContain('Proforma enviada por correo')
  })

  it('solo la envían su vendedor o un administrador; anulada no se envía', async () => {
    const { id } = await crear()
    const url = `/api/cotizaciones/${id}/enviar-correo`
    const puedeEnviar = async (u: string) =>
      ((await llamar(u, 'GET', `/api/cotizaciones/${id}`)).json() as { cotizacion: { puedeEnviar: boolean } }).cotizacion.puedeEnviar
    entorno.correo.enviados = []
    expect((await pedir(entorno.app, null, 'POST', url)).statusCode).toBe(401)
    expect((await llamar('vendedor2', 'POST', url)).statusCode).toBe(404)
    expect((await llamar('contabilidad', 'POST', url)).statusCode).toBe(403)
    expect((await llamar('bodega', 'POST', url)).statusCode).toBe(403)
    expect(entorno.correo.enviados).toHaveLength(0)
    expect([await puedeEnviar('vendedor1'), await puedeEnviar('contabilidad')]).toEqual([true, false])
    expect((await llamar('admin', 'POST', url)).statusCode).toBe(200)

    await llamar('vendedor1', 'POST', `/api/cotizaciones/${id}/anular`)
    expect((await llamar('vendedor1', 'POST', url)).statusCode).toBe(409)
    expect(await puedeEnviar('vendedor1')).toBe(false)
    expect(entorno.correo.enviados).toHaveLength(1)
  })

  it('si el servidor de correo falla, lo dice y no lo registra como enviado', async () => {
    const { id } = await crear()
    entorno.correo.fallarSi = () => 'connect ECONNREFUSED 10.0.0.1:25'
    const respuesta = await llamar('vendedor1', 'POST', `/api/cotizaciones/${id}/enviar-correo`)
    entorno.correo.fallarSi = null
    expect(respuesta.statusCode).toBe(502)
    expect(respuesta.json()).toMatchObject({ error: { codigo: 'CORREO_NO_ENVIADO' } })
    expect(respuesta.body).not.toContain('ECONNREFUSED')
    const filas = await entorno.db.selectFrom('erp.auditoria').select('id')
      .where('entidad', '=', 'cotizaciones').where('entidad_id', '=', id).where('accion', '=', 'ENVIAR_CORREO').execute()
    expect(filas).toHaveLength(0)
  })

  it('valida las condiciones y marca el campo', async () => {
    const campoCon = async (condiciones: Record<string, unknown>) =>
      Object.keys(((await llamar('vendedor1', 'POST', '/api/cotizaciones', cuerpo(condiciones))).json() as ErrorApi).error.campos ?? {})
    expect(await campoCon({ formaPago: 'CREDITO' })).toEqual(['condiciones.creditoMeses'])
    expect(await campoCon({ formaPago: 'CREDITO', creditoMeses: 0 })).toEqual(['condiciones.creditoMeses'])
    // Sin máximo de meses: 13 o 36 se guardan.
    expect((await crear({ formaPago: 'CREDITO', creditoMeses: 36 })).condiciones).toMatchObject({ creditoMeses: 36 })
    expect(await campoCon({ vigenciaDias: 0 })).toEqual(['condiciones.vigenciaDias'])
    // Los meses no cuentan si es de contado.
    expect((await crear({ formaPago: 'CONTADO', creditoMeses: 3 })).condiciones).toMatchObject({ formaPago: 'CONTADO', creditoMeses: null })
  })

  it('sin correo o sin teléfono del cliente no se guarda la cotización, ni al crear ni al editar', async () => {
    const { id } = await crear()
    const camposSin = async (cambios: Record<string, unknown>, metodo: 'POST' | 'PUT') => {
      const respuesta = await llamar('vendedor1', metodo, metodo === 'POST' ? '/api/cotizaciones' : `/api/cotizaciones/${id}`, {
        ...cuerpo(),
        cliente: { identificacion: RUC, ...datosCliente, ...cambios },
      })
      expect(respuesta.statusCode).toBe(400)
      return (respuesta.json() as ErrorApi).error.campos
    }
    for (const metodo of ['POST', 'PUT'] as const) {
      expect(await camposSin({ telefono: '  ' }, metodo)).toEqual({ 'cliente.telefono': 'Ingresa el teléfono del cliente' })
      expect(await camposSin({ telefono: null }, metodo)).toEqual({ 'cliente.telefono': 'Ingresa el teléfono del cliente' })
      expect(await camposSin({ telefono: 'no tiene' }, metodo)).toEqual({
        'cliente.telefono': 'Teléfono no válido: escribe al menos 7 dígitos',
      })
      expect(await camposSin({ email: '' }, metodo)).toHaveProperty(['cliente.email'])
      expect(Object.keys((await camposSin({ email: '', telefono: '' }, metodo)) ?? {}).sort()).toEqual(['cliente.email', 'cliente.telefono'])
    }
  })

  it('Contabilidad recibe la propuesta y define a mano las cuotas, aunque no sean iguales ni una por mes', async () => {
    const ordenId = await aprobar((await crear(CONDICIONES)).id)
    const { pagoPropuesto, cliente } = await registroDe(ordenId)
    expect(pagoPropuesto).toMatchObject({ formaPago: 'CREDITO', creditoMeses: 3, condicionPago: 'POR_PARTES' })
    expect(cliente).toMatchObject({ contacto: 'Valle Torres Diego', sri: { representanteLegal: 'Valle Torres Diego Andrés (ejemplo)' } })
    expect(await ordenDe(ordenId)).toMatchObject({ pagoPropuesto: { formaPago: 'CREDITO' }, registro: null })

    await registrar(ordenId, { condicionPago: pagoPropuesto?.condicionPago, partes: ['50.00', '29.80'] })
    expect((await ordenDe(ordenId)).registro).toMatchObject({ condicionPago: 'POR_PARTES', pagoSegunVendedor: true })
  })

  it('Contabilidad tiene la última palabra: puede cambiarla, y queda dicho', async () => {
    const ordenId = await aprobar((await crear(CONDICIONES)).id)
    await registrar(ordenId, { condicionPago: 'COMPLETO' })
    expect((await ordenDe(ordenId)).registro).toMatchObject({ condicionPago: 'COMPLETO', pagoSegunVendedor: false })
    const historial = await llamar('contabilidad', 'GET', `/api/historial/ordenes/${ordenId}`)
    expect(historial.statusCode).toBe(200)
    expect(historial.body).toContain('Cambiada por Contabilidad')
  })

  it('sin propuesta del vendedor, Contabilidad la define como antes', async () => {
    const ordenId = await aprobar((await crear()).id)
    expect((await registroDe(ordenId)).pagoPropuesto).toBeNull()
    await registrar(ordenId, { condicionPago: 'COMPLETO' })
    expect((await ordenDe(ordenId)).registro).toMatchObject({ pagoSegunVendedor: null })
  })

  it('el teléfono del vendedor se edita en Usuarios', async () => {
    const usuario = { nombre: 'X', email: 'x@positronics.test', telefono: '0991112223', password: 'clave-de-prueba', roles: ['VENDEDOR'] }
    const creado = await llamar('admin', 'POST', '/api/usuarios', { ...usuario, username: 'con.telefono' })
    expect(creado.statusCode, creado.body).toBe(201)
    const { id, telefono } = (creado.json() as { usuario: { id: number; telefono: string } }).usuario
    expect(telefono).toBe('0991112223')
    const editado = await llamar('admin', 'PUT', `/api/usuarios/${id}`, { nombre: 'X', email: usuario.email, telefono: '', roles: ['VENDEDOR'], activo: true })
    expect(editado.json()).toMatchObject({ usuario: { telefono: null } })
    await entorno.db.deleteFrom('erp.auditoria').where('entidad', '=', 'usuarios').where('entidad_id', '=', id).execute().catch(() => undefined)
    await entorno.db.deleteFrom('erp.usuario_roles').where('usuario_id', '=', id).execute()
    await entorno.db.deleteFrom('erp.usuarios').where('id', '=', id).execute()
  })
})
