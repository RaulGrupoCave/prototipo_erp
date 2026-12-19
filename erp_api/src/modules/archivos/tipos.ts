/**
 * Tipo real de un archivo subido, leído de sus primeros bytes. Nunca se confía en el
 * tipo ni en la extensión que declara el navegador (PLAN §8).
 */

export type TipoComprobante = 'application/pdf' | 'image/png' | 'image/jpeg'

const FIRMAS: { mime: TipoComprobante; firma: readonly number[] }[] = [
  { mime: 'application/pdf', firma: [0x25, 0x50, 0x44, 0x46, 0x2d] }, // %PDF-
  { mime: 'image/png', firma: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] },
  { mime: 'image/jpeg', firma: [0xff, 0xd8, 0xff] },
]

export const EXTENSION_DE: Record<TipoComprobante, string> = {
  'application/pdf': 'pdf',
  'image/png': 'png',
  'image/jpeg': 'jpg',
}

/** PDF, PNG o JPG según su contenido; `null` si no es ninguno de los tres. */
export function tipoDeComprobante(contenido: Buffer): TipoComprobante | null {
  const encontrado = FIRMAS.find(
    ({ firma }) => contenido.length > firma.length && firma.every((byte, indice) => contenido[indice] === byte),
  )
  return encontrado?.mime ?? null
}
