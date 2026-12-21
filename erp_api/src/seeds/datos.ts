/**
 * DATOS DE EJEMPLO — todo es ficticio (PLAN §8).
 * Aquí NO hay contraseñas: se generan al sembrar (ver `seeds/index.ts`).
 * Los RUC y cédulas son inventados pero con dígito verificador válido, para que
 * pasen la validación de la Fase 4. Los correos usan dominios `.test` (reservados).
 */

export type CodigoRol = 'ADMIN' | 'VENDEDOR' | 'CONTABILIDAD' | 'FINANZAS' | 'BODEGA'

export const ROLES: { codigo: CodigoRol; nombre: string }[] = [
  { codigo: 'ADMIN', nombre: 'Administrador' },
  { codigo: 'VENDEDOR', nombre: 'Vendedor' },
  { codigo: 'CONTABILIDAD', nombre: 'Contabilidad' },
  { codigo: 'FINANZAS', nombre: 'Finanzas' },
  { codigo: 'BODEGA', nombre: 'Bodega' },
]

/**
 * Matriz de permisos (PLAN §2). ADMIN recibe todos los permisos.
 * La visibilidad de órdenes se expresa con tres permisos; la API usa el más amplio que tenga el usuario.
 */
export const PERMISOS = [
  { codigo: 'usuarios.gestionar', descripcion: 'Gestionar usuarios y sus roles', roles: [] },
  {
    codigo: 'maestros.gestionar',
    descripcion: 'Gestionar bodegas (y su encargado), tipos de cliente y formas de pago',
    roles: ['CONTABILIDAD'],
  },
  { codigo: 'sri.consultar', descripcion: 'Consultar datos de un RUC o cédula en el SRI', roles: ['VENDEDOR', 'CONTABILIDAD'] },
  {
    codigo: 'cotizacion.editar',
    descripcion: 'Crear y editar cotizaciones propias (productos, Posi Box, descuento, datos del cliente)',
    roles: ['VENDEDOR'],
  },
  {
    codigo: 'cotizacion.precio_box_personalizada',
    descripcion: 'Editar el precio de una Posi Box Personalizada',
    roles: ['VENDEDOR'],
  },
  { codigo: 'cotizacion.aprobar', descripcion: 'Aprobar una cotización propia y generar la orden de pedido', roles: ['VENDEDOR'] },
  { codigo: 'orden.ver_propias', descripcion: 'Ver solo sus propias cotizaciones y órdenes', roles: ['VENDEDOR'] },
  { codigo: 'orden.ver_todas', descripcion: 'Ver todas las cotizaciones y órdenes', roles: ['CONTABILIDAD', 'FINANZAS'] },
  {
    codigo: 'orden.ver_despacho',
    descripcion: 'Ver las órdenes con despacho aprobado o ya despachadas',
    roles: ['BODEGA'],
  },
  { codigo: 'cliente.registrar', descripcion: 'Registrar y revisar al cliente de una orden', roles: ['CONTABILIDAD'] },
  {
    codigo: 'orden.condicion_pago',
    descripcion: 'Definir la condición de pago de la orden (completo o por partes)',
    roles: ['CONTABILIDAD'],
  },
  { codigo: 'orden.cambiar_vendedor', descripcion: 'Cambiar el vendedor asignado', roles: ['CONTABILIDAD'] },
  {
    codigo: 'pago.registrar',
    descripcion: 'Registrar y revisar pagos (forma de pago, referencia y comprobante)',
    roles: ['FINANZAS'],
  },
  { codigo: 'despacho.aprobar', descripcion: 'Aprobar o rechazar el despacho de una orden', roles: ['FINANZAS'] },
  { codigo: 'despacho.registrar', descripcion: 'Despachar la orden registrando guía y transportista', roles: ['BODEGA'] },
  { codigo: 'factura_proveedor.ver', descripcion: 'Ver las facturas de proveedor', roles: ['CONTABILIDAD', 'FINANZAS'] },
  { codigo: 'factura_proveedor.subir', descripcion: 'Subir a mano el XML y PDF de una factura de proveedor', roles: ['CONTABILIDAD'] },
  {
    codigo: 'factura_proveedor.conciliar',
    descripcion: 'Revisar y conciliar una factura de proveedor contra la orden',
    roles: ['CONTABILIDAD'],
  },
  { codigo: 'historial.ver', descripcion: 'Ver el historial por vendedor, cliente y N.º de orden', roles: ['CONTABILIDAD', 'FINANZAS'] },
  {
    codigo: 'notificacion.recibir',
    descripcion: 'Recibir notificaciones dentro de la aplicación',
    roles: ['VENDEDOR', 'CONTABILIDAD', 'FINANZAS', 'BODEGA'],
  },
] as const satisfies readonly { codigo: string; descripcion: string; roles: readonly CodigoRol[] }[]

