import { z } from 'zod'

/** Bodega nueva. El código (`BOD-NN`) lo asigna el sistema. */
export const esquemaCrearBodega = z.object({
  nombre: z.string('Ingresa el nombre de la bodega').trim().min(1, 'Ingresa el nombre de la bodega').max(120, 'Máximo 120 caracteres'),
  direccion: z
    .string()
    .trim()
    .max(300, 'Máximo 300 caracteres')
    .nullish()
    .transform((valor) => (valor ? valor : null)),
  // Obligatorio: es quien recibe el aviso y el correo cuando hay una orden por despachar (D13).
  encargadoUsuarioId: z
    .number('Elige al encargado de la bodega')
    .int('Elige al encargado de la bodega')
    .positive('Elige al encargado de la bodega'),
})

export type DatosCrearBodega = z.infer<typeof esquemaCrearBodega>
