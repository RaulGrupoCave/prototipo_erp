import { aTexto, dividirRedondeando } from '../../comun/dinero.ts'

/**
 * Números de la factura electrónica SIN float. El XML del SRI trae cantidades y precios
 * unitarios con hasta 6 decimales: se trabajan en millonésimas (`bigint`) y el dinero
 * termina siempre en centavos, igual que en el resto del ERP.
 */

const FORMATO = /^\d{1,12}(\.\d{1,6})?$/
const MILLON = 1_000_000n

/** ¿Es un número del XML válido? Sin signo, hasta 12 enteros y 6 decimales. */
export function esDecimalDeXml(texto: string): boolean {
  return FORMATO.test(texto)
}

/** `"2.5"` → `2500000n` (millonésimas). */
export function aMillonesimas(texto: string): bigint {
  if (!esDecimalDeXml(texto)) throw new Error(`Número no válido: ${texto}`)
  const [enteros = '0', decimales = ''] = texto.split('.')
  return BigInt(enteros) * MILLON + BigInt(decimales.padEnd(6, '0'))
}

/** Un importe del XML (`"12.5"`, `"12.500000"`) como dinero con 2 decimales: `"12.50"`. */
export function dineroDeXml(texto: string): string {
  return aTexto(dividirRedondeando(aMillonesimas(texto), 10_000n))
}

/** Un número del XML con sus 6 decimales, como lo guarda NUMERIC(18,6): `"2.5"` → `"2.500000"`. */
export function seisDecimales(texto: string): string {
  const millonesimas = aMillonesimas(texto).toString().padStart(7, '0')
  return `${millonesimas.slice(0, -6)}.${millonesimas.slice(-6)}`
}

/** Cantidad para mostrar, sin ceros de relleno: `3000000n` → `"3"`, `2500000n` → `"2.5"`. */
export function cantidadLegible(millonesimas: bigint): string {
  const texto = millonesimas.toString().padStart(7, '0')
  const decimales = texto.slice(-6).replace(/0+$/, '')
  return decimales === '' ? texto.slice(0, -6) : `${texto.slice(0, -6)}.${decimales}`
}

/** Centavos con signo como texto: `-4n` → `"-0.04"`. Las diferencias pueden ser negativas. */
export function conSigno(centavos: bigint): string {
  return centavos < 0n ? `-${aTexto(-centavos)}` : aTexto(centavos)
}

/** `"-0.04"` → `-4n`; acepta lo que devuelve NUMERIC(12,2). */
export function centavosConSigno(texto: string): bigint {
  const negativo = texto.startsWith('-')
  const [enteros = '0', decimales = ''] = (negativo ? texto.slice(1) : texto).split('.')
  const valor = BigInt(enteros) * 100n + BigInt(decimales.padEnd(2, '0').slice(0, 2))
  return negativo ? -valor : valor
}
