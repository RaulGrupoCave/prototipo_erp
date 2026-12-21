import type { Db } from '../../db/conexion.ts'
import type {
  CatalogoProvider,
  FaltanteDeStock,
  PosiBoxPreestablecida,
  ProductoCatalogo,
  ProveedorCatalogo,
} from './catalogo.provider.ts'

/** Escapa los comodines de LIKE para buscar el texto tal cual lo escribió el vendedor. */
const literalLike = (texto: string) => texto.replace(/[\\%_]/g, '\\$&')

/**
 * Catálogo del prototipo: lee el esquema `catalogo` de la misma base (datos de ejemplo).
 * Solo lectura: el ERP no reserva ni descuenta stock (PLAN §1.7).
 */
export function crearCatalogoLocal(db: Db): CatalogoProvider {
  const productos = () =>
    db
      .selectFrom('catalogo.productos')
      .select([
        'id',
        'sku',
        'nombre',
        'descripcion',
        'imagen_url as imagenUrl',
        'precio_venta as precioVenta',
        'costo_proveedor as costoProveedor',
        'stock',
        'proveedor_id as proveedorId',
        'activo',
      ])

  const proveedores = () =>
    db.selectFrom('catalogo.proveedores').select(['id', 'ruc', 'razon_social as razonSocial', 'email_pedidos as emailPedidos'])

  async function conItems(
    boxes: { id: number; codigo: string; nombre: string; precioVenta: string; activo: boolean }[],
  ): Promise<PosiBoxPreestablecida[]> {
    if (boxes.length === 0) return []
    const items = await db
      .selectFrom('catalogo.posi_box_preestablecida_items')
      .select(['posi_box_id', 'producto_id as productoId', 'cantidad'])
      .where('posi_box_id', 'in', boxes.map((box) => box.id))
      .orderBy('producto_id')
      .execute()
    return boxes.map((box) => ({
      ...box,
      items: items
        .filter((item) => item.posi_box_id === box.id)
        .map(({ productoId, cantidad }) => ({ productoId, cantidad })),
    }))
  }

  const boxes = () =>
    db
      .selectFrom('catalogo.posi_box_preestablecidas')
      .select(['id', 'codigo', 'nombre', 'precio_venta as precioVenta', 'activo'])

  const catalogo: CatalogoProvider = {
    async buscarProductos(texto, limite = 20): Promise<ProductoCatalogo[]> {
      let consulta = productos().where('activo', '=', true).where('stock', '>', 0)
      const buscado = texto.trim()
      if (buscado !== '') {
        const patron = `%${literalLike(buscado)}%`
        consulta = consulta.where((eb) => eb.or([eb('sku', 'ilike', patron), eb('nombre', 'ilike', patron)]))
      }
      return consulta.orderBy('nombre').orderBy('id').limit(limite).execute()
    },

    async obtenerProducto(id) {
      return (await catalogo.obtenerProductos([id]))[0] ?? null
    },

    async obtenerProductos(ids) {
      if (ids.length === 0) return []
      return productos().where('id', 'in', [...new Set(ids)]).execute()
    },

    async obtenerProveedor(id) {
      return (await catalogo.obtenerProveedores([id]))[0] ?? null
    },

    async obtenerProveedores(ids): Promise<ProveedorCatalogo[]> {
      if (ids.length === 0) return []
      return proveedores().where('id', 'in', [...new Set(ids)]).execute()
    },

    async obtenerProveedorPorRuc(ruc) {
      return (await proveedores().where('ruc', '=', ruc).executeTakeFirst()) ?? null
    },

    async listarPosiBoxPreestablecidas() {
      return conItems(await boxes().where('activo', '=', true).orderBy('codigo').execute())
    },

    async obtenerPosiBoxPreestablecidas(ids) {
      if (ids.length === 0) return []
      return conItems(await boxes().where('id', 'in', [...new Set(ids)]).execute())
    },

    async verificarStock(pedidos): Promise<FaltanteDeStock[]> {
      // Un mismo producto puede venir varias veces (individual y dentro de boxes): se suma.
      const pedido = new Map<number, number>()
      for (const { productoId, cantidad } of pedidos) pedido.set(productoId, (pedido.get(productoId) ?? 0) + cantidad)
      if (pedido.size === 0) return []

      const filas = await db
        .selectFrom('catalogo.productos')
        .select(['id', 'stock', 'activo'])
        .where('id', 'in', [...pedido.keys()])
        .execute()
      const disponible = new Map(filas.map((fila) => [fila.id, fila.activo ? fila.stock : 0]))

      return [...pedido]
        .map(([productoId, cantidad]) => ({ productoId, pedido: cantidad, disponible: disponible.get(productoId) ?? 0 }))
        .filter((faltante) => faltante.pedido > faltante.disponible)
    },
  }
  return catalogo
}
