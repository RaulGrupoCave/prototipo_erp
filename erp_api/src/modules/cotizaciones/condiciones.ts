/**
 * Condiciones comerciales de una cotización: lo que el vendedor ofrece al cliente en la
 * proforma. La forma de pago es una PROPUESTA; la definitiva la aprueba Contabilidad (D28).
 */

export const FORMAS_PAGO_PROPUESTAS = ['CONTADO', 'CREDITO'] as const
export type FormaPagoPropuesta = (typeof FORMAS_PAGO_PROPUESTAS)[number]

export const MEDIOS_PAGO = ['TRANSFERENCIA', 'TARJETA', 'EFECTIVO', 'OTRO'] as const
export type MedioPago = (typeof MEDIOS_PAGO)[number]

/** No es una regla de negocio (el crédito no tiene máximo): solo evita números absurdos por error de tecleo. */
export const TOPE_TECNICO_MESES = 999

export const NOMBRE_FORMA_PAGO: Record<FormaPagoPropuesta, string> = { CONTADO: 'Contado', CREDITO: 'Crédito' }
export const NOMBRE_MEDIO_PAGO: Record<MedioPago, string> = {
  TRANSFERENCIA: 'Transferencia',
  TARJETA: 'Tarjeta',
  EFECTIVO: 'Efectivo',
  OTRO: 'Otro',
}

// `type` y no `interface`: así se puede guardar tal cual como JSON en la auditoría.
export type Condiciones = {
  vigenciaDias: number | null
  formaPago: FormaPagoPropuesta | null
  /** Solo con crédito. */
  creditoMeses: number | null
  medioPago: MedioPago | null
  plazoEntrega: string | null
}

export interface ColumnasDeCondiciones {
  vigencia_dias: number | null
  forma_pago: FormaPagoPropuesta | null
  credito_meses: number | null
  medio_pago: MedioPago | null
  plazo_entrega: string | null
}

export const aCondiciones = (fila: ColumnasDeCondiciones): Condiciones => ({
  vigenciaDias: fila.vigencia_dias,
  formaPago: fila.forma_pago,
  creditoMeses: fila.credito_meses,
  medioPago: fila.medio_pago,
  plazoEntrega: fila.plazo_entrega,
})

export const columnasDeCondiciones = (condiciones: Condiciones): ColumnasDeCondiciones => ({
  vigencia_dias: condiciones.vigenciaDias,
  forma_pago: condiciones.formaPago,
  credito_meses: condiciones.creditoMeses,
  medio_pago: condiciones.medioPago,
  plazo_entrega: condiciones.plazoEntrega,
})

/** Último día en que vale la proforma. Ecuador no cambia de hora: sumar días completos es exacto. */
export const validaHasta = (emision: Date, vigenciaDias: number | null): Date | null =>
  vigenciaDias === null ? null : new Date(emision.getTime() + vigenciaDias * 86_400_000)