/** Códigos de permiso que la API verifica (los mismos de la tabla `erp.permisos`). */
export type CodigoPermiso = (typeof PERMISOS)[number]['codigo']

/** Dominio de los correos de los usuarios de ejemplo (GreenMail acepta cualquier dominio). */
const DOMINIO_USUARIOS = 'positronics.test'

const USUARIOS_BASE: { username: string; nombre: string; telefono?: string; roles: CodigoRol[] }[] = [
  { username: 'admin', nombre: 'Administrador de ejemplo', roles: ['ADMIN'] },
  { username: 'vendedor1', nombre: 'Vendedor Uno de ejemplo', telefono: '0990000001', roles: ['VENDEDOR'] },
  // Segundo vendedor: permite probar que cada vendedor solo ve lo suyo (D21).
  { username: 'vendedor2', nombre: 'Vendedor Dos de ejemplo', telefono: '0990000002', roles: ['VENDEDOR'] },
  { username: 'contabilidad', nombre: 'Contabilidad de ejemplo', roles: ['CONTABILIDAD'] },
  { username: 'finanzas', nombre: 'Finanzas de ejemplo', roles: ['FINANZAS'] },
  { username: 'bodega', nombre: 'Encargado de Bodega de ejemplo', roles: ['BODEGA'] },
  // Usuario con varios roles (D20): sus permisos son la unión de ambos.
  { username: 'multirol', nombre: 'Contabilidad y Finanzas de ejemplo', roles: ['CONTABILIDAD', 'FINANZAS'] },
]

export const USUARIOS = USUARIOS_BASE.map((usuario) => ({
  ...usuario,
  telefono: usuario.telefono ?? null,
  email: `${usuario.username}@${DOMINIO_USUARIOS}`,
}))

export const TIPOS_CLIENTE = ['Consumidor final', 'Distribuidor', 'Mayorista', 'Corporativo']

export const FORMAS_PAGO = ['Transferencia', 'Depósito', 'Tarjeta', 'Efectivo']

export const BODEGAS: {
  codigo: string
  nombre: string
  direccion: string
  es_default: boolean
  encargado: string
}[] = [
  {
    codigo: 'BOD-01',
    nombre: 'Bodega Principal',
    direccion: 'Av. de Ejemplo N12-34, Quito',
    es_default: true,
    encargado: 'bodega',
  },
  {
    codigo: 'BOD-02',
    nombre: 'Bodega Secundaria',
    direccion: 'Calle Ficticia 56-78, Guayaquil',
    es_default: false,
    encargado: 'bodega',
  },
]

export const PARAMETROS = [
  { clave: 'IVA_PORCENTAJE', valor: '15', descripcion: 'Porcentaje de IVA incluido en los precios de venta y en los costos (D4, D31).' },
]

