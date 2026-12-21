// ARCHIVO GENERADO — NO EDITAR A MANO.
// Sale de la estructura real de la base de datos. Después de agregar o cambiar
// una migración ejecuta: pnpm db:migrate && pnpm db:docs

import type { ColumnType } from 'kysely'

/** Columna con valor por defecto: opcional al insertar. */
export type ConDefecto<T> =
  T extends ColumnType<infer S, infer I, infer U>
    ? ColumnType<S, I | undefined, U>
    : ColumnType<T, T | undefined, T>

/** NUMERIC: se lee como texto (sin pasar por float); se puede escribir como texto o número. */
export type Numerico = ColumnType<string, string | number, string | number>

/** TIMESTAMPTZ: se lee como Date. */
export type Marca = ColumnType<Date, Date | string, Date | string>

export type ValorJson =
  | null
  | boolean
  | number
  | string
  | ValorJson[]
  | { [clave: string]: ValorJson }

/** JSONB: se lee ya convertido; se escribe como texto JSON (JSON.stringify). */
export type Json = ColumnType<ValorJson, string, string>

/** Contenido de cada Posi Box preestablecida. La suma de cantidades no puede pasar de 4 (D6). */
export interface CatalogoPosiBoxPreestablecidaItems {
  posi_box_id: number
  producto_id: number
  /** Unidades de ese producto dentro de la box (los repetidos cuentan por unidad). */
  cantidad: number
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Posi Box definidas en el catálogo con contenido y precio fijos (D7, D22). */
export interface CatalogoPosiBoxPreestablecidas {
  id: ConDefecto<number>
  codigo: string
  nombre: string
  /** Precio fijo de la box completa, CON IVA incluido. */
  precio_venta: Numerico
  activo: ConDefecto<boolean>
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Productos vendibles. Cada producto tiene un solo proveedor (D3). */
export interface CatalogoProductos {
  id: ConDefecto<number>
  sku: string
  nombre: string
  descripcion: string | null
  /** Precio de venta unitario CON IVA incluido (D4). No editable por el vendedor. */
  precio_venta: Numerico
  /** Valor acordado con el proveedor, CON IVA incluido (D17, D31). Distinto del precio de venta. */
  costo_proveedor: Numerico
  /** Unidades disponibles. Con stock <= 0 el producto no aparece en el buscador (D9). El ERP no lo reserva ni descuenta. */
  stock: ConDefecto<number>
  /** Proveedor único del producto (D3). */
  proveedor_id: number
  imagen_url: string | null
  activo: ConDefecto<boolean>
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Proveedores. No son usuarios: reciben la orden por correo y envían su factura por correo. */
export interface CatalogoProveedores {
  id: ConDefecto<number>
  /** RUC de 13 dígitos; identifica al emisor de las facturas de proveedor. */
  ruc: string
  razon_social: string
  /** Correo al que se envía la orden de pedido con sus productos (D26). */
  email_pedidos: string
  /** Correo desde el que el proveedor envía sus facturas (informativo). */
  email_facturacion: string | null
  telefono: string | null
  activo: ConDefecto<boolean>
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Decisiones de Finanzas sobre el despacho (D34). Aprueba a su criterio, sin importar el saldo. created_at = fecha de la decisión. */
export interface ErpAprobacionesDespacho {
  id: ConDefecto<number>
  orden_id: number
  /** Usuario de Finanzas que decidió. */
  usuario_id: number
  /** APROBADO o RECHAZADO (el rechazo exige comentario). */
  decision: 'APROBADO' | 'RECHAZADO'
  comentario: string | null
  /** Saldo pendiente en el momento de decidir. Solo informativo: no bloquea la aprobación. */
  saldo_pendiente_al_aprobar: Numerico
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Archivos guardados en disco: PDF de órdenes, comprobantes de pago, XML y PDF de facturas. */
export interface ErpArchivos {
  id: ConDefecto<number>
  nombre_original: string
  mime: string
  tamano: number
  /** Huella del contenido (hex). Única: el mismo archivo no se guarda dos veces. */
  sha256: string
  /** Ruta relativa en el almacenamiento, con nombre aleatorio (nunca el nombre original). */
  ruta_almacenamiento: string
  /** Usuario que lo subió; NULL si lo generó el sistema (PDF, adjuntos del correo). */
  creado_por: number | null
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Bitácora de cambios de estado y ediciones; alimenta el historial. Solo inserción (sin updated_at). */
export interface ErpAuditoria {
  id: ConDefecto<number>
  /** Quién hizo el cambio; NULL si fue un proceso del sistema (p. ej. lector de correo). */
  usuario_id: number | null
  /** Tabla o entidad afectada, p. ej. ordenes_pedido. */
  entidad: string
  entidad_id: number | null
  /** Acción realizada, p. ej. CREAR, EDITAR, CAMBIO_ESTADO. */
  accion: string
  datos_antes: Json | null
  datos_despues: Json | null
  created_at: ConDefecto<Marca>
}

/** Bodegas de despacho. Una es la bodega por defecto; se pueden agregar más. */
export interface ErpBodegas {
  id: ConDefecto<number>
  codigo: string
  nombre: string
  direccion: string | null
  /** Bodega que se precarga al registrar al cliente. Solo una puede ser TRUE. */
  es_default: ConDefecto<boolean>
  /** Usuario encargado: recibe notificación y correo cuando Finanzas aprueba un despacho (D13). */
  encargado_usuario_id: number | null
  activo: ConDefecto<boolean>
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Clientes. El vendedor los crea en PRE_REGISTRO al cotizar; Contabilidad los pasa a REGISTRADO. */
export interface ErpClientes {
  id: ConDefecto<number>
  tipo_identificacion: 'RUC' | 'CEDULA'
  identificacion: string
  /** Razón social (RUC) o nombres y apellidos (cédula). */
  razon_social: string
  direccion: string | null
  ciudad: string | null
  /** Obligatorio: el SRI normalmente no lo devuelve y el vendedor debe ingresarlo (D8). */
  email: string
  telefono: string | null
  /** % de descuento de su última cotización aprobada; se precarga en las siguientes (D23). */
  descuento_porcentaje: ConDefecto<Numerico>
  tipo_cliente_id: number | null
  /** Vendedor asignado. Se precarga con el de la sesión; solo Contabilidad/Admin lo cambian. */
  vendedor_id: number | null
  bodega_id: number | null
  /** PRE_REGISTRO (creado por el vendedor) o REGISTRADO (revisado por Contabilidad). */
  estado: ConDefecto<'PRE_REGISTRO' | 'REGISTRADO'>
  /** Respuesta original de la consulta al SRI, tal como llegó. */
  sri_raw: Json | null
  /** TRUE si el vendedor corrigió lo que devolvió el SRI (D8). */
  datos_corregidos: ConDefecto<boolean>
  /** Usuario de Contabilidad que registró al cliente. */
  registrado_por: number | null
  registrado_en: Marca | null
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
  /** Persona de contacto. Se precarga con el representante legal que informa el SRI; el vendedor puede cambiarla. */
  contacto: string | null
}

/** Correos leídos del buzón de facturas (IMAP). */
export interface ErpCorreosEntrantes {
  id: ConDefecto<number>
  /** Message-ID del correo. Único: evita procesar dos veces el mismo correo. */
  message_id: string
  remitente: string
  asunto: string | null
  recibido_en: Marca
  /** TRUE cuando ya se extrajeron sus adjuntos. */
  procesado: ConDefecto<boolean>
  /** Motivo si no se pudo procesar (p. ej. sin XML adjunto). */
  error: string | null
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Cola y bitácora de correos enviados por orden. Un fallo de envío no revierte la orden: queda en ERROR y se puede reenviar. */
export interface ErpCorreosSalientes {
  id: ConDefecto<number>
  /** ORDEN_CLIENTE, ORDEN_PROVEEDOR (uno por proveedor), ORDEN_VENDEDOR (respaldo) o AVISO_BODEGA. */
  tipo: 'ORDEN_CLIENTE' | 'ORDEN_PROVEEDOR' | 'ORDEN_VENDEDOR' | 'AVISO_BODEGA'
  orden_id: number
  /** Referencia lógica a catalogo.proveedores; solo en ORDEN_PROVEEDOR. */
  proveedor_id: number | null
  destinatario: string
  asunto: string
  /** PDF adjunto (D12). AVISO_BODEGA puede no llevar adjunto. */
  archivo_adjunto_id: number | null
  estado: ConDefecto<'PENDIENTE' | 'ENVIADO' | 'ERROR'>
  /** Número de intentos de envío realizados. */
  intentos: ConDefecto<number>
  error: string | null
  enviado_en: Marca | null
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Posi Box incluidas en una cotización. Cada box es una línea de la cotización. */
export interface ErpCotizacionBoxes {
  id: ConDefecto<number>
  cotizacion_id: number
  /** PREESTABLECIDA (contenido y precio fijos) o PERSONALIZADA (precio escrito por el vendedor). */
  tipo: 'PREESTABLECIDA' | 'PERSONALIZADA'
  /** Referencia lógica a catalogo.posi_box_preestablecidas: la preestablecida elegida, o de la que salió una personalizada (D22). */
  posi_box_origen_id: number | null
  nombre: string
  /** Número de boxes iguales (D6). */
  cantidad: ConDefecto<number>
  /** Precio por box completa, CON IVA (D25). Editable solo si es PERSONALIZADA. */
  precio_unitario: Numerico
  /** Suma de los precios de venta de sus productos; solo referencia para el vendedor. */
  precio_referencia: Numerico
  /** precio_unitario × cantidad. */
  total_linea: Numerico
  /** redondear(total_linea × descuento % / 100, 2). */
  descuento_linea: Numerico
  /** redondear((total_linea − descuento_linea) / (1 + IVA), 2). */
  base_linea: Numerico
  /** (total_linea − descuento_linea) − base_linea. */
  iva_linea: Numerico
  /** Orden de la box dentro de la cotización. */
  posicion: ConDefecto<number>
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Productos de la cotización: individuales (box_id NULL) o contenido de una Posi Box. */
export interface ErpCotizacionItems {
  id: ConDefecto<number>
  cotizacion_id: number
  /** NULL = producto individual (es una línea). Con valor = va dentro de esa Posi Box. */
  box_id: number | null
  /** Referencia lógica a catalogo.productos. */
  producto_id: number
  /** Snapshot del SKU. */
  sku: string
  /** Snapshot del nombre del producto. */
  nombre: string
  /** Referencia lógica a catalogo.proveedores. */
  proveedor_id: number
  /** Snapshot del RUC del proveedor. */
  proveedor_ruc: string
  /** Snapshot de la razón social del proveedor. */
  proveedor_nombre: string
  /** Snapshot del correo de pedidos del proveedor. */
  proveedor_email: string
  /** Unidades. Dentro de una box, unidades por cada box (máx. 4 en total por box). */
  cantidad: number
  /** Snapshot del precio de venta CON IVA. */
  precio_unitario: Numerico
  /** Snapshot del costo acordado con el proveedor, CON IVA (D17). */
  costo_unitario: Numerico
  /** Solo individuales: precio_unitario × cantidad. */
  total_linea: Numerico | null
  /** Solo individuales: redondear(total_linea × descuento % / 100, 2). */
  descuento_linea: Numerico | null
  /** Solo individuales: valor sin IVA de la línea. */
  base_linea: Numerico | null
  /** Solo individuales: IVA de la línea. */
  iva_linea: Numerico | null
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
  /** Descripción del catálogo al guardar la cotización (snapshot). */
  descripcion: string | null
  /** Dirección de la imagen del catálogo al guardar la cotización (snapshot). */
  imagen_url: string | null
}

/** Cotización del vendedor. Editable solo en COT_BORRADOR; al aprobarse genera una orden de pedido. */
export interface ErpCotizaciones {
  id: ConDefecto<number>
  /** Número COT-AAAA-NNNNNN (erp.siguiente_numero). */
  numero: string
  cliente_id: number
  /** Vendedor de la sesión que la creó. Un vendedor solo ve las suyas (D21). */
  vendedor_id: number
  /** COT_BORRADOR → COT_APROBADA | COT_ANULADA. */
  estado: ConDefecto<'COT_BORRADOR' | 'COT_APROBADA' | 'COT_ANULADA'>
  /** Descuento en % aplicado a todas las líneas (D5). Se precarga del cliente (D23). */
  descuento_porcentaje: ConDefecto<Numerico>
  /** Suma de total_linea de todas las líneas (precios con IVA, antes de descuento). */
  total_productos: ConDefecto<Numerico>
  /** Suma de descuento_linea. */
  descuento_total: ConDefecto<Numerico>
  /** Suma de base_linea (valor sin IVA). */
  base_imponible: ConDefecto<Numerico>
  /** IVA vigente al crearla (copia del parámetro IVA_PORCENTAJE). */
  iva_porcentaje: Numerico
  /** Suma de iva_linea (redondeo por línea, D24). */
  iva_total: ConDefecto<Numerico>
  /** total_productos − descuento_total = base_imponible + iva_total. */
  total_pagar: ConDefecto<Numerico>
  observacion: string | null
  aprobada_en: Marca | null
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
  /** Días de validez de la proforma, contados desde su fecha de emisión. */
  vigencia_dias: number | null
  /** Forma de pago que PROPONE el vendedor. La definitiva la aprueba Contabilidad (`ordenes_pedido.condicion_pago`, D28). */
  forma_pago: 'CONTADO' | 'CREDITO' | null
  /** Meses de crédito propuestos; solo con forma_pago = CREDITO. */
  credito_meses: number | null
  /** Medio de pago informado al cliente. Es informativo: el real se registra en cada pago. */
  medio_pago: 'TRANSFERENCIA' | 'TARJETA' | 'EFECTIVO' | 'OTRO' | null
  /** Plazo de entrega ofrecido al cliente, en texto libre. */
  plazo_entrega: string | null
}

/** Despacho de la orden por Bodega, con guía y transportista (D19). Uno por orden. */
export interface ErpDespachos {
  id: ConDefecto<number>
  orden_id: number
  bodega_id: number
  /** Usuario de Bodega que despachó. */
  usuario_id: number
  transportista: string
  numero_guia: string
  despachado_en: ConDefecto<Marca>
  observacion: string | null
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Líneas de la factura del proveedor leídas del XML, con su comparación contra el costo acordado. */
export interface ErpFacturaProveedorDetalles {
  id: ConDefecto<number>
  factura_id: number
  /** Código principal del producto en el XML; se compara con el SKU. */
  codigo: string | null
  descripcion: string
  /** Cantidad facturada. El XML del SRI admite hasta 6 decimales. */
  cantidad: Numerico
  /** Precio unitario SIN impuestos del XML (hasta 6 decimales). */
  precio_unitario: Numerico
  descuento: ConDefecto<Numerico>
  /** Precio total sin impuestos de la línea. */
  subtotal: Numerico
  /** Referencia lógica a catalogo.productos, si el código se reconoce. */
  producto_id: number | null
  /** Costo acordado de la línea llevado a base sin IVA (costo / 1.15 × cantidad). */
  costo_esperado: Numerico | null
  /** subtotal − costo_esperado. */
  diferencia: Numerico | null
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Facturas electrónicas de proveedor (XML + PDF), extraídas del correo o subidas a mano, y su conciliación contra la orden. */
export interface ErpFacturasProveedor {
  id: ConDefecto<number>
  /** Referencia lógica a catalogo.proveedores, resuelta por el RUC del emisor. NULL si el RUC no está en el catálogo. */
  proveedor_id: number | null
  /** RUC del emisor leído del XML. */
  proveedor_ruc: string
  /** Orden de pedido a la que corresponde; NULL mientras está sin asociar. */
  orden_id: number | null
  /** Número de la factura: establecimiento-punto de emisión-secuencial. */
  numero_factura: string
  /** Clave de acceso del SRI (49 dígitos). Única: evita cargar dos veces la misma factura. */
  clave_acceso: string
  fecha_emision: string
  /** Total sin impuestos del XML. */
  subtotal: Numerico
  iva: Numerico
  /** Importe total de la factura (con IVA). */
  total: Numerico
  /** Σ costo acordado × cantidad de los productos de ese proveedor en la orden (con IVA). */
  total_esperado: Numerico | null
  /** total − total_esperado. */
  diferencia: Numerico | null
  /** XML de la factura: de aquí se leen los valores (D18). */
  archivo_xml_id: number
  /** PDF (RIDE): respaldo visual para la revisión. */
  archivo_pdf_id: number | null
  correo_entrante_id: number | null
  /** CORREO (leída del buzón) o MANUAL (subida desde la app). */
  origen: 'CORREO' | 'MANUAL'
  /** De dónde salió el N.º de orden: INFO_ADICIONAL, PDF, ASUNTO o MANUAL (D16). */
  fuente_n_orden: 'INFO_ADICIONAL' | 'PDF' | 'ASUNTO' | 'MANUAL' | null
  /** Campos de "Información adicional" del XML, tal como vinieron. */
  info_adicional: Json | null
  /** RECIBIDA → ASOCIADA | SIN_ASOCIAR → CONFORME | OBSERVADA. */
  estado: ConDefecto<'RECIBIDA' | 'ASOCIADA' | 'SIN_ASOCIAR' | 'CONFORME' | 'OBSERVADA'>
  /** Usuario de Contabilidad que la marcó CONFORME u OBSERVADA. */
  revisado_por: number | null
  revisado_en: Marca | null
  observacion: string | null
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Formas de pago que Finanzas elige al registrar un pago (D15). */
export interface ErpFormasPago {
  id: ConDefecto<number>
  nombre: string
  activo: ConDefecto<boolean>
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Avisos dentro de la app (campana), p. ej. al encargado de bodega cuando se aprueba un despacho (D13). */
export interface ErpNotificaciones {
  id: ConDefecto<number>
  usuario_id: number
  /** Clase de aviso, p. ej. DESPACHO_APROBADO. */
  tipo: string
  titulo: string
  mensaje: string
  /** Entidad a la que lleva el aviso, p. ej. ordenes_pedido. */
  entidad: string | null
  /** Id de esa entidad. */
  entidad_id: number | null
  leida: ConDefecto<boolean>
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Copia inmutable de cotizacion_boxes al aprobar la cotización. */
export interface ErpOrdenBoxes {
  id: ConDefecto<number>
  orden_id: number
  tipo: 'PREESTABLECIDA' | 'PERSONALIZADA'
  /** Referencia lógica a catalogo.posi_box_preestablecidas. */
  posi_box_origen_id: number | null
  nombre: string
  cantidad: number
  precio_unitario: Numerico
  precio_referencia: Numerico
  total_linea: Numerico
  descuento_linea: Numerico
  base_linea: Numerico
  iva_linea: Numerico
  posicion: ConDefecto<number>
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Copia inmutable de cotizacion_items al aprobar. Fuente de los PDF, del empaque y de la conciliación de facturas. */
export interface ErpOrdenItems {
  id: ConDefecto<number>
  orden_id: number
  /** NULL = producto individual. Con valor = va dentro de esa Posi Box de la orden. */
  box_id: number | null
  /** Referencia lógica a catalogo.productos. */
  producto_id: number
  sku: string
  nombre: string
  /** Referencia lógica a catalogo.proveedores. */
  proveedor_id: number
  proveedor_ruc: string
  proveedor_nombre: string
  proveedor_email: string
  cantidad: number
  precio_unitario: Numerico
  /** Costo acordado CON IVA copiado al aprobar; contra él se concilia la factura del proveedor. */
  costo_unitario: Numerico
  total_linea: Numerico | null
  descuento_linea: Numerico | null
  base_linea: Numerico | null
  iva_linea: Numerico | null
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Partes en que se paga una orden POR_PARTES (D28, D32). Las define Contabilidad; la suma debe igualar el total de la orden (lo valida el servicio). */
export interface ErpOrdenPartesPago {
  id: ConDefecto<number>
  orden_id: number
  /** Número de la parte: 1, 2, 3… */
  numero_parte: number
  monto: Numerico
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Una fila por proveedor de la orden: su PDF propio y el total que se espera que facture (D26, D27). */
export interface ErpOrdenProveedorDocumentos {
  id: ConDefecto<number>
  orden_id: number
  /** Referencia lógica a catalogo.proveedores. */
  proveedor_id: number
  /** PDF solo con los productos de ese proveedor y el costo acordado (sin precios de venta). */
  archivo_pdf_id: number | null
  /** Σ costo_unitario × cantidad total de sus productos, CON IVA; base de la conciliación. */
  total_costo_esperado: Numerico
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Orden de pedido: cotización aprobada. Sus líneas son una copia inmutable de la cotización. */
export interface ErpOrdenesPedido {
  id: ConDefecto<number>
  /** Número OP-AAAA-NNNNNN; el proveedor lo cita en "Información adicional" de su factura (D16). */
  numero: string
  /** Cotización de origen (una orden por cotización). */
  cotizacion_id: number
  cliente_id: number
  /** Vendedor de la orden; Contabilidad puede cambiarlo al registrar al cliente. */
  vendedor_id: number
  /** Bodega que despacha; la asigna Contabilidad (se precarga la bodega por defecto). */
  bodega_id: number | null
  /** OP_ENVIADA → OP_CLIENTE_REGISTRADO → OP_DESPACHO_APROBADO | OP_DESPACHO_RECHAZADO → OP_DESPACHADA. */
  estado: ConDefecto<'OP_ENVIADA' | 'OP_CLIENTE_REGISTRADO' | 'OP_DESPACHO_APROBADO' | 'OP_DESPACHO_RECHAZADO' | 'OP_DESPACHADA'>
  descuento_porcentaje: Numerico
  total_productos: Numerico
  descuento_total: Numerico
  base_imponible: Numerico
  iva_porcentaje: Numerico
  iva_total: Numerico
  /** Total de la orden, copiado de la cotización al aprobar. */
  total_pagar: Numerico
  /** COMPLETO o POR_PARTES; la define Contabilidad (D28). */
  condicion_pago: 'COMPLETO' | 'POR_PARTES' | null
  /** PDF de la orden para cliente y vendedor (con precios de venta). */
  archivo_pdf_id: number | null
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Pagos recibidos, registrados por Finanzas con forma de pago, referencia y comprobante (D15). Se pueden registrar incluso después del despacho. */
export interface ErpPagos {
  id: ConDefecto<number>
  orden_id: number
  /** Parte que cubre el pago; NULL si la orden es de pago COMPLETO. */
  parte_pago_id: number | null
  forma_pago_id: number
  /** Número de transferencia, depósito, voucher, etc. */
  referencia: string
  /** Comprobante adjunto (PDF o imagen). Obligatorio. */
  comprobante_archivo_id: number
  monto: Numerico
  /** Usuario de Finanzas que registró el pago. */
  registrado_por: number
  registrado_en: ConDefecto<Marca>
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Parámetros de negocio configurables, p. ej. IVA_PORCENTAJE = 15. */
export interface ErpParametros {
  clave: string
  valor: string
  descripcion: string | null
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Permisos atómicos que la API verifica (matriz de PLAN §2). */
export interface ErpPermisos {
  id: ConDefecto<number>
  /** Código estable usado por la API, p. ej. despacho.aprobar. */
  codigo: string
  descripcion: string
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Plantilla (asunto y cuerpo) por tipo de correo. Provisionales hasta recibir los formatos definitivos. */
export interface ErpPlantillasCorreo {
  id: ConDefecto<number>
  tipo: 'ORDEN_CLIENTE' | 'ORDEN_PROVEEDOR' | 'ORDEN_VENDEDOR' | 'AVISO_BODEGA'
  asunto: string
  cuerpo_html: string
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Revisión de Contabilidad al registrar al cliente de una orden. created_at = fecha de la revisión. */
export interface ErpRevisionesContables {
  id: ConDefecto<number>
  orden_id: number
  /** Usuario de Contabilidad que revisó. */
  usuario_id: number
  observacion: string | null
  /** Vendedor antes del cambio (NULL si no se cambió). */
  vendedor_anterior_id: number | null
  /** Vendedor asignado por Contabilidad (NULL si no se cambió). */
  vendedor_nuevo_id: number | null
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Permisos que otorga cada rol. */
export interface ErpRolPermisos {
  rol_id: number
  permiso_id: number
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Roles del sistema (D20): Admin, Vendedor, Contabilidad, Finanzas y Bodega. */
export interface ErpRoles {
  id: ConDefecto<number>
  codigo: 'ADMIN' | 'VENDEDOR' | 'CONTABILIDAD' | 'FINANZAS' | 'BODEGA'
  nombre: string
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Último número emitido por tipo de documento y año (COT = cotización, OP = orden de pedido). */
export interface ErpSecuencias {
  codigo: 'COT' | 'OP'
  anio: number
  ultimo_valor: ConDefecto<number>
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Sesiones activas (refresh tokens). Permite revocar sesiones. */
export interface ErpSesiones {
  id: ConDefecto<number>
  usuario_id: number
  /** Hash del refresh token; el token en claro nunca se guarda. */
  refresh_token_hash: string
  expira_en: Marca
  ip: string | null
  user_agent: string | null
  revocada: ConDefecto<boolean>
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Tipos de cliente que Contabilidad asigna al registrar al cliente. */
export interface ErpTiposCliente {
  id: ConDefecto<number>
  nombre: string
  activo: ConDefecto<boolean>
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Roles de cada usuario. Sus permisos son la unión de los permisos de todos sus roles (D20). */
export interface ErpUsuarioRoles {
  usuario_id: number
  rol_id: number
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
}

/** Usuarios internos del ERP. Un usuario puede tener varios roles (D20). */
export interface ErpUsuarios {
  id: ConDefecto<number>
  username: string
  /** Obligatorio: se usa para los avisos por correo (p. ej. al encargado de bodega, D13). */
  email: string
  nombre: string
  /** Hash Argon2id. La contraseña nunca se guarda en texto plano. */
  password_hash: string
  activo: ConDefecto<boolean>
  /** Intentos de login fallidos consecutivos; base del bloqueo tras N intentos. */
  intentos_fallidos: ConDefecto<number>
  ultimo_login: Marca | null
  created_at: ConDefecto<Marca>
  updated_at: ConDefecto<Marca>
  /** Teléfono que sale en la proforma cuando el usuario es el vendedor. */
  telefono: string | null
}

export interface Database {
  'catalogo.posi_box_preestablecida_items': CatalogoPosiBoxPreestablecidaItems
  'catalogo.posi_box_preestablecidas': CatalogoPosiBoxPreestablecidas
  'catalogo.productos': CatalogoProductos
  'catalogo.proveedores': CatalogoProveedores
  'erp.aprobaciones_despacho': ErpAprobacionesDespacho
  'erp.archivos': ErpArchivos
  'erp.auditoria': ErpAuditoria
  'erp.bodegas': ErpBodegas
  'erp.clientes': ErpClientes
  'erp.correos_entrantes': ErpCorreosEntrantes
  'erp.correos_salientes': ErpCorreosSalientes
  'erp.cotizacion_boxes': ErpCotizacionBoxes
  'erp.cotizacion_items': ErpCotizacionItems
  'erp.cotizaciones': ErpCotizaciones
  'erp.despachos': ErpDespachos
  'erp.factura_proveedor_detalles': ErpFacturaProveedorDetalles
  'erp.facturas_proveedor': ErpFacturasProveedor
  'erp.formas_pago': ErpFormasPago
  'erp.notificaciones': ErpNotificaciones
  'erp.orden_boxes': ErpOrdenBoxes
  'erp.orden_items': ErpOrdenItems
  'erp.orden_partes_pago': ErpOrdenPartesPago
  'erp.orden_proveedor_documentos': ErpOrdenProveedorDocumentos
  'erp.ordenes_pedido': ErpOrdenesPedido
  'erp.pagos': ErpPagos
  'erp.parametros': ErpParametros
  'erp.permisos': ErpPermisos
  'erp.plantillas_correo': ErpPlantillasCorreo
  'erp.revisiones_contables': ErpRevisionesContables
  'erp.rol_permisos': ErpRolPermisos
  'erp.roles': ErpRoles
  'erp.secuencias': ErpSecuencias
  'erp.sesiones': ErpSesiones
  'erp.tipos_cliente': ErpTiposCliente
  'erp.usuario_roles': ErpUsuarioRoles
  'erp.usuarios': ErpUsuarios
}
