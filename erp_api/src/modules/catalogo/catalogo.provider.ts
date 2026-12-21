/**
 * Única puerta de acceso al catálogo (productos, proveedores, costos, stock y Posi Box
 * preestablecidas). El resto del ERP solo LEE el catálogo, y solo a través de esta
 * interfaz (PLAN §1.3, AGENTS §6).
 *
 * En el prototipo la implementa `CatalogoLocal` (esquema `catalogo` con datos de
 * ejemplo). Al aprobarse se agregará `CatalogoEcommerceDb` o `CatalogoEcommerceApi`
 * sin tocar el resto del sistema.
 */

export interface ProductoCatalogo {
  id: number
  sku: string
  nombre: string
  descripcion: string | null
  /** Dirección de su imagen, si tiene; sale en la proforma. */
  imagenUrl: string | null
  /** Precio de venta CON IVA (D4). */
  precioVenta: string
  /** Costo acordado con el proveedor, CON IVA (D17, D31). No se muestra al vendedor. */
  costoProveedor: string
  stock: number
  /** Proveedor único del producto (D3). */
  proveedorId: number
  activo: boolean
}

export interface ProveedorCatalogo {
  id: number
  ruc: string
  razonSocial: string
  /** Correo al que se envía la orden de pedido (D26). */
  emailPedidos: string
}

export interface PosiBoxPreestablecida {
  id: number
  codigo: string
  nombre: string
  /** Precio fijo de la box completa, CON IVA. */
  precioVenta: string
  activo: boolean
  /** Contenido fijo: máximo 4 unidades en total (D6). */
  items: { productoId: number; cantidad: number }[]
}

export interface PedidoDeStock {
  productoId: number
  /** Unidades pedidas en total (individuales + dentro de boxes × N.º de boxes). */
  cantidad: number
}

export interface FaltanteDeStock {
  productoId: number
  pedido: number
  disponible: number
}

export interface CatalogoProvider {
  /**
   * Productos que el vendedor puede cotizar: activos y CON stock (D9). Busca por SKU o
   * nombre; sin texto devuelve los primeros por nombre.
   */
  buscarProductos(texto: string, limite?: number): Promise<ProductoCatalogo[]>
  /** Un producto por id, esté o no disponible; `null` si no existe. */
  obtenerProducto(id: number): Promise<ProductoCatalogo | null>
  /** Varios productos por id (los que existan), estén o no disponibles. */
  obtenerProductos(ids: readonly number[]): Promise<ProductoCatalogo[]>
  obtenerProveedor(id: number): Promise<ProveedorCatalogo | null>
  obtenerProveedores(ids: readonly number[]): Promise<ProveedorCatalogo[]>
  /** El proveedor con ese RUC; `null` si no está en el catálogo. Identifica al emisor de una factura (PLAN §1.8). */
  obtenerProveedorPorRuc(ruc: string): Promise<ProveedorCatalogo | null>
  /** Posi Box preestablecidas activas, con su contenido. */
  listarPosiBoxPreestablecidas(): Promise<PosiBoxPreestablecida[]>
  /** Posi Box preestablecidas por id (las que existan), activas o no. */
  obtenerPosiBoxPreestablecidas(ids: readonly number[]): Promise<PosiBoxPreestablecida[]>
  /** Productos cuyo stock no alcanza para lo pedido (lista vacía = hay stock para todo). */
  verificarStock(pedidos: readonly PedidoDeStock[]): Promise<FaltanteDeStock[]>
}
