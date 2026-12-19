import type { EstadoPago, ParteDePago } from '../../shared/tipos.ts'

/** Pantalla donde Finanzas registra los pagos de una orden y decide su despacho. */
export const rutaDePagos = (ordenId: number) => `/finanzas/ordenes/${ordenId}`

export const claveDeFinanzas = (ordenId: number) => ['orden', ordenId, 'finanzas'] as const
export const CLAVE_BANDEJA_FINANZAS = ['ordenes', 'finanzas'] as const

type Tono = 'neutro' | 'aviso' | 'ok' | 'error'

/** Cómo va el pago de la orden. Lo decide la API; aquí solo se le pone nombre y color. */
export const ESTADO_PAGO: Record<EstadoPago, { texto: string; tono: Tono }> = {
  SIN_PAGOS: { texto: 'Sin pagos', tono: 'neutro' },
  PARCIAL: { texto: 'Pago parcial', tono: 'aviso' },
  PAGADO: { texto: 'Pagado', tono: 'ok' },
}

export const ESTADO_PARTE: Record<ParteDePago['estado'], { texto: string; tono: Tono }> = {
  PENDIENTE: { texto: 'Pendiente', tono: 'neutro' },
  PARCIAL: { texto: 'Abonada', tono: 'aviso' },
  PAGADA: { texto: 'Pagada', tono: 'ok' },
}

export const DECISION: Record<'APROBADO' | 'RECHAZADO', { texto: string; tono: Tono }> = {
  APROBADO: { texto: 'Despacho aprobado', tono: 'ok' },
  RECHAZADO: { texto: 'Despacho rechazado', tono: 'error' },
}

/** Tipos de archivo que se ofrecen al elegir el comprobante; la API revisa el contenido. */
export const TIPOS_DE_COMPROBANTE = '.pdf,.png,.jpg,.jpeg,application/pdf,image/png,image/jpeg'
