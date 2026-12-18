import type { CotizacionArmada } from './armado.ts'

/**
 * Líneas de un documento (cotización u orden de pedido) tal como salen por la API.
 * Las tablas `cotizacion_*` y `orden_*` tienen las mismas columnas, así que ambas
 * usan este formato. El costo del proveedor NO se incluye.
 */

export interface FilaBox {
  id: number
  tipo: 'PREESTABLECIDA' | 'PERSONALIZADA'
  posi_box_origen_id: number | null
  nombre: string
  cantidad: number
  precio_unitario: string
  precio_referencia: string
  total_linea: string
  descuento_linea: string
  base_linea: string
  iva_linea: string
}

export interface FilaItem {
  box_id: number | null
  producto_id: number
  sku: string
  nombre: string
  cantidad: number
  precio_unitario: string
  total_linea: string | null
  descuento_linea: string | null
  base_linea: string | null
  iva_linea: string | null
}

const aContenido = (fila: FilaItem) => ({
  productoId: fila.producto_id,
  sku: fila.sku,
  nombre: fila.nombre,
  cantidad: fila.cantidad,
  precioUnitario: fila.precio_unitario,
})

export function aLineas(boxes: readonly FilaBox[], items: readonly FilaItem[]) {
  return {
    /** Productos individuales: cada uno es una línea. */
    items: items
      .filter((fila) => fila.box_id === null)
      .map((fila) => ({
        ...aContenido(fila),
        totalLinea: fila.total_linea ?? '0.00',
        descuentoLinea: fila.descuento_linea ?? '0.00',
        baseLinea: fila.base_linea ?? '0.00',
        ivaLinea: fila.iva_linea ?? '0.00',
      })),
    /** Posi Box: cada una es una línea; su contenido no tiene importes propios. */
    boxes: boxes.map((box) => ({
      tipo: box.tipo,
      posiBoxOrigenId: box.posi_box_origen_id,
      nombre: box.nombre,
      cantidad: box.cantidad,
      precioUnitario: box.precio_unitario,
      precioReferencia: box.precio_referencia,
      totalLinea: box.total_linea,
      descuentoLinea: box.descuento_linea,
      baseLinea: box.base_linea,
      ivaLinea: box.iva_linea,
      items: items.filter((fila) => fila.box_id === box.id).map(aContenido),
    })),
  }
}

export type LineasDocumento = ReturnType<typeof aLineas>

/** Vista previa de una cotización armada (sin guardar): mismas líneas + stock y faltantes. */
export function aVistaPrevia(armada: CotizacionArmada) {
  const importes = (linea: { totalLinea: string; descuentoLinea: string; baseLinea: string; ivaLinea: string }) => ({
    totalLinea: linea.totalLinea,
    descuentoLinea: linea.descuentoLinea,
    baseLinea: linea.baseLinea,
    ivaLinea: linea.ivaLinea,
  })
  const contenido = (item: CotizacionArmada['items'][number] | CotizacionArmada['boxes'][number]['items'][number]) => ({
    productoId: item.productoId,
    sku: item.sku,
    nombre: item.nombre,
    cantidad: item.cantidad,
    precioUnitario: item.precioUnitario,
    stock: item.stock,
  })

  return {
    descuentoPorcentaje: armada.descuentoPorcentaje,
    ivaPorcentaje: armada.ivaPorcentaje,
    items: armada.items.map((item) => ({ ...contenido(item), ...importes(item) })),
    boxes: armada.boxes.map((box) => ({
      tipo: box.tipo,
      posiBoxOrigenId: box.posiBoxOrigenId,
      nombre: box.nombre,
      cantidad: box.cantidad,
      precioUnitario: box.precioUnitario,
      precioReferencia: box.precioReferencia,
      ...importes(box),
      items: box.items.map(contenido),
    })),
    totales: armada.totales,
    /** Productos sin stock suficiente: con alguno, no se puede guardar ni aprobar. */
    faltantes: armada.faltantes,
  }
}
