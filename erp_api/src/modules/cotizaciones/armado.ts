import { datosInvalidos, sinPermiso } from '../../comun/errores.ts'
import type { CatalogoProvider, PosiBoxPreestablecida, ProductoCatalogo } from '../catalogo/catalogo.provider.ts'
import { calcularLinea, type ImportesLinea, sumarImportes, sumarLineas, type Totales } from './calculo.ts'
import { type ContenidoCotizacion, MAX_UNIDADES_BOX } from './cotizaciones.esquemas.ts'

/** Producto con su snapshot: lo que se copia a la cotización y a la orden (D3, D17). */
export interface ItemArmado {
  productoId: number
  sku: string
  nombre: string
  /** Descripción e imagen del catálogo: solo van en la proforma. */
  descripcion: string | null
  imagenUrl: string | null
  proveedorId: number
  proveedorRuc: string
  proveedorNombre: string
  proveedorEmail: string
  /** Unidades; dentro de una box, unidades por cada box. */
  cantidad: number
  /** Precio de venta con IVA. */
  precioUnitario: string
  /** Costo acordado con el proveedor, con IVA. */
  costoUnitario: string
  /** Stock del catálogo en este momento (informativo). */
  stock: number
}

/** Producto individual: es una línea con importes. */
export type LineaItem = ItemArmado & ImportesLinea

export type TipoBox = 'PREESTABLECIDA' | 'PERSONALIZADA'

/** Posi Box: es UNA línea (su contenido no tiene importes propios). */
export interface BoxArmada extends ImportesLinea {
  tipo: TipoBox
  posiBoxOrigenId: number | null
  nombre: string
  /** N.º de boxes iguales. */
  cantidad: number
  /** Precio por box completa, con IVA. */
  precioUnitario: string
  /** Suma de los precios de sus productos: referencia para el vendedor. */
  precioReferencia: string
  items: ItemArmado[]
}

export interface Faltante {
  productoId: number
  sku: string
  nombre: string
  pedido: number
  disponible: number
}

export interface CotizacionArmada {
  descuentoPorcentaje: string
  ivaPorcentaje: string
  items: LineaItem[]
  boxes: BoxArmada[]
  totales: Totales
  /** Productos sin stock suficiente para lo pedido (vacío = se puede guardar y aprobar). */
  faltantes: Faltante[]
}

interface Opciones {
  ivaPorcentaje: string
  /** Permiso `cotizacion.precio_box_personalizada` (PLAN §2). */
  puedePonerPrecioDeBox: boolean
}

const mismoContenido = (
  a: readonly { productoId: number; cantidad: number }[],
  b: readonly { productoId: number; cantidad: number }[],
) =>
  a.length === b.length &&
  a.every((item) => b.some((otro) => otro.productoId === item.productoId && otro.cantidad === item.cantidad))

/**
 * Convierte lo que eligió el vendedor en una cotización completa: toma del catálogo
 * precios, costos y proveedor (nunca del navegador), decide el tipo de cada Posi Box,
 * calcula los importes por línea y revisa el stock. No guarda nada.
 *
 * Reglas (PLAN §1.5–1.7):
 * - El precio de un producto y el de una Preestablecida NO se editan.
 * - Una box con origen cuyo contenido es idéntico al de la preestablecida es
 *   PREESTABLECIDA; si cambió algún producto pasa a PERSONALIZADA (D22) y su precio
 *   parte del de la preestablecida (D29).
 * - Stock: cantidad total por producto (individual + dentro de boxes × N.º de boxes).
 */
