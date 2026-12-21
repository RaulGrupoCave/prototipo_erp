import type { DetalleCotizacion, FormaPagoPropuesta, MedioPago, PosiBoxCatalogo, ProductoCatalogo } from '../../shared/tipos.ts'

/**
 * Lo que el vendedor tiene en pantalla mientras arma la cotización. Aquí NO hay
 * importes: precios, totales, tipo de Posi Box y stock los decide siempre la API.
 * Las cantidades y el precio son texto porque son lo que está escrito en los campos.
 */

export interface ItemBorrador {
  productoId: number
  sku: string
  nombre: string
  /** Precio del catálogo, solo para mostrarlo; la API usa el suyo. */
  precioUnitario: string
  cantidad: string
}

export interface BoxBorrador {
  /** Identificador de la tarjeta en pantalla (no se envía). */
  clave: string
  /** Preestablecida elegida o de la que salió; `null` si se armó desde cero. */
  posiBoxOrigenId: number | null
  nombre: string
  /** N.º de boxes iguales. */
  cantidad: string
  /** Precio por box completa; vacío mientras no se escribe uno. */
  precio: string
  items: ItemBorrador[]
}

export interface ClienteBorrador {
  identificacion: string
  razonSocial: string
  contacto: string
  direccion: string
  ciudad: string
  email: string
  telefono: string
}

/** Condiciones comerciales de la proforma; vacío = "Por confirmar". */
export interface CondicionesBorrador {
  vigenciaDias: string
  formaPago: FormaPagoPropuesta | ''
  creditoMeses: string
  medioPago: MedioPago | ''
  plazoEntrega: string
}

export interface Borrador {
  cliente: ClienteBorrador
  condiciones: CondicionesBorrador
  descuento: string
  observacion: string
  items: ItemBorrador[]
  boxes: BoxBorrador[]
}

/** Máximo de unidades por Posi Box (D6). La API lo valida; aquí solo guía al vendedor. */
export const MAX_UNIDADES_BOX = 4

export const borradorVacio = (): Borrador => ({
  cliente: { identificacion: '', razonSocial: '', contacto: '', direccion: '', ciudad: '', email: '', telefono: '' },
  condiciones: { vigenciaDias: '', formaPago: '', creditoMeses: '', medioPago: '', plazoEntrega: '' },
  descuento: '0',
  observacion: '',
  items: [],
  boxes: [],
})

/** `"10.00"` → `"10"`, `"12.50"` → `"12.5"`: como lo escribiría el vendedor. */
const sinCerosDeMas = (importe: string) => (importe.includes('.') ? importe.replace(/\.?0+$/, '') || '0' : importe)

export function borradorDesde(cotizacion: DetalleCotizacion): Borrador {
  return {
    cliente: {
      identificacion: cotizacion.cliente.identificacion,
      razonSocial: cotizacion.cliente.nombre,
      contacto: cotizacion.cliente.contacto ?? '',
      direccion: cotizacion.cliente.direccion ?? '',
      ciudad: cotizacion.cliente.ciudad ?? '',
      email: cotizacion.cliente.email,
      telefono: cotizacion.cliente.telefono ?? '',
    },
    condiciones: {
      vigenciaDias: cotizacion.condiciones.vigenciaDias?.toString() ?? '',
      formaPago: cotizacion.condiciones.formaPago ?? '',
      creditoMeses: cotizacion.condiciones.creditoMeses?.toString() ?? '',
      medioPago: cotizacion.condiciones.medioPago ?? '',
      plazoEntrega: cotizacion.condiciones.plazoEntrega ?? '',
    },
    descuento: sinCerosDeMas(cotizacion.descuentoPorcentaje),
    observacion: cotizacion.observacion ?? '',
    items: cotizacion.items.map((item) => ({ ...aItem(item), cantidad: String(item.cantidad) })),
    boxes: cotizacion.boxes.map((box, indice) => ({
      clave: `guardada-${indice}`,
      posiBoxOrigenId: box.posiBoxOrigenId,
      nombre: box.nombre,
      cantidad: String(box.cantidad),
      precio: box.tipo === 'PERSONALIZADA' ? box.precioUnitario : '',
      items: box.items.map((item) => ({ ...aItem(item), cantidad: String(item.cantidad) })),
    })),
  }
}

