import { z } from 'zod'

/**
 * Despacho que registra Bodega (D19, PLAN 8.4): transportista y número de guía son
 * obligatorios (lo exige también la base); la observación es opcional.
 */
export const esquemaRegistrarDespacho = z.object({
  transportista: z
    .string('Ingresa el transportista')
    .trim()
    .min(1, 'Ingresa el transportista')
    .max(100, 'Máximo 100 caracteres'),
  numeroGuia: z
    .string('Ingresa el número de guía')
    .trim()
    .min(1, 'Ingresa el número de guía')
    .max(60, 'Máximo 60 caracteres'),
  observacion: z
    .string('Observación no válida')
    .trim()
    .max(500, 'Máximo 500 caracteres')
    .nullish()
    .transform((valor) => (valor ? valor : null)),
})

export type DatosRegistrarDespacho = z.infer<typeof esquemaRegistrarDespacho>
