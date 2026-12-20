// Los códigos de rol y de permiso se definen UNA vez, en la API (matriz de PLAN §2).
// Aquí solo se importan como tipos: no llega nada del back-end al paquete del navegador.
import type { CodigoPermiso, CodigoRol } from '../../../erp_api/src/seeds/datos.ts'

export type { CodigoPermiso, CodigoRol }

/** Usuario de la sesión, tal como lo devuelve `GET /api/auth/yo`. */
export interface Usuario {
  id: number
  username: string
  nombre: string
  email: string
  roles: CodigoRol[]
  /** Unión de los permisos de todos sus roles. */
  permisos: CodigoPermiso[]
}

export interface Rol {
  codigo: CodigoRol
  nombre: string
}

/** Usuario en la pantalla de administración. */
export interface UsuarioAdmin {
  id: number
  username: string
  nombre: string
  email: string
  activo: boolean
  roles: CodigoRol[]
  bloqueado: boolean
  intentosFallidos: number
  ultimoLogin: string | null
  creadoEn: string
}

/** Cabecera de una cotización o de una orden de pedido en los listados. */
export interface ResumenDocumento {
  id: number
  numero: string
  estado: string
  /** Total calculado por la API; aquí solo se muestra. */
  totalPagar: string
  creadaEn: string
  cliente: { id: number; identificacion: string; nombre: string }
  vendedor: { id: number; nombre: string }
}

// ── Catálogo (lo que ve quien cotiza: sin costos de proveedor) ───────────────
export interface ProductoCatalogo {
  id: number
  sku: string
  nombre: string
  descripcion: string | null
  /** Precio con IVA; no es editable. */
  precioVenta: string
  stock: number
}

export interface PosiBoxCatalogo {
  id: number
  codigo: string
  nombre: string
  /** Precio fijo de la box completa, con IVA. */
  precioVenta: string
  /** `false` si a algún producto le falta stock. */
  disponible: boolean
  items: (ProductoCatalogo & { cantidad: number })[]
}

// ── Cliente ──────────────────────────────────────────────────────────────────
/** Respuesta de "Consultar SRI". El correo casi nunca viene. */
export interface Contribuyente {
  tipoIdentificacion: 'RUC' | 'CEDULA'
  identificacion: string
  razonSocial: string
  direccion: string | null
  ciudad: string | null
  email: string | null
}

/** Cliente que ya existe en el ERP. */
export interface ClienteEncontrado {
  id: number
  tipoIdentificacion: 'RUC' | 'CEDULA'
  identificacion: string
  razonSocial: string
  direccion: string | null
  ciudad: string | null
  email: string
  telefono: string | null
  estado: 'PRE_REGISTRO' | 'REGISTRADO'
  /** % de su última cotización aprobada. */
  descuentoPorcentaje: string
}

// ── Líneas e importes (siempre calculados por la API) ────────────────────────
export interface ImportesLinea {
  totalLinea: string
  descuentoLinea: string
  baseLinea: string
  ivaLinea: string
}

export interface ContenidoLinea {
  productoId: number
  sku: string
  nombre: string
  cantidad: number
  precioUnitario: string
  /** Solo en la vista previa. */
  stock?: number
}

export type LineaItem = ContenidoLinea & ImportesLinea

export type TipoBox = 'PREESTABLECIDA' | 'PERSONALIZADA'

export interface LineaBox extends ImportesLinea {
  tipo: TipoBox
  posiBoxOrigenId: number | null
  nombre: string
  /** N.º de boxes iguales. */
  cantidad: number
  /** Precio por box completa. */
  precioUnitario: string
  /** Suma de los precios de sus productos. */
  precioReferencia: string
  items: ContenidoLinea[]
}

export interface Totales {
  totalProductos: string
  descuentoTotal: string
  baseImponible: string
  ivaTotal: string
  totalPagar: string
}

export interface Faltante {
  productoId: number
  sku: string
  nombre: string
  pedido: number
  disponible: number
}

/** Vista previa de una cotización (`POST /cotizaciones/calcular`): no está guardada. */
export interface Calculo {
  descuentoPorcentaje: string
  ivaPorcentaje: string
  items: LineaItem[]
  boxes: LineaBox[]
  totales: Totales
  faltantes: Faltante[]
}

