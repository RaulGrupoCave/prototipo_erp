import type { FormaPagoPropuesta, MedioPago } from '../cotizaciones/condiciones.ts'
import { type CondicionPago, MIN_PARTES } from './partes-pago.ts'

/** Forma de pago que registró el vendedor, ya traducida a la condición de pago de la orden. */
export interface PagoPropuesto {
  formaPago: FormaPagoPropuesta
  creditoMeses: number | null
  medioPago: MedioPago | null
  condicionPago: CondicionPago
}

/**
 * De la propuesta del vendedor a lo que Contabilidad aprueba (o cambia):
 * - Contado, o crédito a un mes: un solo pago por el total.
 * - Crédito a más de un mes: por partes. Cuántas y de cuánto lo define Contabilidad a mano:
 *   ni son necesariamente iguales ni tiene que haber una por mes.
 * `null` si el vendedor no indicó forma de pago.
 */
export function condicionPropuesta(cotizacion: {
  forma_pago: FormaPagoPropuesta | null
  credito_meses: number | null
  medio_pago: MedioPago | null
}): PagoPropuesto | null {
  if (cotizacion.forma_pago === null) return null
  const meses = cotizacion.credito_meses ?? 1
  const porPartes = cotizacion.forma_pago === 'CREDITO' && meses >= MIN_PARTES
  return {
    formaPago: cotizacion.forma_pago,
    creditoMeses: cotizacion.credito_meses,
    medioPago: cotizacion.medio_pago,
    condicionPago: porPartes ? 'POR_PARTES' : 'COMPLETO',
  }
}

/**
 * ¿Contabilidad aprobó la forma de pago propuesta? Se mira la condición, no los montos: las
 * partes siempre las define ella. `null` si no había propuesta.
 */
export const sigueLaPropuesta = (propuesta: PagoPropuesto | null, condicion: CondicionPago): boolean | null =>
  propuesta && propuesta.condicionPago === condicion
