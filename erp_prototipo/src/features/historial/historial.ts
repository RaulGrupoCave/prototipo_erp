import type { TipoEvento } from '../../shared/tipos.ts'

export const RUTA_HISTORIAL = '/historial'
/** Línea de tiempo de una orden. */
export const rutaDeHistorial = (ordenId: number) => `${RUTA_HISTORIAL}/ordenes/${ordenId}`

/** De qué trata cada paso. Lo decide la API; aquí solo se le pone nombre. */
export const NOMBRE_TIPO: Record<TipoEvento, string> = {
  COTIZACION: 'Cotización',
  ORDEN: 'Orden',
  CLIENTE: 'Cliente',
  PAGO: 'Pago',
  DESPACHO: 'Despacho',
  FACTURA: 'Factura',
  CORREO: 'Correo',
}

/** Estados de una orden, en el orden del flujo (PLAN §1.4), para el filtro. */
export const ESTADOS_ORDEN = [
  'OP_ENVIADA',
  'OP_CLIENTE_REGISTRADO',
  'OP_DESPACHO_APROBADO',
  'OP_DESPACHO_RECHAZADO',
  'OP_DESPACHADA',
] as const

/** Filtros tal como viajan en la dirección de la página y en la petición a la API. */
export const CAMPOS_FILTRO = ['numero', 'cliente', 'vendedorId', 'estado', 'desde', 'hasta'] as const
export type Filtros = Record<(typeof CAMPOS_FILTRO)[number], string>

export function filtrosDe(parametros: URLSearchParams): Filtros {
  return Object.fromEntries(CAMPOS_FILTRO.map((campo) => [campo, parametros.get(campo) ?? ''])) as Filtros
}

/** Solo los filtros con valor; la página 1 no se escribe. */
export function aParametros(filtros: Filtros, pagina = 1): URLSearchParams {
  const parametros = new URLSearchParams()
  for (const campo of CAMPOS_FILTRO) {
    const valor = filtros[campo].trim()
    if (valor !== '') parametros.set(campo, valor)
  }
  if (pagina > 1) parametros.set('pagina', String(pagina))
  return parametros
}