export interface ClienteDocumento {
  id: number
  tipoIdentificacion: 'RUC' | 'CEDULA'
  identificacion: string
  nombre: string
  direccion: string | null
  ciudad: string | null
  email: string
  telefono: string | null
  estado: 'PRE_REGISTRO' | 'REGISTRADO'
}

/** Cotización u orden de pedido con sus líneas. */
export interface DetalleDocumento extends ResumenDocumento {
  cliente: ClienteDocumento
  observacion: string | null
  descuentoPorcentaje: string
  ivaPorcentaje: string
  items: LineaItem[]
  boxes: LineaBox[]
  totales: Totales
}

export interface DetalleCotizacion extends DetalleDocumento {
  aprobadaEn: string | null
  /** Orden de pedido que generó al aprobarse. */
  orden: { id: number; numero: string } | null
  /** Lo que este usuario puede hacer; la API lo vuelve a comprobar. */
  puedeEditar: boolean
  puedeAprobar: boolean
}

export type CondicionPago = 'COMPLETO' | 'POR_PARTES'

/** Lo que definió Contabilidad al registrar al cliente de una orden (Fase 6). */
export interface RegistroOrden {
  tipoCliente: string | null
  bodega: { id: number; codigo: string; nombre: string }
  condicionPago: CondicionPago
  /** Solo en un pago por partes; la suma es el total de la orden. */
  partes: { numero: number; monto: string }[]
  registradoPor: string | null
  registradoEn: string | null
  observacion: string | null
  /** Si Contabilidad cambió el vendedor de la orden, quién era antes. */
  vendedorAnterior: string | null
}

/** Cómo va el pago de una orden. Lo calcula la API. */
export type EstadoPago = 'SIN_PAGOS' | 'PARCIAL' | 'PAGADO'

/** Una decisión de Finanzas sobre el despacho de una orden (Fase 7). */
export interface DecisionDespacho {
  id: number
  decision: 'APROBADO' | 'RECHAZADO'
  comentario: string | null
  /** Lo que faltaba por cobrar cuando Finanzas decidió. Solo informativo. */
  saldoPendiente: string
  por: string
  en: string
}

/** Pagos y despacho de una orden, tal como los ve cualquiera que pueda verla. */
export interface ResumenFinanzas {
  totalPagado: string
  saldoPendiente: string
  estadoPago: EstadoPago
  /** Última decisión de Finanzas; `null` si todavía no decide. */
  despacho: DecisionDespacho | null
}

/** El despacho de una orden (Fase 8): lo registra Bodega con transportista y número de guía. */
export interface DespachoRegistrado {
  id: number
  transportista: string
  numeroGuia: string
  observacion: string | null
  /** Bodega de la que salió el pedido. */
  bodega: { id: number; codigo: string; nombre: string }
  por: string
  en: string
}

export interface DetalleOrden extends DetalleDocumento {
  /** `visible`: si este usuario puede abrir la cotización de origen. */
  cotizacion: { id: number; numero: string; visible: boolean }
  /** `null` mientras Contabilidad no registra al cliente. */
  registro: RegistroOrden | null
  /** `null` mientras Contabilidad no registra al cliente. */
  finanzas: ResumenFinanzas | null
  /** `null` mientras Bodega no despacha la orden. */
  despacho: DespachoRegistrado | null
  /** Lo que este usuario puede hacer; la API lo vuelve a comprobar. */
  puedeRegistrarCliente: boolean
  puedeGestionarPagos: boolean
  /** Puede abrir la orden de empaque de Bodega (despacho aprobado o ya despachada). */
  puedeVerEmpaque: boolean
  puedeDespachar: boolean
}

// ── Contabilidad: registro del cliente de una orden (Fase 6) ─────────────────
export interface Opcion {
  id: number
  nombre: string
}

export interface Bodega {
  id: number
  codigo: string
  nombre: string
  direccion: string | null
  /** La que se precarga al registrar a un cliente. */
  esDefault: boolean
  /** Quien recibe el aviso cuando hay una orden por despachar. */
  encargado: Opcion | null
}

/** Datos del contribuyente que respondió el SRI cuando se cotizó. */
export interface DatosSri {
  razonSocial: string
  direccion: string | null
  ciudad: string | null
  email: string | null
}

