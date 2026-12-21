import type { EstadoFactura, EstadoProductoFactura, FuenteNumeroOrden, OrigenFactura } from '../../shared/tipos.ts'

export const RUTA_FACTURAS = '/facturas'
/** Pantalla de revisión de una factura de proveedor. */
export const rutaDeFactura = (facturaId: number) => `${RUTA_FACTURAS}/${facturaId}`

export const CLAVE_FACTURAS = ['facturas'] as const
export const claveDeFactura = (facturaId: number) => ['factura', facturaId] as const
/** Bloque "Facturas de proveedor" de una orden. */
export const claveDeFacturasDeOrden = (ordenId: number) => ['orden', ordenId, 'facturas'] as const

type Tono = 'neutro' | 'aviso' | 'ok' | 'error'

/** En qué paso está la factura. Lo decide la API; aquí solo se le pone nombre y color. */
export const ESTADO_FACTURA: Record<EstadoFactura, { texto: string; tono: Tono }> = {
  SIN_ASOCIAR: { texto: 'Sin asociar', tono: 'error' },
  ASOCIADA: { texto: 'Por revisar', tono: 'aviso' },
  OBSERVADA: { texto: 'Observada', tono: 'error' },
  CONFORME: { texto: 'Conforme', tono: 'ok' },
}

export const ORIGEN: Record<OrigenFactura, string> = {
  CORREO: 'Llegó por correo',
  MANUAL: 'Subida a mano',
}

/** De dónde salió el N.º de orden de la factura. */
export const FUENTE_NUMERO: Record<FuenteNumeroOrden, string> = {
  INFO_ADICIONAL: '“Información adicional” del XML',
  PDF: 'el texto del PDF',
  ASUNTO: 'el asunto del correo',
  MANUAL: 'la asignó Contabilidad a mano',
}

export const ESTADO_PRODUCTO: Record<EstadoProductoFactura, { texto: string; tono: Tono }> = {
  COINCIDE: { texto: 'Coincide', tono: 'ok' },
  DIFERENCIA_VALOR: { texto: 'Valor distinto', tono: 'aviso' },
  DIFERENCIA_CANTIDAD: { texto: 'Cantidad distinta', tono: 'error' },
  NO_PEDIDO: { texto: 'No se pidió', tono: 'error' },
  NO_FACTURADO: { texto: 'Falta en la factura', tono: 'error' },
}

const dolares = new Intl.NumberFormat('es-EC', { style: 'currency', currency: 'USD' })

/** Una diferencia con su signo: `+$3,00`, `−$0,04`, `$0,00`. Solo presentación: la calcula la API. */
export function formatoDiferencia(diferencia: string): string {
  const valor = Number(diferencia)
  const signo = valor > 0 ? '+' : valor < 0 ? '−' : ''
  return `${signo}${dolares.format(Math.abs(valor))}`
}

/** `"0.00"` y `"-0.00"` son "sin diferencia". */
export const hayDiferencia = (diferencia: string | null) => diferencia !== null && Number(diferencia) !== 0

const soloFecha = new Intl.DateTimeFormat('es-EC', { dateStyle: 'medium', timeZone: 'UTC' })
/** Fecha de emisión (`AAAA-MM-DD`): es un día, sin hora ni zona. */
export const formatoDia = (dia: string) => soloFecha.format(new Date(`${dia}T00:00:00Z`))
