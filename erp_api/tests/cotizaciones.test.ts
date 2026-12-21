import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { ErrorApp } from '../src/comun/errores.ts'
import { crearCatalogoLocal } from '../src/modules/catalogo/catalogo.local.ts'
import { armarCotizacion } from '../src/modules/cotizaciones/armado.ts'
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
interface Importes {
  totalLinea: string
  descuentoLinea: string
  baseLinea: string
  ivaLinea: string
}
interface Contenido {
  productoId: number
  sku: string
  nombre: string
  cantidad: number
  precioUnitario: string
  stock?: number
}
interface Box extends Importes {
  tipo: 'PREESTABLECIDA' | 'PERSONALIZADA'
  posiBoxOrigenId: number | null
  nombre: string
  cantidad: number
  precioUnitario: string
  precioReferencia: string
  items: Contenido[]
}
interface Totales {
  totalProductos: string
  descuentoTotal: string
  baseImponible: string
  ivaTotal: string
  totalPagar: string
}
interface Calculo {
  descuentoPorcentaje: string
  ivaPorcentaje: string
  items: (Contenido & Importes)[]
  boxes: Box[]
  totales: Totales
  faltantes: { productoId: number; sku: string; nombre: string; pedido: number; disponible: number }[]
}
interface Documento {
  id: number
  numero: string
  estado: string
  totalPagar: string
  descuentoPorcentaje: string
  ivaPorcentaje: string
  observacion: string | null
  aprobadaEn?: string | null
  orden?: { id: number; numero: string } | null
  cotizacion?: { id: number; numero: string }
  cliente: { id: number; identificacion: string; nombre: string; email: string; estado: string }
  vendedor: { id: number; nombre: string }
  items: (Contenido & Importes)[]
  boxes: Box[]
  totales: Totales
  puedeEditar?: boolean
  puedeAprobar?: boolean
}

// ── Preparación ──────────────────────────────────────────────────────────────
let entorno: Entorno
const sesiones: Record<string, Cookies> = {}
const usuarios: Record<string, number> = {}
/** Id de cada producto y de cada Posi Box del catálogo de ejemplo, por SKU / código. */
const producto: Record<string, number> = {}
const posiBox: Record<string, number> = {}
let ultimaCotizacionPrevia = 0

/** Contribuyentes que el SRI de ejemplo conoce y que todavía no son clientes. */
const RUC_NUEVO = '1799900064001'
const RUC_NUEVO_CON_CORREO = '1710000058001'

/** Cliente del seed, REGISTRADO y con 10 % de descuento previo. Se envía tal como está. */
const LOS_ANDES = {
  identificacion: '1799900056001',
  razonSocial: 'Comercial Los Andes S.A. (ejemplo)',
  direccion: 'Av. Inventada 100 y Calle Uno',
  ciudad: 'Quito',
  email: 'compras@losandes.cliente.test',
  telefono: '0220000101',
}