/** Lo que necesita la pantalla de registro (`GET /ordenes/:id/registro-cliente`). */
export interface RegistroCliente {
  orden: { id: number; numero: string; estado: string; totalPagar: string; creadaEn: string }
  cliente: {
    id: number
    tipoIdentificacion: 'RUC' | 'CEDULA'
    identificacion: string
    razonSocial: string
    direccion: string | null
    ciudad: string | null
    email: string
    telefono: string | null
    estado: 'PRE_REGISTRO' | 'REGISTRADO'
    /** El vendedor cambió algo de lo que respondió el SRI. */
    datosCorregidos: boolean
    sri: DatosSri | null
  }
  vendedor: Opcion
  /** Precargas: lo que el cliente ya tenía, o la bodega por defecto. */
  tipoClienteId: number | null
  bodegaId: number | null
  opciones: { tiposCliente: Opcion[]; bodegas: Bodega[]; vendedores: Opcion[]; encargados: Opcion[] }
  limites: { minPartes: number; maxPartes: number }
  puedeRegistrar: boolean
  puedeCambiarVendedor: boolean
  puedeAgregarBodega: boolean
}

/** Vista previa de un pago por partes (`POST /ordenes/:id/registro-cliente/partes`). */
export interface CalculoPartes {
  total: string
  suma: string
  /** Cuánto falta o sobra para llegar al total. */
  diferencia: string
  estado: 'CUADRA' | 'FALTA' | 'SOBRA'
  /** El total repartido en ese mismo número de partes iguales. */
  partesIguales: string[]
}

// ── Finanzas: pagos y aprobación del despacho (Fase 7) ───────────────────────
/** Una orden en la bandeja de Finanzas (`GET /finanzas/ordenes`). */
export interface OrdenEnFinanzas extends ResumenDocumento {
  condicionPago: CondicionPago
  totalPagado: string
  saldoPendiente: string
  estadoPago: EstadoPago
  /** POR_APROBAR: espera la decisión; RECHAZADA: se puede aprobar luego; CON_SALDO: aprobada, falta cobrar. */
  grupo: 'POR_APROBAR' | 'RECHAZADA' | 'CON_SALDO'
}

/** Una parte de un pago por partes, con lo que ya se le pagó. */
export interface ParteDePago {
  id: number
  numero: number
  monto: string
  pagado: string
  pendiente: string
  estado: 'PENDIENTE' | 'PARCIAL' | 'PAGADA'
}

export interface PagoRegistrado {
  id: number
  /** N.º del pago dentro de la orden. */
  numero: number
  /** Parte que cubre; `null` en un pago completo. */
  parte: { id: number; numero: number } | null
  formaPago: Opcion
  referencia: string
  monto: string
  /** `ruta`: ruta de la API para descargar el comprobante. */
  comprobante: { ruta: string; esPdf: boolean }
  registradoPor: string
  registradoEn: string
}

/** Lo que necesita la pantalla de pagos de una orden (`GET /ordenes/:id/finanzas`). */
export interface FinanzasOrden {
  orden: { id: number; numero: string; estado: string; totalPagar: string; creadaEn: string }
  cliente: { id: number; identificacion: string; nombre: string }
  vendedor: Opcion
  bodega: { id: number; codigo: string; nombre: string; encargado: Opcion | null } | null
  condicionPago: CondicionPago
  partes: ParteDePago[]
  pagos: PagoRegistrado[]
  totalPagado: string
  saldoPendiente: string
  estadoPago: EstadoPago
  /** De la más reciente a la más antigua. */
  decisiones: DecisionDespacho[]
  formasPago: Opcion[]
  limites: { comprobanteMaxMb: number }
  puedeRegistrarPago: boolean
  puedeAprobar: boolean
  puedeRechazar: boolean
}

/** Respuesta de aprobar el despacho: a quién se avisó en Bodega. */
export interface AprobacionDespacho {
  finanzas: FinanzasOrden
  aviso: { encargado: Opcion | null; correoEnviado: boolean }
}

