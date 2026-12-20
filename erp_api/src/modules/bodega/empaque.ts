/**
 * Orden de empaque (PLAN 8.2): lo que Bodega tiene que sacar de las perchas y cómo se
 * arma el pedido. No lleva precios: quien empaca no los necesita.
 *
 * Las cuentas (unidades por box, total por producto) se hacen aquí, en la API, para que
 * la pantalla solo muestre.
 */

/** Una Posi Box de la orden, tal como está guardada. */
export interface BoxDeOrden {
  id: number
  tipo: 'PREESTABLECIDA' | 'PERSONALIZADA'
  nombre: string
  /** N.º de boxes iguales. */
  cantidad: number
}

/** Un producto de la orden: suelto (`box_id` nulo) o dentro de una Posi Box. */
export interface ItemDeOrden {
  box_id: number | null
  producto_id: number
  sku: string
  nombre: string
  /** Unidades sueltas, o unidades DENTRO DE CADA box. */
  cantidad: number
}

export function ordenDeEmpaque(boxes: readonly BoxDeOrden[], items: readonly ItemDeOrden[]) {
  /** Productos que van sueltos, fuera de las Posi Box. */
  const sueltos = items
    .filter((item) => item.box_id === null)
    .map((item) => ({ productoId: item.producto_id, sku: item.sku, nombre: item.nombre, cantidad: item.cantidad }))

  /** Cada Posi Box con lo que lleva dentro y cuántas hay que armar. */
  const armadas = boxes.map((box) => {
    const contenido = items
      .filter((item) => item.box_id === box.id)
      .map((item) => ({
        productoId: item.producto_id,
        sku: item.sku,
        nombre: item.nombre,
        /** Unidades en CADA box. */
        cantidad: item.cantidad,
        /** Unidades para armar todas las boxes iguales. */
        cantidadTotal: item.cantidad * box.cantidad,
      }))
    return {
      tipo: box.tipo,
      nombre: box.nombre,
      /** N.º de boxes iguales que hay que armar. */
      cantidad: box.cantidad,
      unidadesPorBox: contenido.reduce((suma, item) => suma + item.cantidad, 0),
      items: contenido,
    }
  })

  // Lista de recolección: cada producto una sola vez, con todo lo que hay que sacar de él.
  const porProducto = new Map<number, { productoId: number; sku: string; nombre: string; sueltas: number; enBoxes: number; total: number }>()
  const sumar = (item: { productoId: number; sku: string; nombre: string }, sueltas: number, enBoxes: number) => {
    const fila = porProducto.get(item.productoId) ?? { ...item, sueltas: 0, enBoxes: 0, total: 0 }
    fila.sueltas += sueltas
    fila.enBoxes += enBoxes
    fila.total += sueltas + enBoxes
    porProducto.set(item.productoId, fila)
  }
  for (const { productoId, sku, nombre, cantidad } of sueltos) sumar({ productoId, sku, nombre }, cantidad, 0)
  for (const box of armadas) {
    for (const { productoId, sku, nombre, cantidadTotal } of box.items) sumar({ productoId, sku, nombre }, 0, cantidadTotal)
  }
  const productos = [...porProducto.values()].sort((a, b) => a.sku.localeCompare(b.sku))

  return {
    sueltos,
    boxes: armadas,
    /** Total por producto (sueltas + dentro de boxes × N.º de boxes), ordenado por SKU. */
    productos,
    totales: {
      /** Unidades de producto que salen de la bodega. */
      unidades: productos.reduce((suma, producto) => suma + producto.total, 0),
      /** Posi Box que hay que armar (contando las repetidas). */
      boxes: armadas.reduce((suma, box) => suma + box.cantidad, 0),
      productosDistintos: productos.length,
    },
  }
}

export type OrdenDeEmpaque = ReturnType<typeof ordenDeEmpaque>
