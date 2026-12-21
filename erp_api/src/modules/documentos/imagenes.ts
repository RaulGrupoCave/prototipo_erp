/** Descarga las imágenes del catálogo que van en la proforma. */

const MAXIMO_BYTES = 3 * 1024 * 1024
const ESPERA_MS = 5000

export type CargadorDeImagenes = (url: string) => Promise<Buffer | null>

/** `pdfkit` solo admite PNG y JPEG: se mira el contenido, no lo que declara el servidor. */
const esImagenAdmitida = (contenido: Buffer) =>
  contenido.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ||
  contenido.subarray(0, 3).equals(Buffer.from([0xff, 0xd8, 0xff]))

/**
 * La imagen de esa dirección, o `null` si no se puede usar (no responde, pesa demasiado o no
 * es PNG ni JPEG). Una imagen que falla nunca impide generar la proforma: su celda queda vacía.
 */
export const descargarImagen: CargadorDeImagenes = async (url) => {
  if (!/^https?:\/\//i.test(url)) return null
  try {
    const respuesta = await fetch(url, { signal: AbortSignal.timeout(ESPERA_MS) })
    if (!respuesta.ok || !respuesta.body) return null

    const partes: Uint8Array[] = []
    let total = 0
    for await (const parte of respuesta.body) {
      total += parte.byteLength
      if (total > MAXIMO_BYTES) return null
      partes.push(parte)
    }
    const contenido = Buffer.concat(partes)
    return esImagenAdmitida(contenido) ? contenido : null
  } catch {
    return null
  }
}

/** Recuerda las últimas imágenes un rato: las comparten la proforma y los PDF de cada orden. */
export function conMemoria(cargar: CargadorDeImagenes, { maximo = 50, minutos = 10 } = {}): CargadorDeImagenes {
  const guardadas = new Map<string, { imagen: Promise<Buffer | null>; vence: number }>()
  return (url) => {
    const guardada = guardadas.get(url)
    if (guardada && guardada.vence > Date.now()) return guardada.imagen
    guardadas.delete(url)
    if (guardadas.size >= maximo) {
      const masAntigua = guardadas.keys().next().value
      if (masAntigua !== undefined) guardadas.delete(masAntigua)
    }
    const imagen = cargar(url)
    guardadas.set(url, { imagen, vence: Date.now() + minutos * 60_000 })
    return imagen
  }
}