// ── Bodega: orden de empaque y despacho (Fase 8) ─────────────────────────────
/** Una orden en la bandeja de Bodega (`GET /bodega/ordenes`): su despacho ya está aprobado. */
export interface OrdenPorDespachar {
  id: number
  numero: string
  estado: string
  creadaEn: string
  cliente: { id: number; identificacion: string; nombre: string; ciudad: string | null }
  vendedor: Opcion
  bodega: { id: number; codigo: string; nombre: string } | null
  /** La aprobación de Finanzas que la dejó lista, con su comentario para Bodega. */
  aprobacion: { por: string; en: string; comentario: string | null }
  /** Unidades de producto que salen (sueltas + dentro de Posi Box) y Posi Box que hay que armar. */
  unidades: number
  boxes: number
}

/** Un producto de la orden de empaque. No lleva precios. */
export interface ProductoDeEmpaque {
  productoId: number
  sku: string
  nombre: string
  cantidad: number
}

export interface BoxDeEmpaque {
  tipo: TipoBox
  nombre: string
  /** N.º de boxes iguales que hay que armar. */
  cantidad: number
  unidadesPorBox: number
  /** `cantidad`: unidades en cada box; `cantidadTotal`: para armar todas. */
  items: (ProductoDeEmpaque & { cantidadTotal: number })[]
}

/** Lo que necesita la pantalla de Bodega (`GET /ordenes/:id/empaque`). Las cuentas las hace la API. */
export interface OrdenDeEmpaque {
  orden: { id: number; numero: string; estado: string; creadaEn: string }
  cliente: {
    id: number
    tipoIdentificacion: 'RUC' | 'CEDULA'
    identificacion: string
    nombre: string
    direccion: string | null
    ciudad: string | null
    telefono: string | null
  }
  vendedor: Opcion
  bodega: { id: number; codigo: string; nombre: string; direccion: string | null } | null
  aprobacion: { por: string; en: string; comentario: string | null } | null
  /** Productos que van sueltos, fuera de las Posi Box. */
  sueltos: ProductoDeEmpaque[]
  boxes: BoxDeEmpaque[]
  /** Total por producto: sueltas + dentro de Posi Box × N.º de boxes. */
  productos: { productoId: number; sku: string; nombre: string; sueltas: number; enBoxes: number; total: number }[]
  totales: { unidades: number; boxes: number; productosDistintos: number }
  /** `null` mientras no se despacha. */
  despacho: DespachoRegistrado | null
  puedeDespachar: boolean
}

// ── Correos de una orden y notificaciones (Fase 5) ───────────────────────────
export type TipoCorreo = 'ORDEN_CLIENTE' | 'ORDEN_VENDEDOR' | 'ORDEN_PROVEEDOR' | 'AVISO_BODEGA'
export type EstadoCorreo = 'PENDIENTE' | 'ENVIADO' | 'ERROR'

/** Un correo de la bitácora de una orden. */
export interface CorreoOrden {
  id: number
  tipo: TipoCorreo
  /** Solo en el correo de un proveedor. */
  proveedor: { id: number; nombre: string } | null
  destinatario: string
  asunto: string
  estado: EstadoCorreo
  intentos: number
  /** Motivo del último fallo, si no salió. */
  error: string | null
  enviadoEn: string | null
  creadoEn: string
  /** Ruta de la API del PDF adjunto; `null` si este usuario no puede verlo. */
  adjunto: string | null
}

export interface BitacoraCorreos {
  correos: CorreoOrden[]
  /** Si este usuario puede reenviar los que no salieron; la API lo vuelve a comprobar. */
  puedeReenviar: boolean
}

export interface Notificacion {
  id: number
  tipo: string
  titulo: string
  mensaje: string
  /** A qué lleva el aviso, p. ej. `ordenes_pedido` + su id. */
  entidad: string | null
  entidadId: number | null
  leida: boolean
  creadaEn: string
}

/** Lo que muestra la campana: las últimas notificaciones y cuántas faltan por leer. */
export interface BandejaNotificaciones {
  notificaciones: Notificacion[]
  noLeidas: number
}

export const NOMBRE_ROL: Record<CodigoRol, string> = {
  ADMIN: 'Administrador',
  VENDEDOR: 'Vendedor',
  CONTABILIDAD: 'Contabilidad',
  FINANZAS: 'Finanzas',
  BODEGA: 'Bodega',
}
