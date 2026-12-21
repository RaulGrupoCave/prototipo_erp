import { aCentavos, aTexto, dineroLegible } from '../../comun/dinero.ts'

/**
 * Condición de pago de una orden (D28, D32, PLAN §1.9). En el prototipo "por partes" es
 * solo el número de partes y el monto de cada una; la suma debe igualar el total de la
 * orden. Todo se calcula en centavos (enteros), nunca con float.
 */

export const CONDICIONES_PAGO = ['COMPLETO', 'POR_PARTES'] as const
export type CondicionPago = (typeof CONDICIONES_PAGO)[number]

/** Una sola parte es un pago completo: "por partes" empieza en dos. */
export const MIN_PARTES = 2
/** No es una regla de negocio: cuántas partes hay lo decide Contabilidad. Solo limita el tamaño de la petición. */
export const MAX_PARTES = 999

/**
 * Reparte el total en `numeroPartes` montos iguales. Los centavos que no se pueden
 * repartir van a la última parte, para que la suma sea exactamente el total.
 * Devuelve `[]` si el número de partes no es válido o el total no alcanza para todas.
 */
export function repartirEnPartes(total: string, numeroPartes: number): string[] {
  if (!Number.isInteger(numeroPartes) || numeroPartes < MIN_PARTES || numeroPartes > MAX_PARTES) return []
  const centavos = aCentavos(total)
  const cantidad = BigInt(numeroPartes)
  const cada = centavos / cantidad
  if (cada === 0n) return []

  const sobrante = centavos - cada * cantidad
  return Array.from({ length: numeroPartes }, (_, indice) =>
    aTexto(indice === numeroPartes - 1 ? cada + sobrante : cada),
  )
}

export interface ResumenPartes {
  /** Total de la orden. */
  total: string
  /** Suma de los montos escritos. */
  suma: string
  /** Cuánto falta o sobra para llegar al total (siempre positivo). */
  diferencia: string
  estado: 'CUADRA' | 'FALTA' | 'SOBRA'
}

/** Cuánto suman las partes y si cuadran con el total de la orden. */
export function resumenDePartes(total: string, montos: readonly string[]): ResumenPartes {
  const esperado = aCentavos(total)
  const suma = montos.reduce((acumulado, monto) => acumulado + aCentavos(monto), 0n)
  const diferencia = esperado - suma
  return {
    total: aTexto(esperado),
    suma: aTexto(suma),
    diferencia: aTexto(diferencia < 0n ? -diferencia : diferencia),
    estado: diferencia === 0n ? 'CUADRA' : diferencia > 0n ? 'FALTA' : 'SOBRA',
  }
}

export type CondicionValidada =
  | { valida: true; partes: string[] }
  /** Mensajes por campo: `partes` (el conjunto) o `partes.N` (un monto). */
  | { valida: false; campos: Record<string, string> }

/**
 * Revisa la condición de pago que definió Contabilidad:
 * - `COMPLETO`: un solo pago por el total; no lleva partes (las que lleguen se ignoran).
 * - `POR_PARTES`: al menos 2 partes, cada una mayor que cero, que sumen el total de la orden.
 */
export function validarCondicionDePago(
  total: string,
  condicion: CondicionPago,
  montos: readonly string[],
): CondicionValidada {
  if (condicion === 'COMPLETO') return { valida: true, partes: [] }

  if (montos.length < MIN_PARTES || montos.length > MAX_PARTES) {
    return { valida: false, campos: { partes: `Un pago por partes lleva al menos ${MIN_PARTES} partes` } }
  }

  const campos: Record<string, string> = {}
  montos.forEach((monto, indice) => {
    if (aCentavos(monto) === 0n) campos[`partes.${indice}`] = 'El monto debe ser mayor que cero'
  })
  if (Object.keys(campos).length > 0) return { valida: false, campos }

  const resumen = resumenDePartes(total, montos)
  if (resumen.estado !== 'CUADRA') {
    const cuanto = `${resumen.estado === 'FALTA' ? 'faltan' : 'sobran'} ${dineroLegible(resumen.diferencia)}`
    return {
      valida: false,
      campos: {
        partes: `Las partes suman ${dineroLegible(resumen.suma)} y el total de la orden es ${dineroLegible(resumen.total)}: ${cuanto}`,
      },
    }
  }
  return { valida: true, partes: montos.map((monto) => aTexto(aCentavos(monto))) }
}
