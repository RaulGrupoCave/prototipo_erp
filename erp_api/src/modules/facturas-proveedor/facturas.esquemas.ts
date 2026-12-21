import { z } from 'zod'

const observacion = z
  .string('Observación no válida')
  .trim()
  .max(500, 'Máximo 500 caracteres')
  .nullish()
  .transform((valor) => (valor ? valor : null))

/**
 * Revisión de Contabilidad (PLAN 9.8). La observación es obligatoria al observar la factura
 * y al dejarla conforme con diferencias; eso lo decide el servicio, que conoce la comparación.
 */
export const esquemaRevision = z.object({
  decision: z.enum(['CONFORME', 'OBSERVADA'], 'Elige si la factura queda conforme u observada'),
  observacion,
})

export type DatosRevision = z.infer<typeof esquemaRevision>

/** Asignación manual de la orden de una factura sin asociar (PLAN 9.5). */
export const esquemaAsignarOrden = z.object({
  ordenId: z.coerce.number('Elige una orden de la lista').int('Elige una orden de la lista').positive('Elige una orden de la lista'),
})
