import { z } from 'zod'
import { esDecimalValido, normalizarDecimal } from '../../comun/dinero.ts'

/**
 * El pago llega como formulario con archivo (multipart), así que todo campo es texto:
 * los identificadores se convierten aquí.
 */
const idDeFormulario = (mensaje: string) =>
  z
    .union([z.string(), z.number()], mensaje)
    .transform((valor) => String(valor).trim())
    .refine((valor) => /^[1-9]\d{0,14}$/.test(valor), mensaje)
    .transform(Number)

/**
 * Pago que registra Finanzas (D15, PLAN 7.2). El comprobante viaja aparte, como archivo.
 * Que el monto no supere lo pendiente lo comprueba el servicio, que conoce la orden.
 */
export const esquemaRegistrarPago = z.object({
  formaPagoId: idDeFormulario('Elige la forma de pago'),
  referencia: z
    .string('Ingresa la referencia del pago')
    .trim()
    .min(1, 'Ingresa la referencia del pago')
    .max(100, 'Máximo 100 caracteres'),
  monto: z
    .union([z.string(), z.number()], 'Ingresa el monto del pago')
    .transform((valor) => String(valor).trim())
    .refine((valor) => valor !== '', 'Ingresa el monto del pago')
    .refine(esDecimalValido, 'Monto no válido: usa hasta 2 decimales')
    .transform(normalizarDecimal),
  /** Parte que cubre el pago; solo en una orden POR_PARTES. Vacío = ninguna. */
  partePagoId: z
    .union([z.string(), z.number()], 'Elige una parte de esta orden')
    .nullish()
    .transform((valor) => (valor === null || valor === undefined ? '' : String(valor).trim()))
    .refine((valor) => valor === '' || /^[1-9]\d{0,14}$/.test(valor), 'Elige una parte de esta orden')
    .transform((valor) => (valor === '' ? null : Number(valor))),
})

export type DatosRegistrarPago = z.infer<typeof esquemaRegistrarPago>

const comentario = z.string('Comentario no válido').trim().max(500, 'Máximo 500 caracteres')

/** Aprobar el despacho: el comentario es opcional. */
export const esquemaAprobarDespacho = z.object({
  comentario: comentario.nullish().transform((valor) => (valor ? valor : null)),
})

/** Rechazar el despacho: hay que decir por qué (lo exige también la base). */
export const esquemaRechazarDespacho = z.object({
  comentario: z
    .string('Explica por qué se rechaza el despacho')
    .trim()
    .min(1, 'Explica por qué se rechaza el despacho')
    .max(500, 'Máximo 500 caracteres'),
})
