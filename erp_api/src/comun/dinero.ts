/**
 * Dinero y porcentajes SIN float: todo se calcula en enteros (centavos y centésimas de
 * punto porcentual) con `bigint`, y viaja como texto con 2 decimales, igual que NUMERIC.
 */

const FORMATO = /^\d{1,10}(\.\d{1,2})?$/

/** ¿Es un importe o porcentaje válido? Sin signo, hasta 10 enteros y 2 decimales. */
export function esDecimalValido(texto: string): boolean {
  return FORMATO.test(texto)
}

/** `"12.5"` → `1250n`. Sirve igual para dinero (centavos) y para porcentajes (centésimas). */
export function aCentavos(texto: string): bigint {
  if (!esDecimalValido(texto)) throw new Error(`Importe no válido: ${texto}`)
  const [enteros = '0', decimales = ''] = texto.split('.')
  return BigInt(enteros) * 100n + BigInt(decimales.padEnd(2, '0'))
}

/** `1250n` → `"12.50"`. */
export function aTexto(centavos: bigint): string {
  if (centavos < 0n) throw new Error('No se esperan importes negativos')
  const texto = centavos.toString().padStart(3, '0')
  return `${texto.slice(0, -2)}.${texto.slice(-2)}`
}

/** Deja un importe válido con sus 2 decimales: `"12.5"` → `"12.50"`. */
export function normalizarDecimal(texto: string): string {
  return aTexto(aCentavos(texto))
}

/** División entera redondeando al más cercano; la mitad sube (como `round()` de PostgreSQL). */
export function dividirRedondeando(numerador: bigint, divisor: bigint): bigint {
  if (numerador < 0n || divisor <= 0n) throw new Error('Solo se redondean cantidades positivas')
  return (2n * numerador + divisor) / (2n * divisor)
}

// ── Presentación (PDF y correos): se trabaja sobre el texto, nada pasa por float ──

/** `"1234.50"` → `"$1.234,50"`, igual que en pantalla (formato de Ecuador). */
export function dineroLegible(importe: string): string {
  const [enteros = '0', decimales = ''] = normalizarDecimal(importe).split('.')
  return `$${enteros.replace(/\B(?=(\d{3})+(?!\d))/g, '.')},${decimales}`
}

/** `"10.00"` → `"10 %"`, `"12.50"` → `"12,5 %"`. */
export function porcentajeLegible(valor: string): string {
  const sinCeros = valor.includes('.') ? valor.replace(/\.?0+$/, '') : valor
  return `${sinCeros.replace('.', ',')} %`
}
