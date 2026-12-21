import { sumarImportes } from '../cotizaciones/calculo.ts'
import type { DatosOrden, ProductoDeOrden } from './documentos.repository.ts'

export interface LineaDeProveedor {
  productoId: number
  sku: string
  nombre: string
  descripcion: string | null
  imagenUrl: string | null
  /** Unidades en TODA la orden: sueltas + las que van dentro de Posi Box × N.º de boxes. */
  cantidad: number
  /** Precio acordado con el proveedor, con IVA (D17, D31). */
  costoUnitario: string
  total: string
}

/** Lo que se le pide a UN proveedor en una orden (D26): solo sus productos y el precio acordado (D27). */
export interface PedidoDeProveedor {
  proveedor: ProductoDeOrden['proveedor']
  lineas: LineaDeProveedor[]
  /** Σ costo × cantidad, con IVA: lo que se espera que facture (PLAN §1.8). */
  total: string
}

/**
 * Reparte los productos de la orden entre sus proveedores. Un producto que aparece
 * suelto y además dentro de una o varias Posi Box sale en UNA sola línea con la
 * cantidad total. Aquí no hay precios de venta ni descuento del cliente.
 */
export function pedidosPorProveedor(orden: Pick<DatosOrden, 'items' | 'boxes'>): PedidoDeProveedor[] {
  const pedidos = new Map<number, { proveedor: ProductoDeOrden['proveedor']; lineas: Map<string, LineaDeProveedor> }>()

  const anotar = (producto: ProductoDeOrden, cantidad: number) => {
    const pedido = pedidos.get(producto.proveedor.id) ?? { proveedor: producto.proveedor, lineas: new Map() }
    pedidos.set(producto.proveedor.id, pedido)

    // El costo forma parte de la clave: si algún día un mismo producto llegara con dos
    // costos, se verían dos líneas en vez de mezclarse en silencio.
    const clave = `${producto.productoId}@${producto.costoUnitario}`
    const linea = pedido.lineas.get(clave) ?? {
      productoId: producto.productoId,
      sku: producto.sku,
      nombre: producto.nombre,
      descripcion: producto.descripcion,
      imagenUrl: producto.imagenUrl,
      cantidad: 0,
      costoUnitario: producto.costoUnitario,
      total: '0.00',
    }
    linea.cantidad += cantidad
    linea.total = sumarImportes([{ importe: linea.costoUnitario, cantidad: linea.cantidad }])
    pedido.lineas.set(clave, linea)
  }

  for (const item of orden.items) anotar(item, item.cantidad)
  for (const box of orden.boxes) for (const item of box.items) anotar(item, item.cantidad * box.cantidad)

  return [...pedidos.values()].map(({ proveedor, lineas }) => {
    const ordenadas = [...lineas.values()].sort((a, b) => a.sku.localeCompare(b.sku))
    return {
      proveedor,
      lineas: ordenadas,
      total: sumarImportes(ordenadas.map((linea) => ({ importe: linea.total, cantidad: 1 }))),
    }
  })
}
