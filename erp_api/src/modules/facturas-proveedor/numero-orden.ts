import type { CampoAdicional } from './factura-xml.ts'

/**
 * Búsqueda del N.º de orden de pedido (`OP-AAAA-NNNNNN`) en una factura de proveedor
 * (PLAN §1.8 y 9.4, D16): primero en "Información adicional" del XML, después en el
 * texto del PDF y por último en el asunto del correo.
 */

export type FuenteDeNumero = 'INFO_ADICIONAL' | 'PDF' | 'ASUNTO'

/** Tolera que el proveedor lo escriba con espacios o sin guiones: `op 2026 000012`, `OP2026000012`. */
const PATRON = /(?<![A-Za-z0-9])OP[\s_\-–—]{0,2}(\d{4})[\s_\-–—]{0,2}(\d{6})(?!\d)/gi

/** Números de orden distintos que aparecen en un texto, ya normalizados a `OP-AAAA-NNNNNN`. */
export function numerosDeOrdenEn(texto: string | null | undefined): string[] {
  if (!texto) return []
  return [...new Set([...texto.matchAll(PATRON)].map((hallazgo) => `OP-${hallazgo[1]}-${hallazgo[2]}`))]
}

export interface DondeBuscar {
  infoAdicional: readonly CampoAdicional[]
  /** Se pide solo si hace falta: leer el texto de un PDF cuesta más que leer el XML. */
  textoPdf?: (() => Promise<string | null>) | null
  asunto?: string | null
}

export interface NumeroEncontrado {
  /** Números distintos hallados en esa fuente. Más de uno = no se sabe cuál es. */
  numeros: string[]
  fuente: FuenteDeNumero
}

/** La primera fuente que traiga algún número de orden, en el orden de PLAN 9.4; `null` si ninguna. */
export async function buscarNumeroDeOrden({ infoAdicional, textoPdf, asunto }: DondeBuscar): Promise<NumeroEncontrado | null> {
  const enXml = numerosDeOrdenEn(infoAdicional.map((campo) => `${campo.nombre} ${campo.valor}`).join('\n'))
  if (enXml.length > 0) return { numeros: enXml, fuente: 'INFO_ADICIONAL' }

  const enPdf = numerosDeOrdenEn(textoPdf ? await textoPdf() : null)
  if (enPdf.length > 0) return { numeros: enPdf, fuente: 'PDF' }

  const enAsunto = numerosDeOrdenEn(asunto)
  if (enAsunto.length > 0) return { numeros: enAsunto, fuente: 'ASUNTO' }

  return null
}