export async function armarCotizacion(
  catalogo: CatalogoProvider,
  entrada: ContenidoCotizacion,
  { ivaPorcentaje, puedePonerPrecioDeBox }: Opciones,
): Promise<CotizacionArmada> {
  const idsDeProducto = [
    ...entrada.items.map((item) => item.productoId),
    ...entrada.boxes.flatMap((box) => box.items.map((item) => item.productoId)),
  ]
  const idsDeOrigen = entrada.boxes.flatMap((box) => (box.posiBoxOrigenId === null ? [] : [box.posiBoxOrigenId]))

  const [listaProductos, listaOrigenes] = await Promise.all([
    catalogo.obtenerProductos(idsDeProducto),
    catalogo.obtenerPosiBoxPreestablecidas(idsDeOrigen),
  ])
  const productos = new Map(listaProductos.map((producto) => [producto.id, producto]))
  const origenes = new Map(listaOrigenes.map((origen) => [origen.id, origen]))
  const proveedores = new Map(
    (await catalogo.obtenerProveedores(listaProductos.map((producto) => producto.proveedorId))).map((p) => [p.id, p]),
  )

  const campos: Record<string, string> = {}

  /** Snapshot del producto; anota el error en `ruta` si ya no se puede cotizar. */
  function aItem(ruta: string, productoId: number, cantidad: number): ItemArmado | null {
    const producto: ProductoCatalogo | undefined = productos.get(productoId)
    if (!producto) {
      campos[`${ruta}.productoId`] = 'Este producto ya no existe en el catálogo: quítalo'
      return null
    }
    if (!producto.activo) {
      campos[`${ruta}.productoId`] = `"${producto.nombre}" ya no está disponible: quítalo`
      return null
    }
    const proveedor = proveedores.get(producto.proveedorId)
    if (!proveedor) throw new Error(`Catálogo inconsistente: el producto ${producto.sku} no tiene proveedor`)

    return {
      productoId: producto.id,
      sku: producto.sku,
      nombre: producto.nombre,
      descripcion: producto.descripcion,
      imagenUrl: producto.imagenUrl,
      proveedorId: proveedor.id,
      proveedorRuc: proveedor.ruc,
      proveedorNombre: proveedor.razonSocial,
      proveedorEmail: proveedor.emailPedidos,
      cantidad,
      precioUnitario: producto.precioVenta,
      costoUnitario: producto.costoProveedor,
      stock: producto.stock,
    }
  }

  const linea = (precioUnitario: string, cantidad: number) =>
    calcularLinea(precioUnitario, cantidad, entrada.descuentoPorcentaje, ivaPorcentaje)

  const items: LineaItem[] = []
  entrada.items.forEach((pedido, indice) => {
    const item = aItem(`items.${indice}`, pedido.productoId, pedido.cantidad)
    if (item) items.push({ ...item, ...linea(item.precioUnitario, item.cantidad) })
  })

  const boxes: BoxArmada[] = []
  entrada.boxes.forEach((pedida, indice) => {
    const ruta = `boxes.${indice}`
    let origen: PosiBoxPreestablecida | undefined
    if (pedida.posiBoxOrigenId !== null) {
      origen = origenes.get(pedida.posiBoxOrigenId)
      if (!origen) {
        campos[`${ruta}.posiBoxOrigenId`] = 'Esta Posi Box ya no existe en el catálogo: quítala'
        return
      }
    }

    const contenido = pedida.items.flatMap((pedido, posicion) => {
      const item = aItem(`${ruta}.items.${posicion}`, pedido.productoId, pedido.cantidad)
      return item ? [item] : []
    })
    if (contenido.length !== pedida.items.length) return

    // El esquema ya lo valida; se repite aquí porque es la regla central de la Posi Box (D6).
    const unidades = contenido.reduce((total, item) => total + item.cantidad, 0)
    if (unidades > MAX_UNIDADES_BOX) {
      campos[`${ruta}.items`] = `Una Posi Box admite máximo ${MAX_UNIDADES_BOX} unidades (tiene ${unidades})`
      return
    }

    const esPreestablecida = origen !== undefined && mismoContenido(pedida.items, origen.items)
    let nombre: string
    let precioUnitario: string

    if (esPreestablecida && origen) {
      if (!origen.activo) {
        campos[`${ruta}.posiBoxOrigenId`] = `La Posi Box "${origen.nombre}" ya no está disponible: quítala`
        return
      }
      // Contenido y precio fijos: lo que haya enviado el navegador no cuenta.
      nombre = origen.nombre
      precioUnitario = origen.precioVenta
    } else {
      // Personalizada: desde cero, o una preestablecida a la que se le cambiaron productos (D22).
      const precio = pedida.precioUnitario ?? origen?.precioVenta ?? null
      const nombrePropio = pedida.nombre ?? origen?.nombre ?? null
      if (nombrePropio === null) campos[`${ruta}.nombre`] = 'Ponle un nombre a la Posi Box'
      if (precio === null) campos[`${ruta}.precioUnitario`] = 'Escribe el precio de la Posi Box completa'
      if (nombrePropio === null || precio === null) return

      // Sin el permiso solo vale el precio precargado de la preestablecida (D29).
      if (!puedePonerPrecioDeBox && precio !== origen?.precioVenta) {
        throw sinPermiso('No tienes permiso para escribir el precio de una Posi Box Personalizada')
      }
      nombre = nombrePropio
      precioUnitario = precio
    }

    boxes.push({
      tipo: esPreestablecida ? 'PREESTABLECIDA' : 'PERSONALIZADA',
      posiBoxOrigenId: origen?.id ?? null,
      nombre,
      cantidad: pedida.cantidad,
      precioUnitario,
      precioReferencia: sumarImportes(contenido.map((item) => ({ importe: item.precioUnitario, cantidad: item.cantidad }))),
      items: contenido,
      ...linea(precioUnitario, pedida.cantidad),
    })
  })

  if (Object.keys(campos).length > 0) {
    throw datosInvalidos(campos, Object.values(campos)[0])
  }

  // Stock (D9, PLAN §1.7): lo pedido en total por producto contra lo disponible.
  const pedidos = [
    ...items.map((item) => ({ productoId: item.productoId, cantidad: item.cantidad })),
    ...boxes.flatMap((box) =>
      box.items.map((item) => ({ productoId: item.productoId, cantidad: item.cantidad * box.cantidad })),
    ),
  ]
  const faltantes = (await catalogo.verificarStock(pedidos)).map((faltante) => {
    const producto = productos.get(faltante.productoId)
    return { ...faltante, sku: producto?.sku ?? '', nombre: producto?.nombre ?? '' }
  })

  return {
    descuentoPorcentaje: entrada.descuentoPorcentaje,
    ivaPorcentaje,
    items,
    boxes,
    totales: sumarLineas([...items, ...boxes]),
    faltantes,
  }
}

