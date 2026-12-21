import { z } from 'zod'
import { aCentavos, esDecimalValido, normalizarDecimal } from '../../comun/dinero.ts'
import { esquemaDatosCliente } from '../clientes/clientes.esquemas.ts'
import { FORMAS_PAGO_PROPUESTAS, MEDIOS_PAGO, TOPE_TECNICO_MESES } from './condiciones.ts'

/** Posi Box: máximo 4 unidades, contando los repetidos (D6). */
export const MAX_UNIDADES_BOX = 4

/** Importe o porcentaje escrito por el usuario: llega como texto (o número) y sale como `"12.50"`. */
const decimal = (mensaje: string) =>
  z
    .union([z.string(), z.number()], mensaje)
    .transform((valor) => String(valor).trim())
    .refine(esDecimalValido, mensaje)
    .transform(normalizarDecimal)

const idDeCatalogo = z.number('Producto no válido').int('Producto no válido').positive('Producto no válido')

const cantidad = (maximo: number, mensaje: string) =>
  z.number(mensaje).int(mensaje).min(1, mensaje).max(maximo, mensaje)

const sinRepetidos = (items: { productoId: number }[]) =>
  new Set(items.map((item) => item.productoId)).size === items.length

/** Producto individual: es una línea de la cotización (PLAN 4.6). */
const item = z.object({
  productoId: idDeCatalogo,
  cantidad: cantidad(9999, 'La cantidad debe ser un número entero de 1 a 9999'),
})

/** Producto dentro de una Posi Box: unidades por cada box. */
const itemDeBox = z.object({
  productoId: idDeCatalogo,
  cantidad: cantidad(MAX_UNIDADES_BOX, `De 1 a ${MAX_UNIDADES_BOX} unidades`),
})

const box = z.object({
  /** Preestablecida elegida, o de la que salió esta box; `null` si se armó desde cero. */
  posiBoxOrigenId: idDeCatalogo.nullish().transform((valor) => valor ?? null),
  nombre: z
    .string()
    .trim()
    .max(120, 'Máximo 120 caracteres')
    .nullish()
    .transform((valor) => (valor ? valor : null)),
  /** N.º de boxes iguales (D6). */
  cantidad: cantidad(9999, 'El número de boxes debe ser un entero de 1 a 9999'),
  /** Precio por box completa (D25). Solo cuenta si la box resulta Personalizada. */
  precioUnitario: decimal('Precio no válido: usa hasta 2 decimales')
    .nullish()
    .transform((valor) => valor ?? null),
  items: z
    .array(itemDeBox, 'Agrega al menos un producto a la Posi Box')
    .min(1, 'Agrega al menos un producto a la Posi Box')
    .refine(sinRepetidos, 'Hay un producto repetido: súmalo en una sola fila')
    .refine(
      (items) => items.reduce((total, actual) => total + actual.cantidad, 0) <= MAX_UNIDADES_BOX,
      `Una Posi Box admite máximo ${MAX_UNIDADES_BOX} unidades`,
    ),
})

/** Lo que define los importes de una cotización: descuento, productos individuales y Posi Box. */
const contenido = {
  // Solo en %, de 0 a 100, sin límite ni aprobación (D5).
  descuentoPorcentaje: decimal('El descuento debe ser un porcentaje de 0 a 100, con hasta 2 decimales')
    .refine((valor) => aCentavos(valor) <= 10_000n, 'El descuento no puede pasar de 100 %')
    .default('0.00'),
  items: z
    .array(item, 'Lista de productos no válida')
    .max(100, 'Máximo 100 productos individuales')
    .refine(sinRepetidos, 'Hay un producto repetido: súmalo en una sola fila')
    .default([]),
  boxes: z.array(box, 'Lista de Posi Box no válida').max(50, 'Máximo 50 Posi Box').default([]),
}

/** Vista previa: calcula sin guardar. */
export const esquemaCalcularCotizacion = z.object(contenido)

const enteroOpcional = (maximo: number, mensaje: string) =>
  z
    .number(mensaje)
    .int(mensaje)
    .min(1, mensaje)
    .max(maximo, mensaje)
    .nullish()
    .transform((valor) => valor ?? null)

const MESES = 'Indica los meses de crédito con un número entero'

/**
 * Condiciones comerciales de la proforma. Todas son opcionales. La forma de pago es la que
 * PROPONE el vendedor: la definitiva la aprueba Contabilidad (D28).
 */
const condiciones = z
  .object({
    vigenciaDias: enteroOpcional(365, 'La vigencia debe ser un número de días de 1 a 365'),
    formaPago: z
      .enum(FORMAS_PAGO_PROPUESTAS, 'Elige contado o crédito')
      .nullish()
      .transform((valor) => valor ?? null),
    creditoMeses: enteroOpcional(TOPE_TECNICO_MESES, MESES),
    medioPago: z
      .enum(MEDIOS_PAGO, 'Elige un medio de pago de la lista')
      .nullish()
      .transform((valor) => valor ?? null),
    plazoEntrega: z
      .string()
      .trim()
      .max(120, 'Máximo 120 caracteres')
      .nullish()
      .transform((valor) => (valor ? valor : null)),
  })
  .refine((datos) => datos.formaPago !== 'CREDITO' || datos.creditoMeses !== null, { path: ['creditoMeses'], message: MESES })
  // Los meses solo tienen sentido con crédito.
  .transform((datos) => ({ ...datos, creditoMeses: datos.formaPago === 'CREDITO' ? datos.creditoMeses : null }))

/** Crear o guardar el borrador (PLAN 4.11): contenido + datos del cliente. */
export const esquemaGuardarCotizacion = z.object({
  cliente: esquemaDatosCliente,
  condiciones: condiciones.prefault({}),
  observacion: z
    .string()
    .trim()
    .max(1000, 'Máximo 1000 caracteres')
    .nullish()
    .transform((valor) => (valor ? valor : null)),
  ...contenido,
})

export type ContenidoCotizacion = z.infer<typeof esquemaCalcularCotizacion>
export type DatosGuardarCotizacion = z.infer<typeof esquemaGuardarCotizacion>
