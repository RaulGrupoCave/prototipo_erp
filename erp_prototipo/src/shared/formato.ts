import type { FormaPagoPropuesta, MedioPago } from './tipos.ts'

const fechaHora = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeStyle: 'short' })
const soloFecha = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium' })
const dolares = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' })

export const formatoFechaHora = (iso: string) => fechaHora.format(new Date(iso))
export const formatoFecha = (iso: string) => soloFecha.format(new Date(iso))

/** Solo presentación: los importes llegan ya calculados por la API. */
export const formatoDinero = (monto: string) => dolares.format(Number(monto))

/** `"10.00"` → `"10 %"`, `"12.50"` → `"12,5 %"`. */
export const formatoPorcentaje = (porcentaje: string) =>
  `${Number(porcentaje).toLocaleString('es-EC', { maximumFractionDigits: 2 })} %`

const ESTADOS: Record<string, { texto: string; tono: 'neutro' | 'aviso' | 'ok' | 'error' }> = {
  COT_BORRADOR: { texto: 'Borrador', tono: 'neutro' },
  COT_APROBADA: { texto: 'Aprobada', tono: 'ok' },
  COT_ANULADA: { texto: 'Anulada', tono: 'error' },
  OP_ENVIADA: { texto: 'Enviada', tono: 'neutro' },
  OP_CLIENTE_REGISTRADO: { texto: 'Cliente registrado', tono: 'neutro' },
  OP_DESPACHO_APROBADO: { texto: 'Despacho aprobado', tono: 'aviso' },
  OP_DESPACHO_RECHAZADO: { texto: 'Despacho rechazado', tono: 'error' },
  OP_DESPACHADA: { texto: 'Despachada', tono: 'ok' },
}

export const estadoLegible = (estado: string) => ESTADOS[estado] ?? { texto: estado, tono: 'neutro' as const }

export const NOMBRE_FORMA_PAGO: Record<FormaPagoPropuesta, string> = { CONTADO: 'Contado', CREDITO: 'Crédito' }
export const NOMBRE_MEDIO_PAGO: Record<MedioPago, string> = {
  TRANSFERENCIA: 'Transferencia',
  TARJETA: 'Tarjeta',
  EFECTIVO: 'Efectivo',
  OTRO: 'Otro',
}

/** `"Contado"` o `"Crédito a 3 meses"`. */
export const pagoPropuestoLegible = (formaPago: FormaPagoPropuesta, meses: number | null) =>
  formaPago === 'CREDITO' && meses !== null ? `Crédito a ${meses} ${meses === 1 ? 'mes' : 'meses'}` : NOMBRE_FORMA_PAGO[formaPago]