/** Mensaje para el vendedor que dice QUÉ producto no tiene stock suficiente (PLAN §1.7). */
export function mensajeDeFaltantes(faltantes: readonly Faltante[]): string {
  const detalle = faltantes
    .map((f) => `${f.nombre} (${f.sku}): pedido ${f.pedido}, disponible ${f.disponible}`)
    .join('; ')
  return `Stock insuficiente — ${detalle}.`
}

/** Costo que se espera que facture cada proveedor: Σ costo × cantidad total de sus productos (PLAN §1.8). */
export function costoEsperadoPorProveedor(armada: CotizacionArmada): { proveedorId: number; total: string }[] {
  const partes = new Map<number, { importe: string; cantidad: number }[]>()
  const anotar = (item: ItemArmado, cantidad: number) => {
    const lista = partes.get(item.proveedorId) ?? []
    lista.push({ importe: item.costoUnitario, cantidad })
    partes.set(item.proveedorId, lista)
  }
  for (const item of armada.items) anotar(item, item.cantidad)
  for (const box of armada.boxes) for (const item of box.items) anotar(item, item.cantidad * box.cantidad)

  return [...partes].map(([proveedorId, lista]) => ({ proveedorId, total: sumarImportes(lista) }))
}

/** Columnas del snapshot de un producto, iguales en `cotizacion_items` y `orden_items`. */
export const columnasDeSnapshot = (item: ItemArmado) => ({
  producto_id: item.productoId,
  sku: item.sku,
  nombre: item.nombre,
  proveedor_id: item.proveedorId,
  proveedor_ruc: item.proveedorRuc,
  proveedor_nombre: item.proveedorNombre,
  proveedor_email: item.proveedorEmail,
  cantidad: item.cantidad,
  precio_unitario: item.precioUnitario,
  costo_unitario: item.costoUnitario,
})
