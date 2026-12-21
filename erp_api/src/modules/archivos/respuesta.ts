import type { FastifyReply } from 'fastify'
import type { ArchivoGuardado } from './almacen.ts'

/** Responde con un archivo para descargar. Nunca se guarda en caché: lleva datos de la orden. */
export function enviarArchivo(respuesta: FastifyReply, archivo: Omit<ArchivoGuardado, 'id'>) {
  return (
    respuesta
      .header('Content-Type', archivo.mime)
      // Los nombres los pone el ERP (`OP-2026-000001.pdf`); cualquier otro carácter se cambia por `_`.
      .header('Content-Disposition', `attachment; filename="${archivo.nombre.replace(/[^\w.-]/g, '_')}"`)
      .header('Cache-Control', 'private, no-store')
      .send(archivo.contenido)
  )
}
