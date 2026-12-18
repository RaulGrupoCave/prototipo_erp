import type { CatalogoProvider, ProductoCatalogo } from './catalogo.provider.ts'

/** Producto tal como lo ve el vendedor: SIN el costo del proveedor. */
function aProducto(producto: ProductoCatalogo) {
  return {
    id: producto.id,
    sku: producto.sku,
    nombre: producto.nombre,
    descripcion: producto.descripcion,
    /** Precio con IVA; no es editable (PLAN 4.5). */
    precioVenta: producto.precioVenta,
    stock: producto.stock,
  }
}

/** Lo que el vendedor consulta del catálogo para armar una cotización (PLAN 4.5 y 4.7). */
export function crearServicioCatalogo({ catalogo }: { catalogo: CatalogoProvider }) {
  return {
    /** Solo productos activos y con stock (D9). */
    async buscarProductos(texto: string) {
      return (await catalogo.buscarProductos(texto)).map(aProducto)
    },

    /** Posi Box preestablecidas con su contenido y si hay stock para cotizar al menos una. */
    async listarPosiBox() {
      const boxes = await catalogo.listarPosiBoxPreestablecidas()
      const productos = new Map(
        (await catalogo.obtenerProductos(boxes.flatMap((box) => box.items.map((item) => item.productoId)))).map((p) => [
          p.id,
          p,
        ]),
      )

      return boxes.map((box) => {
        let disponible = true
        const items = box.items.flatMap((item) => {
          const producto = productos.get(item.productoId)
          if (!producto?.activo || producto.stock < item.cantidad) disponible = false
          return producto ? [{ ...aProducto(producto), cantidad: item.cantidad }] : []
        })
        return {
          id: box.id,
          codigo: box.codigo,
          nombre: box.nombre,
          /** Precio fijo de la box completa, con IVA. */
          precioVenta: box.precioVenta,
          items,
          /** `false` si a algún producto le falta stock: no se puede cotizar tal cual (D9). */
          disponible,
        }
      })
    },
  }
}

export type ServicioCatalogo = ReturnType<typeof crearServicioCatalogo>