export const PROVEEDORES: {
  ruc: string
  razon_social: string
  email_pedidos: string
  email_facturacion: string
  telefono: string
}[] = [
  {
    ruc: '1799900013001',
    razon_social: 'Importadora Andina de Tecnología S.A. (ejemplo)',
    email_pedidos: 'pedidos@andina.proveedor.test',
    email_facturacion: 'facturacion@andina.proveedor.test',
    telefono: '0220000001',
  },
  {
    ruc: '1799900021001',
    razon_social: 'Distribuidora ElectroQuito Cía. Ltda. (ejemplo)',
    email_pedidos: 'pedidos@electroquito.proveedor.test',
    email_facturacion: 'facturacion@electroquito.proveedor.test',
    telefono: '0220000002',
  },
  {
    ruc: '0999900038001',
    razon_social: 'Accesorios del Pacífico S.A. (ejemplo)',
    email_pedidos: 'pedidos@pacifico.proveedor.test',
    email_facturacion: 'facturacion@pacifico.proveedor.test',
    telefono: '0420000003',
  },
  {
    ruc: '0199900048001',
    razon_social: 'Comercial TecnoSur Cía. Ltda. (ejemplo)',
    email_pedidos: 'pedidos@tecnosur.proveedor.test',
    email_facturacion: 'facturacion@tecnosur.proveedor.test',
    telefono: '0720000004',
  },
]

