import { inflateSync } from 'node:zlib'
import { extractText, getDocumentProxy } from 'unpdf'

/**
 * Texto de un PDF generado por el ERP, un renglón por cada texto pintado. Sirve para
 * comprobar QUÉ dice el documento real (el que recibe el cliente o el proveedor), no
 * solo los datos con los que se armó.
 *
 * No es un lector de PDF general: entiende lo que produce `pdfkit` con sus fuentes
 * estándar (bloques comprimidos con textos `[<hex> …] TJ` en WinAnsi).
 */
export function textoDePdf(pdf: Buffer): string {
  const crudo = pdf.toString('latin1')
  const renglones: string[] = []

  for (const bloque of crudo.matchAll(/stream\r?\n([\s\S]*?)\r?\nendstream/g)) {
    let contenido: string
    try {
      contenido = inflateSync(Buffer.from(bloque[1] ?? '', 'latin1')).toString('latin1')
    } catch {
      continue // No es un bloque de contenido comprimido (p. ej. una fuente).
    }
    for (const texto of contenido.matchAll(/\[((?:<[0-9a-fA-F]*>|[^\]])*)\]\s*TJ/g)) {
      const hex = [...(texto[1] ?? '').matchAll(/<([0-9a-fA-F]*)>/g)].map((parte) => parte[1]).join('')
      renglones.push(Buffer.from(hex, 'hex').toString('latin1'))
    }
  }
  return renglones.join('\n')
}

/** Número de páginas del PDF. */
export function paginasDePdf(pdf: Buffer): number {
  return [...pdf.toString('latin1').matchAll(/\/Type \/Page\b/g)].length
}

/** Texto y páginas del PDF. La proforma y las órdenes llevan fuentes incrustadas: `textoDePdf` no las entiende. */
export async function leerPdf(pdf: Buffer) {
  const documento = await getDocumentProxy(new Uint8Array(pdf))
  const { text } = await extractText(documento, { mergePages: true })
  return { texto: text.replace(/\s+/g, ' '), paginas: documento.numPages }
}
