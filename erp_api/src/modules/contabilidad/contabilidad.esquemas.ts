import { z } from 'zod'
import { esDecimalValido, normalizarDecimal } from '../../comun/dinero.ts'
import { esquemaDatosRegistroCliente } from '../clientes/clientes.esquemas.ts'
import { CONDICIONES_PAGO, MAX_PARTES } from './partes-pago.ts'

const idDeLista = (mensaje: string) => z.number(mensaje).int(mensaje).positive(mensaje)

/** Monto escrito por el usuario: llega como texto (o número) y sale como `"12.50"`. */
const monto = z
  .union([z.string(), z.number()], 'Monto no válido: usa hasta 2 decimales')
  .transform((valor) => String(valor).trim())
  .refine(esDecimalValido, 'Monto no válido: usa hasta 2 decimales')
  .transform(normalizarDecimal)

/**
 * Registro del cliente de una orden (PLAN 6.2–6.4). Que las partes sumen el total de la
 * orden lo comprueba el servicio, que es quien conoce ese total.
 */
export const esquemaRegistrarCliente = z.object({
  cliente: esquemaDatosRegistroCliente,
  tipoClienteId: idDeLista('Elige el tipo de cliente'),
  vendedorId: idDeLista('Elige el vendedor'),
  bodegaId: idDeLista('Elige la bodega'),
  condicionPago: z.enum(CONDICIONES_PAGO, 'Indica si el cliente paga completo o por partes'),
  /** Monto de cada parte, en orden. Solo cuenta si la condición es POR_PARTES. */
  partes: z
    .array(monto, 'Indica el monto de cada parte')
    .max(MAX_PARTES, `Máximo ${MAX_PARTES} partes`)
    .nullish()
    .transform((valor) => valor ?? []),
  observacion: z
    .string()
    .trim()
    .max(500, 'Máximo 500 caracteres')
    .nullish()
    .transform((valor) => (valor ? valor : null)),
})

export type DatosRegistrarCliente = z.infer<typeof esquemaRegistrarCliente>

/**
 * Vista previa de las partes mientras se escriben: un campo vacío cuenta como cero, para
 * poder decir cuánto falta sin exigir que el formulario esté completo.
 */
export const esquemaCalcularPartes = z.object({
  partes: z
    .array(
      z
        .union([z.string(), z.number()], 'Monto no válido: usa hasta 2 decimales')
        .transform((valor) => String(valor).trim() || '0')
        .refine(esDecimalValido, 'Monto no válido: usa hasta 2 decimales')
        .transform(normalizarDecimal),
      'Indica el monto de cada parte',
    )
    .max(MAX_PARTES, `Máximo ${MAX_PARTES} partes`),
})
