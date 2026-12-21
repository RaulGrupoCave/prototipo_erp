import { extractText } from 'unpdf'

/**
 * Texto de un PDF (el RIDE de la factura). Solo es el respaldo para encontrar el N.º de
 * orden cuando no viene en el XML (PLAN 9.4); los valores de la factura nunca salen de aquí.
 * Devuelve `null` si el archivo no se puede leer: un PDF dañado no impide cargar la factura.
 */
export async function textoDePdf(pdf: Buffer): Promise<string | null> {
  try {
    const { text } = await extractText(new Uint8Array(pdf), { mergePages: true })
    return text
  } catch {
    return null
  }
}