beforeAll(async () => {
  entorno = await prepararApi()
  await restablecerUsuarios(entorno.db)

  for (const username of ['admin', 'vendedor1', 'vendedor2', 'contabilidad', 'finanzas', 'bodega', 'multirol']) {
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
  const ultima = await entorno.db
    .selectFrom('erp.cotizaciones')
    .select((eb) => eb.fn.max('id').as('id'))
    .executeTakeFirst()
  ultimaCotizacionPrevia = ultima?.id ?? 0
})

afterAll(async () => {
  // Se borra todo lo que crearon estas pruebas y se restauran catálogo y clientes del seed.
  const creadas = await entorno.db.selectFrom('erp.cotizaciones').select('id').where('id', '>', ultimaCotizacionPrevia).execute()
  await borrarCotizaciones(creadas.map((c) => c.id))
  await entorno.db.deleteFrom('erp.clientes').where('identificacion', 'in', [RUC_NUEVO, RUC_NUEVO_CON_CORREO]).execute()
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
const p = (sku: string) => id(producto, sku)
const pb = (codigo: string) => id(posiBox, codigo)
const item = (sku: string, cantidad: number) => ({ productoId: p(sku), cantidad })

/** Contenido exacto de la Posi Box preestablecida PB-001 (Carga Total, 49.90). */
const contenidoPB001 = () => [item('CAR-001', 1), item('CAB-001', 2), item('BAT-001', 1)]

const post = (username: string | null, url: string, cuerpo: Record<string, unknown> = {}) =>
  pedir(entorno.app, username === null ? null : sesion(username), 'POST', url, cuerpo)
const put = (username: string, url: string, cuerpo: Record<string, unknown>) =>
  pedir(entorno.app, sesion(username), 'PUT', url, cuerpo)
const get = (username: string | null, url: string) =>
  pedir(entorno.app, username === null ? null : sesion(username), 'GET', url)

async function calcular(cuerpo: Record<string, unknown>, username = 'vendedor1'): Promise<Calculo> {
  const respuesta = await post(username, '/api/cotizaciones/calcular', cuerpo)
  expect(respuesta.statusCode, respuesta.body).toBe(200)
  return (respuesta.json() as { calculo: Calculo }).calculo
}

async function crear(cuerpo: Record<string, unknown>, username = 'vendedor1'): Promise<Documento> {
  const respuesta = await post(username, '/api/cotizaciones', { cliente: LOS_ANDES, ...cuerpo })
  expect(respuesta.statusCode, respuesta.body).toBe(201)
  return (respuesta.json() as { cotizacion: Documento }).cotizacion
}

const error = (respuesta: { json: () => unknown }) => (respuesta.json() as ErrorApi).error

async function conProducto<T>(sku: string, cambio: { stock?: number; precio_venta?: string; costo_proveedor?: string; activo?: boolean }, prueba: () => Promise<T>): Promise<T> {
  const antes = await entorno.db
    .selectFrom('catalogo.productos')
    .select(['stock', 'precio_venta', 'costo_proveedor', 'activo'])
    .where('sku', '=', sku)
    .executeTakeFirstOrThrow()
  await entorno.db.updateTable('catalogo.productos').set(cambio).where('sku', '=', sku).execute()
  try {
    return await prueba()
  } finally {
    await entorno.db.updateTable('catalogo.productos').set(antes).where('sku', '=', sku).execute()
  }
}

const auditoria = (entidad: string, entidadId: number) =>
  entorno.db
    .selectFrom('erp.auditoria')
    .select(['accion', 'usuario_id', 'datos_despues'])
    .where('entidad', '=', entidad)
    .where('entidad_id', '=', entidadId)
    .orderBy('id')
    .execute()

// ── Catálogo ─────────────────────────────────────────────────────────────────
describe('Buscador de productos: solo con stock y sin costos (4.5, D9)', () => {
  interface ProductoApi {
    id: number
    sku: string
    nombre: string
    precioVenta: string
    stock: number
  }
  const buscar = async (texto: string) => {
    const respuesta = await get('vendedor1', `/api/catalogo/productos?buscar=${encodeURIComponent(texto)}`)
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    return { productos: (respuesta.json() as { productos: ProductoApi[] }).productos, texto: respuesta.body }
  }

  it('los productos sin stock no aparecen, ni buscándolos por su SKU', async () => {
    for (const sinStock of ['PAR-002', 'BAT-002', 'FUN-001']) {
      expect((await buscar(sinStock)).productos, sinStock).toEqual([])
    }
    const { productos } = await buscar('')
    expect(productos.length).toBeGreaterThan(0)
    expect(productos.every((x) => x.stock > 0)).toBe(true)
  })

  it('busca por nombre o por SKU, sin distinguir mayúsculas', async () => {
    expect((await buscar('cargador')).productos.map((x) => x.sku).sort()).toEqual(['CAR-001', 'CAR-002', 'CAR-003'])
    expect((await buscar('aud-00')).productos.map((x) => x.sku).sort()).toEqual(['AUD-001', 'AUD-002', 'AUD-003'])
    expect((await buscar('100%')).productos).toEqual([])
  })

  it('trae el precio con IVA y el stock, pero nunca el costo del proveedor', async () => {
    const { productos, texto } = await buscar('CAR-003')
    expect(productos).toEqual([expect.objectContaining({ sku: 'CAR-003', precioVenta: '11.90', stock: 2 })])
    expect(texto.toLowerCase()).not.toContain('costo')
  })

  it('un producto desactivado tampoco aparece', async () => {
    await conProducto('MOU-001', { activo: false }, async () => {
      expect((await buscar('MOU-001')).productos).toEqual([])
    })
  })

  it('lista las Posi Box preestablecidas con su contenido y si hay stock para cotizarlas', async () => {
    const pedirBoxes = async () =>
      (
        (await get('vendedor1', '/api/catalogo/posi-box')).json() as {
          posiBox: { codigo: string; precioVenta: string; disponible: boolean; items: { sku: string; cantidad: number }[] }[]
        }
      ).posiBox

    const boxes = await pedirBoxes()
    expect(boxes.map((b) => b.codigo)).toEqual(['PB-001', 'PB-002', 'PB-003'])
    expect(boxes[0]).toMatchObject({ precioVenta: '49.90', disponible: true })
    expect(boxes[0]?.items.map((i) => [i.sku, i.cantidad]).sort()).toEqual([
      ['BAT-001', 1],
      ['CAB-001', 2],
      ['CAR-001', 1],
    ])

    await conProducto('BAT-001', { stock: 0 }, async () => {
      const sinStock = await pedirBoxes()
      expect(sinStock.find((b) => b.codigo === 'PB-001')?.disponible).toBe(false)
      expect(sinStock.find((b) => b.codigo === 'PB-002')?.disponible).toBe(true)
    })
  })

  it('el catálogo es para quien cotiza: 403 para los demás roles y 401 sin sesión', async () => {
    for (const url of ['/api/catalogo/productos', '/api/catalogo/posi-box']) {
      expect((await get(null, url)).statusCode).toBe(401)
      for (const username of ['contabilidad', 'finanzas', 'bodega', 'multirol']) {
        expect((await get(username, url)).statusCode, `${username} en ${url}`).toBe(403)
      }
      expect((await get('admin', url)).statusCode).toBe(200)
    }
  })
})

// ── Cliente y SRI ────────────────────────────────────────────────────────────
describe('Cliente: consulta al SRI y cliente existente (4.1–4.4, D8, D23)', () => {
  it('"Consultar SRI" autocompleta nombre, dirección y ciudad; el correo solo si existe', async () => {
    const sinCorreo = await post('vendedor1', '/api/sri/consultar', { identificacion: RUC_NUEVO })
    expect(sinCorreo.statusCode).toBe(200)
    expect(sinCorreo.json()).toEqual({
      contribuyente: {
        tipoIdentificacion: 'RUC',
        identificacion: RUC_NUEVO,
        razonSocial: 'Tecnología del Valle Cía. Ltda. (ejemplo)',
        direccion: 'Av. Ficticia 245 y Pasaje B',
        ciudad: 'Sangolquí',
        email: null,
        representanteLegal: 'Valle Torres Diego Andrés (ejemplo)',
      },
    })

    const conCorreo = await post('vendedor1', '/api/sri/consultar', { identificacion: RUC_NUEVO_CON_CORREO })
    expect((conCorreo.json() as { contribuyente: { email: string } }).contribuyente.email).toBe('asalazar@contribuyente.test')
  })

  it('valida el dígito verificador antes de consultar (400) y avisa si el SRI no tiene datos (404)', async () => {
    const invalida = await post('vendedor1', '/api/sri/consultar', { identificacion: '1799900057001' })
    expect(invalida.statusCode).toBe(400)
    expect(error(invalida).campos).toEqual({ identificacion: 'No es una cédula ni un RUC válido' })

    const corta = await post('vendedor1', '/api/sri/consultar', { identificacion: '12345' })
    expect(error(corta).campos?.identificacion).toMatch(/10 dígitos/)

    const desconocida = await post('vendedor1', '/api/sri/consultar', { identificacion: '1760001550001' })
    expect(desconocida.statusCode).toBe(404)
    expect(error(desconocida).codigo).toBe('SRI_SIN_DATOS')
  })

  it('consultar el SRI: Vendedor, Contabilidad y Admin; no Finanzas ni Bodega (PLAN §2)', async () => {
    const cuerpo = { identificacion: RUC_NUEVO }
    expect((await post(null, '/api/sri/consultar', cuerpo)).statusCode).toBe(401)
    for (const username of ['vendedor1', 'contabilidad', 'admin', 'multirol']) {
      expect((await post(username, '/api/sri/consultar', cuerpo)).statusCode, username).toBe(200)
    }
    for (const username of ['finanzas', 'bodega']) {
      expect((await post(username, '/api/sri/consultar', cuerpo)).statusCode, username).toBe(403)
    }
  })

  it('un cliente existente carga sus datos y el % de su última cotización aprobada (precarga, D23)', async () => {
    const respuesta = await post('vendedor1', '/api/clientes/buscar', { identificacion: LOS_ANDES.identificacion })
    expect(respuesta.statusCode).toBe(200)
    expect(respuesta.json()).toEqual({
      cliente: expect.objectContaining({
        tipoIdentificacion: 'RUC',
        razonSocial: LOS_ANDES.razonSocial,
        email: LOS_ANDES.email,
        estado: 'REGISTRADO',
        descuentoPorcentaje: '10.00',
      }),
    })

    const nuevo = await post('vendedor1', '/api/clientes/buscar', { identificacion: RUC_NUEVO_CON_CORREO })
    expect(nuevo.json()).toEqual({ cliente: null })

    expect((await post('bodega', '/api/clientes/buscar', { identificacion: LOS_ANDES.identificacion })).statusCode).toBe(403)
  })
})

// ── Cálculo ──────────────────────────────────────────────────────────────────
describe('Vista previa: importes calculados en el back-end (4.6, 4.10, PLAN §1.5)', () => {
  it('desglosa cada línea y suma los totales con IVA 15 % y descuento en %', async () => {
    const calculo = await calcular({ descuentoPorcentaje: '10', items: [item('AUD-001', 2), item('CAB-001', 3)] })

    expect(calculo.ivaPorcentaje).toBe('15.00')
    expect(calculo.descuentoPorcentaje).toBe('10.00')
    expect(calculo.items).toEqual([
      expect.objectContaining({ sku: 'AUD-001', cantidad: 2, precioUnitario: '39.90', totalLinea: '79.80', descuentoLinea: '7.98', baseLinea: '62.45', ivaLinea: '9.37' }),
      expect.objectContaining({ sku: 'CAB-001', cantidad: 3, precioUnitario: '6.90', totalLinea: '20.70', descuentoLinea: '2.07', baseLinea: '16.20', ivaLinea: '2.43' }),
    ])
    expect(calculo.totales).toEqual({
      totalProductos: '100.50',
      descuentoTotal: '10.05',
      baseImponible: '78.65',
      ivaTotal: '11.80',
      totalPagar: '90.45',
    })
    expect(calculo.faltantes).toEqual([])
  })

  it('el precio de un producto NO es editable: lo que mande el navegador se ignora', async () => {
    const calculo = await calcular({ items: [{ ...item('AUD-001', 1), precioUnitario: '1.00', costoUnitario: '0.01' }] })
    expect(calculo.items[0]).toMatchObject({ precioUnitario: '39.90', totalLinea: '39.90' })
    expect(JSON.stringify(calculo).toLowerCase()).not.toContain('costo')
  })

  it('valida descuento (0–100), cantidades y productos repetidos, indicando el campo', async () => {
    const casos: [Record<string, unknown>, string][] = [
      [{ descuentoPorcentaje: '100.01' }, 'descuentoPorcentaje'],
      [{ descuentoPorcentaje: '-5' }, 'descuentoPorcentaje'],
      [{ descuentoPorcentaje: '10.555' }, 'descuentoPorcentaje'],
      [{ items: [item('AUD-001', 0)] }, 'items.0.cantidad'],
      [{ items: [item('AUD-001', 1), { productoId: p('CAB-001'), cantidad: 1.5 }] }, 'items.1.cantidad'],
      [{ items: [item('AUD-001', 1), item('AUD-001', 2)] }, 'items'],
      [{ items: [{ productoId: 999_999_999, cantidad: 1 }] }, 'items.0.productoId'],
    ]
    for (const [cuerpo, campo] of casos) {
      const respuesta = await post('vendedor1', '/api/cotizaciones/calcular', cuerpo)
      expect(respuesta.statusCode, JSON.stringify(cuerpo)).toBe(400)
      expect(Object.keys(error(respuesta).campos ?? {}), JSON.stringify(cuerpo)).toEqual([campo])
    }
    expect((await calcular({ descuentoPorcentaje: 100, items: [item('AUD-001', 1)] })).totales.totalPagar).toBe('0.00')
  })
})

// ── Posi Box ─────────────────────────────────────────────────────────────────
describe('Posi Box (4.7–4.9, PLAN §1.6: D6, D7, D22, D25, D29)', () => {
  it('Preestablecida: contenido y precio fijos; varias boxes iguales multiplican el precio', async () => {
    const calculo = await calcular({
      // El precio y el nombre enviados no cuentan en una preestablecida.
      boxes: [{ posiBoxOrigenId: pb('PB-001'), cantidad: 3, precioUnitario: '1.00', nombre: 'Otro nombre', items: contenidoPB001() }],
    })
    expect(calculo.boxes).toEqual([
      expect.objectContaining({
        tipo: 'PREESTABLECIDA',
        posiBoxOrigenId: pb('PB-001'),
        nombre: 'Posi Box Carga Total',
        cantidad: 3,
        precioUnitario: '49.90',
        // Suma de referencia: 14.90 + 2 × 6.90 + 27.50
        precioReferencia: '56.20',
        totalLinea: '149.70',
      }),
    ])
    expect(calculo.totales.totalPagar).toBe('149.70')
  })

  it('si se cambia un producto pasa a Personalizada, conserva el origen y precarga el precio (D22, D29)', async () => {
    const cambiada = [item('CAR-001', 1), item('CAB-001', 2), item('CAR-002', 1)]

    const precargada = await calcular({ boxes: [{ posiBoxOrigenId: pb('PB-001'), cantidad: 1, items: cambiada }] })
    expect(precargada.boxes[0]).toMatchObject({
      tipo: 'PERSONALIZADA',
      posiBoxOrigenId: pb('PB-001'),
      nombre: 'Posi Box Carga Total',
      precioUnitario: '49.90',
      precioReferencia: '53.60',
    })

    // Ya personalizada, el vendedor ajusta el precio y el nombre.
    const ajustada = await calcular({
      boxes: [{ posiBoxOrigenId: pb('PB-001'), cantidad: 2, precioUnitario: '45', nombre: 'Carga a medida', items: cambiada }],
    })
    expect(ajustada.boxes[0]).toMatchObject({ tipo: 'PERSONALIZADA', nombre: 'Carga a medida', precioUnitario: '45.00', totalLinea: '90.00' })

    // Cambiar solo una cantidad del contenido también la convierte.
    const otraCantidad = await calcular({
      boxes: [{ posiBoxOrigenId: pb('PB-001'), cantidad: 1, items: [item('CAR-001', 1), item('CAB-001', 1), item('BAT-001', 1)] }],
    })
    expect(otraCantidad.boxes[0]?.tipo).toBe('PERSONALIZADA')

    // Si vuelve a dejar el contenido original, es otra vez la preestablecida con su precio fijo.
    const devuelta = await calcular({
      boxes: [{ posiBoxOrigenId: pb('PB-001'), cantidad: 1, precioUnitario: '45', items: [...contenidoPB001()].reverse() }],
    })
    expect(devuelta.boxes[0]).toMatchObject({ tipo: 'PREESTABLECIDA', precioUnitario: '49.90' })
  })

  it('Personalizada desde cero: nombre y precio por box completa, con la suma de referencia', async () => {
    const incompleta = await post('vendedor1', '/api/cotizaciones/calcular', {
      boxes: [{ cantidad: 1, items: [item('MOU-001', 1)] }],
    })
    expect(incompleta.statusCode).toBe(400)
    expect(error(incompleta).campos).toEqual({
      'boxes.0.nombre': 'Ponle un nombre a la Posi Box',
      'boxes.0.precioUnitario': 'Escribe el precio de la Posi Box completa',
    })

    const calculo = await calcular({
      descuentoPorcentaje: '10',
      boxes: [{ nombre: 'Kit de oficina', cantidad: 2, precioUnitario: '40.00', items: [item('MOU-001', 2), item('SOP-001', 1)] }],
    })
    expect(calculo.boxes[0]).toMatchObject({
      tipo: 'PERSONALIZADA',
      posiBoxOrigenId: null,
      nombre: 'Kit de oficina',
      precioUnitario: '40.00',
      // Referencia: 2 × 15.90 + 9.90
      precioReferencia: '41.70',
      // La box es UNA línea: 40.00 × 2 = 80.00 · 10 % = 8.00 · neto 72.00 · base 62.61 · IVA 9.39
      totalLinea: '80.00',
      descuentoLinea: '8.00',
      baseLinea: '62.61',
      ivaLinea: '9.39',
    })
    expect(calculo.boxes[0]?.items.map((i) => [i.sku, i.cantidad])).toEqual([
      ['MOU-001', 2],
      ['SOP-001', 1],
    ])
  })

  it('máximo 4 unidades por box; los repetidos cuentan por unidad (D6)', async () => {
    const cuatroIguales = await calcular({
      boxes: [{ nombre: 'Cuatro cables', cantidad: 1, precioUnitario: '20', items: [item('CAB-001', 4)] }],
    })
    expect(cuatroIguales.boxes[0]?.items).toEqual([expect.objectContaining({ sku: 'CAB-001', cantidad: 4 })])

    const casos: [ReturnType<typeof item>[], string[]][] = [
      [[item('CAB-001', 4), item('CAB-002', 1)], ['boxes.0.items']],
      [[item('CAB-001', 2), item('CAB-002', 2), item('CAB-003', 1)], ['boxes.0.items']],
      [[item('CAB-001', 5)], ['boxes.0.items', 'boxes.0.items.0.cantidad']],
      [[item('CAB-001', 1), item('CAB-001', 1)], ['boxes.0.items']],
      [[], ['boxes.0.items']],
    ]
    for (const [items, campos] of casos) {
      const respuesta = await post('vendedor1', '/api/cotizaciones/calcular', {
        boxes: [{ nombre: 'Demasiado', cantidad: 1, precioUnitario: '20', items }],
      })
      expect(respuesta.statusCode, JSON.stringify(items)).toBe(400)
      expect(Object.keys(error(respuesta).campos ?? {}).sort(), JSON.stringify(items)).toEqual(campos)
    }
    const pasada = await post('vendedor1', '/api/cotizaciones/calcular', {
      boxes: [{ nombre: 'Demasiado', cantidad: 1, precioUnitario: '20', items: [item('CAB-001', 4), item('CAB-002', 1)] }],
    })
    expect(error(pasada).campos).toEqual({ 'boxes.0.items': 'Una Posi Box admite máximo 4 unidades' })
  })

  it('productos individuales y varias Posi Box conviven en la misma cotización', async () => {
    const calculo = await calcular({
      items: [item('AUD-001', 1)],
      boxes: [
        { posiBoxOrigenId: pb('PB-001'), cantidad: 1, items: contenidoPB001() },
        { nombre: 'Kit', cantidad: 1, precioUnitario: '30', items: [item('MOU-001', 1)] },
      ],
    })
    expect(calculo.boxes.map((b) => b.tipo)).toEqual(['PREESTABLECIDA', 'PERSONALIZADA'])
    // 39.90 + 49.90 + 30.00
    expect(calculo.totales.totalProductos).toBe('119.80')
  })

  it('sin el permiso de precio solo vale el precio precargado de la preestablecida (PLAN §2)', async () => {
    const catalogo = crearCatalogoLocal(entorno.db)
    const opciones = { ivaPorcentaje: '15.00', puedePonerPrecioDeBox: false }
    const cambiada = [item('CAR-001', 1), item('CAB-001', 2), item('CAR-002', 1)]
    const box = { posiBoxOrigenId: pb('PB-001'), nombre: null, cantidad: 1, items: cambiada }

    const precargada = await armarCotizacion(
      catalogo,
      { descuentoPorcentaje: '0.00', items: [], boxes: [{ ...box, precioUnitario: null }] },
      opciones,
    )
    expect(precargada.boxes[0]).toMatchObject({ tipo: 'PERSONALIZADA', precioUnitario: '49.90' })

    const conPrecioPropio = armarCotizacion(
      catalogo,
      { descuentoPorcentaje: '0.00', items: [], boxes: [{ ...box, precioUnitario: '45.00' }] },
      opciones,
    )
    await expect(conPrecioPropio).rejects.toMatchObject({ estado: 403, codigo: 'SIN_PERMISO' })
    await expect(conPrecioPropio).rejects.toBeInstanceOf(ErrorApp)
  })
})

// ── Stock ────────────────────────────────────────────────────────────────────
describe('Stock (D9, PLAN §1.7)', () => {
  // CAR-003 tiene 2 unidades en los datos de ejemplo.
  it('la vista previa avisa qué producto no alcanza; guardar lo rechaza con 409', async () => {
    const cuerpo = { items: [item('CAR-003', 3)] }
    expect((await calcular(cuerpo)).faltantes).toEqual([
      { productoId: p('CAR-003'), sku: 'CAR-003', nombre: 'Cargador para auto de doble puerto', pedido: 3, disponible: 2 },
    ])

    const respuesta = await post('vendedor1', '/api/cotizaciones', { cliente: LOS_ANDES, ...cuerpo })
    expect(respuesta.statusCode).toBe(409)
    expect(error(respuesta).codigo).toBe('STOCK_INSUFICIENTE')
    expect(error(respuesta).mensaje).toContain('Cargador para auto de doble puerto (CAR-003): pedido 3, disponible 2')

    expect((await calcular({ items: [item('CAR-003', 2)] })).faltantes).toEqual([])
  })

  it('suma lo pedido en total: individual + dentro de boxes × N.º de boxes', async () => {
    const calculo = await calcular({
      items: [item('CAR-003', 1)],
      boxes: [{ nombre: 'Kit auto', cantidad: 2, precioUnitario: '20', items: [item('CAR-003', 1), item('SOP-002', 1)] }],
    })
    // 1 individual + 1 por box × 2 boxes = 3 > 2
    expect(calculo.faltantes).toEqual([expect.objectContaining({ sku: 'CAR-003', pedido: 3, disponible: 2 })])

    const justo = await calcular({
      boxes: [{ nombre: 'Kit auto', cantidad: 2, precioUnitario: '20', items: [item('CAR-003', 1)] }],
    })
    expect(justo.faltantes).toEqual([])
  })

  it('un producto sin stock no se puede cotizar aunque se envíe su id a mano', async () => {
    const respuesta = await post('vendedor1', '/api/cotizaciones', { cliente: LOS_ANDES, items: [item('PAR-002', 1)] })
    expect(respuesta.statusCode).toBe(409)
    expect(error(respuesta).mensaje).toContain('(PAR-002): pedido 1, disponible 0')
  })

  it('una Posi Box preestablecida también necesita stock de todo su contenido', async () => {
    await conProducto('BAT-001', { stock: 1 }, async () => {
      const calculo = await calcular({ boxes: [{ posiBoxOrigenId: pb('PB-001'), cantidad: 2, items: contenidoPB001() }] })
      expect(calculo.faltantes).toEqual([expect.objectContaining({ sku: 'BAT-001', pedido: 2, disponible: 1 })])
    })
  })
})

// ── Guardar el borrador ──────────────────────────────────────────────────────
describe('Crear y editar la cotización en borrador (4.2, 4.11, D8, D21)', () => {
  const clienteNuevo = {
    identificacion: RUC_NUEVO,
    razonSocial: 'Tecnología del Valle Cía. Ltda. (ejemplo)',
    direccion: 'Av. Ficticia 245 y Pasaje B',
    ciudad: 'Sangolquí',
    email: 'Compras@TecValle.cliente.test',
    telefono: '0220000500',
  }
  let cotizacion: Documento

  const clienteEnBase = () =>
    entorno.db
      .selectFrom('erp.clientes')
      .select(['id', 'tipo_identificacion', 'razon_social', 'email', 'telefono', 'estado', 'vendedor_id', 'datos_corregidos', 'sri_raw', 'descuento_porcentaje'])
      .where('identificacion', '=', RUC_NUEVO)
      .executeTakeFirst()

  it('el correo del cliente es obligatorio y la identificación debe ser válida', async () => {
    await post('vendedor1', '/api/sri/consultar', { identificacion: RUC_NUEVO })

    const sinCorreo = await post('vendedor1', '/api/cotizaciones', { cliente: { ...clienteNuevo, email: '' }, items: [item('CAB-001', 1)] })
    expect(sinCorreo.statusCode).toBe(400)
    expect(error(sinCorreo).campos).toEqual({ 'cliente.email': 'Ingresa el correo del cliente' })

    const invalido = await post('vendedor1', '/api/cotizaciones', {
      cliente: { ...clienteNuevo, identificacion: '1799900065001', email: 'no-es-correo', razonSocial: ' ' },
    })
    expect(error(invalido).campos).toEqual({
      'cliente.identificacion': 'No es una cédula ni un RUC válido',
      'cliente.razonSocial': 'Ingresa el nombre o la razón social',
      'cliente.email': 'Correo no válido',
    })

    expect(error(await post('vendedor1', '/api/cotizaciones', {})).campos).toEqual({ cliente: 'Ingresa los datos del cliente' })
    expect(await clienteEnBase()).toBeUndefined()
  })

  it('crea el borrador con el vendedor de la sesión y da de alta al cliente en PRE_REGISTRO', async () => {
    cotizacion = await crear({ cliente: clienteNuevo, descuentoPorcentaje: '5', observacion: '  Entregar por la tarde  ', items: [item('CAB-001', 2)] })

    expect(cotizacion.numero).toMatch(/^COT-\d{4}-\d{6}$/)
    expect(cotizacion).toMatchObject({
      estado: 'COT_BORRADOR',
      descuentoPorcentaje: '5.00',
      ivaPorcentaje: '15.00',
      observacion: 'Entregar por la tarde',
      orden: null,
      vendedor: { id: usuarios.vendedor1 },
      cliente: { identificacion: RUC_NUEVO, nombre: clienteNuevo.razonSocial, email: 'compras@tecvalle.cliente.test', estado: 'PRE_REGISTRO' },
      // 6.90 × 2 = 13.80 · 5 % = 0.69 · neto 13.11 · base 11.40 · IVA 1.71
      totales: { totalProductos: '13.80', descuentoTotal: '0.69', baseImponible: '11.40', ivaTotal: '1.71', totalPagar: '13.11' },
      puedeEditar: true,
      puedeAprobar: true,
    })
    expect(cotizacion.items).toEqual([expect.objectContaining({ sku: 'CAB-001', cantidad: 2, totalLinea: '13.80' })])

    // No corrigió nada de lo que trajo el SRI (el correo y el teléfono no vienen del SRI).
    expect(await clienteEnBase()).toMatchObject({
      tipo_identificacion: 'RUC',
      estado: 'PRE_REGISTRO',
      vendedor_id: usuarios.vendedor1,
      telefono: '0220000500',
      datos_corregidos: false,
      descuento_porcentaje: '0.00',
    })
    expect((await clienteEnBase())?.sri_raw).toMatchObject({ datos: { razonSocial: clienteNuevo.razonSocial } })
  })

  it('guarda el snapshot de precio, costo y proveedor de cada producto (D3, D17)', async () => {
    const filas = await entorno.db
      .selectFrom('erp.cotizacion_items')
      .select(['sku', 'precio_unitario', 'costo_unitario', 'proveedor_ruc', 'proveedor_email'])
      .where('cotizacion_id', '=', cotizacion.id)
      .execute()
    expect(filas).toEqual([
      { sku: 'CAB-001', precio_unitario: '6.90', costo_unitario: '3.10', proveedor_ruc: '0999900038001', proveedor_email: 'pedidos@pacifico.proveedor.test' },
    ])
  })

  it('edita productos, Posi Box, descuento y datos del cliente; marca si corrigió lo del SRI', async () => {
    const respuesta = await put('vendedor1', `/api/cotizaciones/${cotizacion.id}`, {
      cliente: { ...clienteNuevo, razonSocial: 'Tecnología del Valle S.A.', telefono: '0220000999' },
      descuentoPorcentaje: '0',
      items: [item('AUD-002', 1)],
      boxes: [
        { posiBoxOrigenId: pb('PB-001'), cantidad: 1, items: [item('CAR-001', 1), item('CAB-001', 2), item('CAR-002', 1)] },
        { posiBoxOrigenId: pb('PB-002'), cantidad: 2, items: [item('AUD-001', 1), item('PAR-001', 1), item('CAB-001', 1)] },
      ],
    })
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    const editada = (respuesta.json() as { cotizacion: Documento }).cotizacion

    expect(editada).toMatchObject({ id: cotizacion.id, numero: cotizacion.numero, estado: 'COT_BORRADOR', observacion: null })
    expect(editada.cliente).toMatchObject({ nombre: 'Tecnología del Valle S.A.' })
    expect(editada.items.map((i) => i.sku)).toEqual(['AUD-002'])
    expect(editada.boxes.map((b) => [b.tipo, b.posiBoxOrigenId, b.cantidad, b.precioUnitario])).toEqual([
      ['PERSONALIZADA', pb('PB-001'), 1, '49.90'],
      ['PREESTABLECIDA', pb('PB-002'), 2, '69.90'],
    ])
    // 12.50 + 49.90 + 2 × 69.90
    expect(editada.totales.totalPagar).toBe('202.20')

    expect(await clienteEnBase()).toMatchObject({ razon_social: 'Tecnología del Valle S.A.', telefono: '0220000999', datos_corregidos: true })

    // En la base, la preestablecida modificada queda registrada como Personalizada con su origen (D22).
    const boxes = await entorno.db
      .selectFrom('erp.cotizacion_boxes')
      .select(['tipo', 'posi_box_origen_id', 'precio_unitario', 'precio_referencia'])
      .where('cotizacion_id', '=', cotizacion.id)
      .orderBy('posicion')
      .execute()
    expect(boxes[0]).toEqual({ tipo: 'PERSONALIZADA', posi_box_origen_id: pb('PB-001'), precio_unitario: '49.90', precio_referencia: '53.60' })
  })

  it('cada alta y cada edición quedan en la auditoría', async () => {
    const deCotizacion = await auditoria('cotizaciones', cotizacion.id)
    expect(deCotizacion.map((a) => [a.accion, a.usuario_id])).toEqual([
      ['CREAR', usuarios.vendedor1],
      ['EDITAR', usuarios.vendedor1],
    ])
    expect(deCotizacion[1]?.datos_despues).toMatchObject({ numero: cotizacion.numero, totalPagar: '202.20', posiBox: 2 })

    const cliente = await clienteEnBase()
    expect((await auditoria('clientes', cliente?.id ?? 0)).map((a) => a.accion)).toEqual(['CREAR', 'EDITAR'])
  })

  it('otro vendedor no la ve ni la puede tocar: 404 (D21)', async () => {
    const url = `/api/cotizaciones/${cotizacion.id}`
    const cuerpo = { cliente: LOS_ANDES, items: [item('CAB-001', 1)] }
    expect((await get('vendedor2', url)).statusCode).toBe(404)
    expect((await put('vendedor2', url, cuerpo)).statusCode).toBe(404)
    expect((await post('vendedor2', `${url}/aprobar`)).statusCode).toBe(404)
    expect((await post('vendedor2', `${url}/anular`)).statusCode).toBe(404)
  })

  it('Contabilidad y Finanzas la ven, pero no la editan ni la aprueban: 403', async () => {
    const url = `/api/cotizaciones/${cotizacion.id}`
    for (const username of ['contabilidad', 'finanzas', 'multirol']) {
      const detalle = await get(username, url)
      expect(detalle.statusCode, username).toBe(200)
      expect((detalle.json() as { cotizacion: Documento }).cotizacion).toMatchObject({ puedeEditar: false, puedeAprobar: false })

      expect((await put(username, url, { cliente: LOS_ANDES })).statusCode, username).toBe(403)
      expect((await post(username, `${url}/aprobar`)).statusCode, username).toBe(403)
      expect((await post(username, `${url}/anular`)).statusCode, username).toBe(403)
    }
    for (const username of ['contabilidad', 'finanzas', 'bodega', 'multirol']) {
      expect((await post(username, '/api/cotizaciones', {})).statusCode, username).toBe(403)
      expect((await post(username, '/api/cotizaciones/calcular', {})).statusCode, username).toBe(403)
    }
    expect((await post(null, '/api/cotizaciones', {})).statusCode).toBe(401)
    expect((await post(null, `${url}/aprobar`)).statusCode).toBe(401)
  })

  it('un vendedor que además ve todas (varios roles) sigue sin poder modificar las ajenas', async () => {
    const contabilidad = await entorno.db.selectFrom('erp.roles').select('id').where('codigo', '=', 'CONTABILIDAD').executeTakeFirstOrThrow()
    const rol = { usuario_id: usuarios.vendedor2 ?? 0, rol_id: contabilidad.id }
    await entorno.db.insertInto('erp.usuario_roles').values(rol).execute()
    try {
      const url = `/api/cotizaciones/${cotizacion.id}`
      const detalle = await get('vendedor2', url)
      expect(detalle.statusCode).toBe(200)
      expect((detalle.json() as { cotizacion: Documento }).cotizacion).toMatchObject({ puedeEditar: false, puedeAprobar: false })

      const edicion = await put('vendedor2', url, { cliente: LOS_ANDES, items: [item('CAB-001', 1)] })
      expect(edicion.statusCode).toBe(403)
      expect(error(edicion).mensaje).toBe('Solo el vendedor de la cotización puede modificarla')
      expect((await post('vendedor2', `${url}/aprobar`)).statusCode).toBe(403)
      expect((await post('vendedor2', `${url}/anular`)).statusCode).toBe(403)
    } finally {
      await entorno.db.deleteFrom('erp.usuario_roles').where('usuario_id', '=', rol.usuario_id).where('rol_id', '=', rol.rol_id).execute()
    }
  })

  it('el Administrador sí puede editar la cotización de un vendedor', async () => {
    const respuesta = await put('admin', `/api/cotizaciones/${cotizacion.id}`, { cliente: clienteNuevo, items: [item('CAB-001', 1)] })
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    // Sigue siendo del vendedor que la creó.
    expect((respuesta.json() as { cotizacion: Documento }).cotizacion.vendedor.id).toBe(usuarios.vendedor1)
  })
})

// ── Aprobar ──────────────────────────────────────────────────────────────────
describe('Aprobar la cotización → Orden de pedido (4.12)', () => {
  let cotizacion: Documento
  let orden: { id: number; numero: string }

  it('crea la orden en OP_ENVIADA con los mismos totales y una copia de las líneas', async () => {
    cotizacion = await crear({
      descuentoPorcentaje: '12.5',
      items: [item('AUD-001', 2)],
      boxes: [{ posiBoxOrigenId: pb('PB-001'), cantidad: 2, items: contenidoPB001() }],
    })
    // AUD-001: 79.80 · 12.5 % = 9.98 · neto 69.82 · base 60.71 · IVA 9.11
    // PB-001 × 2: 99.80 · 12.5 % = 12.48 · neto 87.32 · base 75.93 · IVA 11.39
    const totales = { totalProductos: '179.60', descuentoTotal: '22.46', baseImponible: '136.64', ivaTotal: '20.50', totalPagar: '157.14' }
    expect(cotizacion.totales).toEqual(totales)

    const respuesta = await post('vendedor1', `/api/cotizaciones/${cotizacion.id}/aprobar`)
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    const cuerpo = respuesta.json() as { cotizacion: Documento; orden: { id: number; numero: string } }
    orden = cuerpo.orden

    expect(orden.numero).toMatch(/^OP-\d{4}-\d{6}$/)
    expect(cuerpo.cotizacion).toMatchObject({ estado: 'COT_APROBADA', orden, puedeEditar: false, puedeAprobar: false, totales })
    expect(cuerpo.cotizacion.aprobadaEn).toEqual(expect.any(String))

    const detalle = await get('vendedor1', `/api/ordenes/${orden.id}`)
    expect(detalle.statusCode, detalle.body).toBe(200)
    const laOrden = (detalle.json() as { orden: Documento }).orden
    expect(laOrden).toMatchObject({
      numero: orden.numero,
      estado: 'OP_ENVIADA',
      descuentoPorcentaje: '12.50',
      totales,
      cotizacion: { id: cotizacion.id, numero: cotizacion.numero },
      cliente: { identificacion: LOS_ANDES.identificacion },
      vendedor: { id: usuarios.vendedor1 },
    })
    expect(laOrden.items).toEqual(cuerpo.cotizacion.items)
    expect(laOrden.boxes).toEqual(cuerpo.cotizacion.boxes)
    expect(laOrden.boxes[0]).toMatchObject({ tipo: 'PREESTABLECIDA', cantidad: 2, totalLinea: '99.80', baseLinea: '75.93', ivaLinea: '11.39' })
    expect(detalle.body.toLowerCase()).not.toContain('costo')
  })

  it('copia a la orden precios, costos y proveedor de cada producto', async () => {
    const filas = await entorno.db
      .selectFrom('erp.orden_items')
      .select(['sku', 'box_id', 'cantidad', 'precio_unitario', 'costo_unitario', 'proveedor_ruc'])
      .where('orden_id', '=', orden.id)
      .orderBy('sku')
      .execute()
    expect(filas.map((f) => [f.sku, f.box_id === null, f.cantidad, f.precio_unitario, f.costo_unitario, f.proveedor_ruc])).toEqual([
      ['AUD-001', true, 2, '39.90', '24.00', '1799900013001'],
      ['BAT-001', false, 1, '27.50', '17.00', '1799900021001'],
      ['CAB-001', false, 2, '6.90', '3.10', '0999900038001'],
      ['CAR-001', false, 1, '14.90', '8.20', '1799900021001'],
    ])
  })

  it('calcula lo que se espera que facture cada proveedor: Σ costo × cantidad total (D26, PLAN §1.8)', async () => {
    const filas = await entorno.db
      .selectFrom('erp.orden_proveedor_documentos as d')
      .innerJoin('catalogo.proveedores as pr', 'pr.id', 'd.proveedor_id')
      .select(['pr.ruc', 'd.total_costo_esperado', 'd.archivo_pdf_id'])
      .where('d.orden_id', '=', orden.id)
      .orderBy('pr.ruc')
      .execute()
    // Cada proveedor queda además con su propio PDF (Fase 5; se revisa en correos.test.ts).
    const pdf = expect.any(Number) as unknown
    expect(filas).toEqual([
      // Pacífico: CAB-001 → 3.10 × 2 por box × 2 boxes
      { ruc: '0999900038001', total_costo_esperado: '12.40', archivo_pdf_id: pdf },
      // Andina: AUD-001 → 24.00 × 2
      { ruc: '1799900013001', total_costo_esperado: '48.00', archivo_pdf_id: pdf },
      // ElectroQuito: (CAR-001 8.20 + BAT-001 17.00) × 2 boxes
      { ruc: '1799900021001', total_costo_esperado: '50.40', archivo_pdf_id: pdf },
    ])
    expect(new Set(filas.map((f) => f.archivo_pdf_id)).size).toBe(3)
  })

  it('guarda en el cliente el % de la cotización aprobada, para precargarlo en la siguiente (D23)', async () => {
    const respuesta = await post('vendedor1', '/api/clientes/buscar', { identificacion: LOS_ANDES.identificacion })
    expect((respuesta.json() as { cliente: { descuentoPorcentaje: string } }).cliente.descuentoPorcentaje).toBe('12.50')
  })

  it('registra la aprobación y la orden en la auditoría', async () => {
    expect((await auditoria('cotizaciones', cotizacion.id)).map((a) => a.accion)).toEqual(['CREAR', 'APROBAR'])
    const deOrden = await auditoria('ordenes_pedido', orden.id)
    expect(deOrden.map((a) => [a.accion, a.usuario_id])).toEqual([['CREAR', usuarios.vendedor1]])
    expect(deOrden[0]?.datos_despues).toMatchObject({ numero: orden.numero, estado: 'OP_ENVIADA', totalPagar: '157.14' })
  })

  it('una cotización aprobada ya no se edita, ni se aprueba otra vez, ni se anula: 409', async () => {
    const url = `/api/cotizaciones/${cotizacion.id}`
    for (const respuesta of [
      await put('vendedor1', url, { cliente: LOS_ANDES, items: [item('CAB-001', 1)] }),
      await post('vendedor1', `${url}/aprobar`),
      await post('vendedor1', `${url}/anular`),
    ]) {
      expect(respuesta.statusCode, respuesta.body).toBe(409)
      expect(error(respuesta).mensaje).toMatch(/^Solo se puede .* una cotización en borrador$/)
    }
    const ordenes = await entorno.db.selectFrom('erp.ordenes_pedido').select('id').where('cotizacion_id', '=', cotizacion.id).execute()
    expect(ordenes).toHaveLength(1)
  })

  it('la orden sigue la visibilidad: la ve su vendedor, Contabilidad y Finanzas; no otro vendedor ni Bodega', async () => {
    for (const username of ['vendedor1', 'admin', 'contabilidad', 'finanzas', 'multirol']) {
      expect((await get(username, `/api/ordenes/${orden.id}`)).statusCode, username).toBe(200)
    }
    for (const username of ['vendedor2', 'bodega']) {
      expect((await get(username, `/api/ordenes/${orden.id}`)).statusCode, username).toBe(404)
    }
  })

  it('no aprueba si ya no hay stock suficiente, e indica qué producto falla', async () => {
    const borrador = await crear({ items: [item('CAR-003', 2), item('CAB-001', 1)] })

    await conProducto('CAR-003', { stock: 1 }, async () => {
      const respuesta = await post('vendedor1', `/api/cotizaciones/${borrador.id}/aprobar`)
      expect(respuesta.statusCode).toBe(409)
      expect(error(respuesta).codigo).toBe('STOCK_INSUFICIENTE')
      expect(error(respuesta).mensaje).toContain('(CAR-003): pedido 2, disponible 1')
    })

    const despues = (await get('vendedor1', `/api/cotizaciones/${borrador.id}`)).json() as { cotizacion: Documento }
    expect(despues.cotizacion).toMatchObject({ estado: 'COT_BORRADOR', orden: null })

    // Con el stock de vuelta, se aprueba.
    expect((await post('vendedor1', `/api/cotizaciones/${borrador.id}/aprobar`)).statusCode).toBe(200)
  })

  it('si un precio cambió desde que se guardó, pide revisarla antes de aprobar', async () => {
    const borrador = await crear({ items: [item('TEC-001', 1)] })
    expect(borrador.totales.totalPagar).toBe('32.90')

    await conProducto('TEC-001', { precio_venta: '35.00' }, async () => {
      const respuesta = await post('vendedor1', `/api/cotizaciones/${borrador.id}/aprobar`)
      expect(respuesta.statusCode).toBe(409)
      expect(error(respuesta).mensaje).toMatch(/cambiaron desde que guardaste/)

      // Al guardarla de nuevo toma el precio vigente, y entonces sí se aprueba.
      const guardada = await put('vendedor1', `/api/cotizaciones/${borrador.id}`, { cliente: LOS_ANDES, items: [item('TEC-001', 1)] })
      expect((guardada.json() as { cotizacion: Documento }).cotizacion.totales.totalPagar).toBe('35.00')
      expect((await post('vendedor1', `/api/cotizaciones/${borrador.id}/aprobar`)).statusCode).toBe(200)
    })
  })

  it('al aprobar copia el costo vigente del proveedor, aunque haya cambiado después de guardar', async () => {
    const borrador = await crear({ items: [item('MOU-001', 3)] })

    await conProducto('MOU-001', { costo_proveedor: '10.00' }, async () => {
      const respuesta = await post('vendedor1', `/api/cotizaciones/${borrador.id}/aprobar`)
      expect(respuesta.statusCode, respuesta.body).toBe(200)
      const ordenId = (respuesta.json() as { orden: { id: number } }).orden.id

      const fila = await entorno.db.selectFrom('erp.orden_items').select('costo_unitario').where('orden_id', '=', ordenId).executeTakeFirstOrThrow()
      expect(fila.costo_unitario).toBe('10.00')
      const documento = await entorno.db
        .selectFrom('erp.orden_proveedor_documentos')
        .select('total_costo_esperado')
        .where('orden_id', '=', ordenId)
        .executeTakeFirstOrThrow()
      expect(documento.total_costo_esperado).toBe('30.00')
    })
  })

  it('no aprueba una cotización sin productos ni una con un producto que salió del catálogo', async () => {
    const vacia = await crear({})
    expect(vacia.totales.totalPagar).toBe('0.00')
    const sinProductos = await post('vendedor1', `/api/cotizaciones/${vacia.id}/aprobar`)
    expect(sinProductos.statusCode).toBe(409)
    expect(error(sinProductos).mensaje).toMatch(/no tiene productos/)

    const borrador = await crear({ items: [item('SOP-002', 1)] })
    await conProducto('SOP-002', { activo: false }, async () => {
      const respuesta = await post('vendedor1', `/api/cotizaciones/${borrador.id}/aprobar`)
      expect(respuesta.statusCode).toBe(409)
      expect(error(respuesta).mensaje).toContain('"Soporte magnético para auto" ya no está disponible')
    })
  })

  it('el Administrador puede aprobar la cotización de un vendedor; la orden queda a nombre del vendedor', async () => {
    const borrador = await crear({ items: [item('HOG-001', 1)] }, 'vendedor2')
    const respuesta = await post('admin', `/api/cotizaciones/${borrador.id}/aprobar`)
    expect(respuesta.statusCode, respuesta.body).toBe(200)

    const ordenId = (respuesta.json() as { orden: { id: number } }).orden.id
    const fila = await entorno.db.selectFrom('erp.ordenes_pedido').select(['vendedor_id', 'estado', 'bodega_id', 'condicion_pago']).where('id', '=', ordenId).executeTakeFirstOrThrow()
    // Bodega y condición de pago las define Contabilidad al registrar al cliente (Fase 6).
    expect(fila).toEqual({ vendedor_id: usuarios.vendedor2, estado: 'OP_ENVIADA', bodega_id: null, condicion_pago: null })
    expect((await get('vendedor2', `/api/ordenes/${ordenId}`)).statusCode).toBe(200)
    expect((await get('vendedor1', `/api/ordenes/${ordenId}`)).statusCode).toBe(404)
  })
})

// ── Anular ───────────────────────────────────────────────────────────────────
describe('Anular un borrador (PLAN §1.4)', () => {
  it('queda como COT_ANULADA, sin orden, y ya no admite cambios', async () => {
    const borrador = await crear({ items: [item('CAB-002', 1)] })
    const url = `/api/cotizaciones/${borrador.id}`

    const respuesta = await post('vendedor1', `${url}/anular`)
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    expect((respuesta.json() as { cotizacion: Documento }).cotizacion).toMatchObject({
      estado: 'COT_ANULADA',
      orden: null,
      puedeEditar: false,
      puedeAprobar: false,
    })
    expect((await auditoria('cotizaciones', borrador.id)).map((a) => a.accion)).toEqual(['CREAR', 'ANULAR'])

    expect((await put('vendedor1', url, { cliente: LOS_ANDES, items: [item('CAB-002', 2)] })).statusCode).toBe(409)
    expect((await post('vendedor1', `${url}/aprobar`)).statusCode).toBe(409)
    expect((await post('vendedor1', `${url}/anular`)).statusCode).toBe(409)
  })
})