/** Precio de venta y costo acordado: ambos CON IVA. `stock: 0` = no aparece en el buscador. */
export const PRODUCTOS: {
  sku: string
  nombre: string
  descripcion: string
  precio_venta: string
  costo_proveedor: string
  stock: number
  proveedor_ruc: string
}[] = [
  // Importadora Andina
  { sku: 'AUD-001', nombre: 'Audífonos inalámbricos Bluetooth', descripcion: 'Con estuche de carga', precio_venta: '39.90', costo_proveedor: '24.00', stock: 50, proveedor_ruc: '1799900013001' },
  { sku: 'AUD-002', nombre: 'Audífonos con cable USB-C', descripcion: 'Con micrófono', precio_venta: '12.50', costo_proveedor: '6.80', stock: 120, proveedor_ruc: '1799900013001' },
  { sku: 'PAR-001', nombre: 'Parlante portátil 10 W', descripcion: 'Bluetooth, batería recargable', precio_venta: '29.90', costo_proveedor: '18.50', stock: 35, proveedor_ruc: '1799900013001' },
  { sku: 'PAR-002', nombre: 'Parlante portátil 20 W resistente al agua', descripcion: 'Bluetooth, IPX7', precio_venta: '54.90', costo_proveedor: '36.00', stock: 0, proveedor_ruc: '1799900013001' },
  { sku: 'SMW-001', nombre: 'Reloj inteligente deportivo', descripcion: 'Monitor de actividad', precio_venta: '69.00', costo_proveedor: '45.00', stock: 18, proveedor_ruc: '1799900013001' },
  // Distribuidora ElectroQuito
  { sku: 'CAR-001', nombre: 'Cargador de pared 20 W USB-C', descripcion: 'Carga rápida', precio_venta: '14.90', costo_proveedor: '8.20', stock: 200, proveedor_ruc: '1799900021001' },
  { sku: 'CAR-002', nombre: 'Cargador inalámbrico 15 W', descripcion: 'Base de carga', precio_venta: '24.90', costo_proveedor: '15.00', stock: 60, proveedor_ruc: '1799900021001' },
  // Stock bajo: sirve para probar la validación de stock insuficiente.
  { sku: 'CAR-003', nombre: 'Cargador para auto de doble puerto', descripcion: 'USB-A + USB-C', precio_venta: '11.90', costo_proveedor: '6.50', stock: 2, proveedor_ruc: '1799900021001' },
  { sku: 'BAT-001', nombre: 'Batería externa 10 000 mAh', descripcion: 'Dos salidas USB', precio_venta: '27.50', costo_proveedor: '17.00', stock: 40, proveedor_ruc: '1799900021001' },
  { sku: 'BAT-002', nombre: 'Batería externa 20 000 mAh', descripcion: 'Carga rápida', precio_venta: '44.90', costo_proveedor: '29.50', stock: 0, proveedor_ruc: '1799900021001' },
  // Accesorios del Pacífico
  { sku: 'CAB-001', nombre: 'Cable USB-C a USB-C 1 m', descripcion: 'Trenzado', precio_venta: '6.90', costo_proveedor: '3.10', stock: 300, proveedor_ruc: '0999900038001' },
  { sku: 'CAB-002', nombre: 'Cable USB-A a Lightning 1 m', descripcion: 'Trenzado', precio_venta: '8.90', costo_proveedor: '4.40', stock: 250, proveedor_ruc: '0999900038001' },
  { sku: 'CAB-003', nombre: 'Cable HDMI 2 m', descripcion: '4K', precio_venta: '9.90', costo_proveedor: '4.90', stock: 90, proveedor_ruc: '0999900038001' },
  { sku: 'ADP-001', nombre: 'Adaptador USB-C a HDMI', descripcion: '4K a 60 Hz', precio_venta: '22.90', costo_proveedor: '13.80', stock: 25, proveedor_ruc: '0999900038001' },
  { sku: 'HUB-001', nombre: 'Hub USB-C 6 en 1', descripcion: 'HDMI, USB-A, lector de tarjetas', precio_venta: '39.90', costo_proveedor: '25.50', stock: 15, proveedor_ruc: '0999900038001' },
  // Comercial TecnoSur
  { sku: 'SOP-001', nombre: 'Soporte de escritorio para celular', descripcion: 'Ajustable', precio_venta: '9.90', costo_proveedor: '4.70', stock: 110, proveedor_ruc: '0199900048001' },
  { sku: 'SOP-002', nombre: 'Soporte magnético para auto', descripcion: 'Para rejilla de ventilación', precio_venta: '13.50', costo_proveedor: '7.20', stock: 75, proveedor_ruc: '0199900048001' },
  { sku: 'FUN-001', nombre: 'Funda protectora universal', descripcion: 'Silicona', precio_venta: '7.90', costo_proveedor: '3.30', stock: 0, proveedor_ruc: '0199900048001' },
  { sku: 'MOU-001', nombre: 'Mouse inalámbrico', descripcion: 'Receptor USB', precio_venta: '15.90', costo_proveedor: '9.40', stock: 65, proveedor_ruc: '0199900048001' },
  { sku: 'TEC-001', nombre: 'Teclado Bluetooth compacto', descripcion: 'Distribución en español', precio_venta: '32.90', costo_proveedor: '21.00', stock: 22, proveedor_ruc: '0199900048001' },
  // Productos tomados del sitio positronics.com.ec (una categoría cada uno). Precios de venta del sitio;
  // costos, stock y proveedor son inventados para el prototipo.
  // Categoría: Celulares
  { sku: 'CEL-001', nombre: 'Teléfono Xiaomi Note 17 Pro 5G 6+256GB negro', descripcion: 'Celulares', precio_venta: '485.99', costo_proveedor: '410.00', stock: 12, proveedor_ruc: '1799900013001' },
  // Categoría: Audio
  { sku: 'AUD-003', nombre: 'Audífonos Xiaomi Redmi Buds 8 Lite blanco', descripcion: 'Audio', precio_venta: '33.99', costo_proveedor: '24.50', stock: 45, proveedor_ruc: '1799900013001' },
  // Categoría: Electrodomésticos
  { sku: 'ELE-001', nombre: 'Freidora de aire Xiaomi Dual Zone 12 L negro', descripcion: 'Electrodomésticos', precio_venta: '257.99', costo_proveedor: '205.00', stock: 8, proveedor_ruc: '1799900021001' },
  // Categoría: Bicicletas
  { sku: 'BIC-001', nombre: 'Bicicleta aro 26 aluminio azul Maxspeed MAXSP005A', descripcion: 'Bicicletas', precio_venta: '219.99', costo_proveedor: '168.00', stock: 6, proveedor_ruc: '0999900038001' },
  // Categoría: Hogar y Lifestyles
  { sku: 'HOG-001', nombre: 'Termo Cubitt 24 oz', descripcion: 'Hogar y Lifestyles', precio_venta: '25.00', costo_proveedor: '15.50', stock: 80, proveedor_ruc: '0199900048001' },
]