const aItem = (item: { productoId: number; sku: string; nombre: string; precioUnitario: string }) => ({
  productoId: item.productoId,
  sku: item.sku,
  nombre: item.nombre,
  precioUnitario: item.precioUnitario,
})

export const itemDeProducto = (producto: ProductoCatalogo, cantidad = 1): ItemBorrador => ({
  productoId: producto.id,
  sku: producto.sku,
  nombre: producto.nombre,
  precioUnitario: producto.precioVenta,
  cantidad: String(cantidad),
})

export const boxDePreestablecida = (origen: PosiBoxCatalogo): BoxBorrador => ({
  clave: crypto.randomUUID(),
  posiBoxOrigenId: origen.id,
  nombre: origen.nombre,
  cantidad: '1',
  precio: '',
  items: origen.items.map((item) => itemDeProducto(item, item.cantidad)),
})

export const boxPersonalizada = (): BoxBorrador => ({
  clave: crypto.randomUUID(),
  posiBoxOrigenId: null,
  nombre: '',
  cantidad: '1',
  precio: '',
  items: [],
})

/** Texto de un campo numérico → entero; si no lo es, 0 para que la API responda con el mensaje del campo. */
export const entero = (texto: string): number => (/^\d{1,6}$/.test(texto.trim()) ? Number(texto) : 0)

/** Acepta coma decimal: `"12,5"` → `"12.5"`. */
const decimal = (texto: string) => texto.trim().replace(',', '.')

export const unidadesDe = (box: BoxBorrador): number => box.items.reduce((total, item) => total + entero(item.cantidad), 0)

/** La preestablecida de la que salió la box, si sigue en el catálogo. */
export const origenDe = (box: BoxBorrador, catalogo: readonly PosiBoxCatalogo[]) =>
  box.posiBoxOrigenId === null ? undefined : catalogo.find((origen) => origen.id === box.posiBoxOrigenId)

/**
 * ¿La box sigue siendo la preestablecida tal cual? Solo decide qué se puede escribir
 * en pantalla (nombre y precio fijos); el tipo real lo determina la API al calcular.
 */
export function esPreestablecida(box: BoxBorrador, catalogo: readonly PosiBoxCatalogo[]): boolean {
  const origen = origenDe(box, catalogo)
  return (
    origen !== undefined &&
    origen.items.length === box.items.length &&
    origen.items.every((fijo) =>
      box.items.some((item) => item.productoId === fijo.id && entero(item.cantidad) === fijo.cantidad),
    )
  )
}

/**
 * Tras cambiar el contenido de una box: si era una preestablecida y dejó de serlo, pasa
 * a Personalizada y su precio se precarga con el de la preestablecida (D22, D29).
 */
export function conPrecioPrecargado(box: BoxBorrador, catalogo: readonly PosiBoxCatalogo[]): BoxBorrador {
  const origen = origenDe(box, catalogo)
  if (!origen || box.precio.trim() !== '' || esPreestablecida(box, catalogo)) return box
  return { ...box, precio: origen.precioVenta }
}

/** Lo que define los importes: se envía a la vista previa y al guardar. */
export function contenidoDe(borrador: Borrador) {
  const items = (lista: ItemBorrador[]) =>
    lista.map((item) => ({ productoId: item.productoId, cantidad: entero(item.cantidad) }))

  return {
    descuentoPorcentaje: decimal(borrador.descuento) || '0',
    items: items(borrador.items),
    boxes: borrador.boxes.map((box) => ({
      posiBoxOrigenId: box.posiBoxOrigenId,
      nombre: box.nombre.trim() || null,
      cantidad: entero(box.cantidad),
      precioUnitario: decimal(box.precio) || null,
      items: items(box.items),
    })),
  }
}

export const cuerpoDe = (borrador: Borrador) => ({
  cliente: borrador.cliente,
  condiciones: {
    vigenciaDias: borrador.condiciones.vigenciaDias === '' ? null : entero(borrador.condiciones.vigenciaDias),
    formaPago: borrador.condiciones.formaPago || null,
    creditoMeses: borrador.condiciones.creditoMeses === '' ? null : entero(borrador.condiciones.creditoMeses),
    medioPago: borrador.condiciones.medioPago || null,
    plazoEntrega: borrador.condiciones.plazoEntrega,
  },
  observacion: borrador.observacion,
  ...contenidoDe(borrador),
})