/** Posi Box preestablecidas: contenido y precio fijos; máximo 4 unidades cada una. */
export const POSI_BOX: {
  codigo: string
  nombre: string
  precio_venta: string
  items: { sku: string; cantidad: number }[]
}[] = [
  {
    // 4 unidades, un producto repetido, productos de dos proveedores.
    codigo: 'PB-001',
    nombre: 'Posi Box Carga Total',
    precio_venta: '49.90',
    items: [
      { sku: 'CAR-001', cantidad: 1 },
      { sku: 'CAB-001', cantidad: 2 },
      { sku: 'BAT-001', cantidad: 1 },
    ],
  },
  {
    // 3 unidades: queda espacio para una más.
    codigo: 'PB-002',
    nombre: 'Posi Box Audio',
    precio_venta: '69.90',
    items: [
      { sku: 'AUD-001', cantidad: 1 },
      { sku: 'PAR-001', cantidad: 1 },
      { sku: 'CAB-001', cantidad: 1 },
    ],
  },
  {
    codigo: 'PB-003',
    nombre: 'Posi Box Oficina',
    precio_venta: '89.90',
    items: [
      { sku: 'MOU-001', cantidad: 1 },
      { sku: 'TEC-001', cantidad: 1 },
      { sku: 'HUB-001', cantidad: 1 },
      { sku: 'SOP-001', cantidad: 1 },
    ],
  },
]

export const CLIENTES: {
  tipo_identificacion: 'RUC' | 'CEDULA'
  identificacion: string
  razon_social: string
  direccion: string
  ciudad: string
  email: string
  telefono: string
  descuento_porcentaje: string
  /** Si tiene registro, el cliente queda REGISTRADO por Contabilidad. */
  registro: { tipo_cliente: string; vendedor: string; bodega: string } | null
}[] = [
  {
    // Cliente registrado con descuento previo: sirve para probar la precarga (D23).
    tipo_identificacion: 'RUC',
    identificacion: '1799900056001',
    razon_social: 'Comercial Los Andes S.A. (ejemplo)',
    direccion: 'Av. Inventada 100 y Calle Uno',
    ciudad: 'Quito',
    email: 'compras@losandes.cliente.test',
    telefono: '0220000101',
    descuento_porcentaje: '10.00',
    registro: { tipo_cliente: 'Distribuidor', vendedor: 'vendedor1', bodega: 'BOD-01' },
  },
  {
    tipo_identificacion: 'RUC',
    identificacion: '1710000041001',
    razon_social: 'Mendoza Ríos Juan Carlos (ejemplo)',
    direccion: 'Calle Imaginaria 22-10',
    ciudad: 'Quito',
    email: 'jmendoza@cliente.test',
    telefono: '0990000102',
    descuento_porcentaje: '5.00',
    registro: { tipo_cliente: 'Mayorista', vendedor: 'vendedor2', bodega: 'BOD-01' },
  },
  {
    // Cliente nuevo, aún sin revisar por Contabilidad.
    tipo_identificacion: 'CEDULA',
    identificacion: '0910000025',
    razon_social: 'Paredes Vera María Fernanda (ejemplo)',
    direccion: 'Cdla. Supuesta Mz. 4 V. 12',
    ciudad: 'Guayaquil',
    email: 'mparedes@cliente.test',
    telefono: '0990000103',
    descuento_porcentaje: '0.00',
    registro: null,
  },
]
