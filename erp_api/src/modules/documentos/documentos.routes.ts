import type { FastifyInstance, FastifyReply } from 'fastify'
import { idDeRuta } from '../../comun/validacion.ts'
import type { ArchivoGuardado } from '../archivos/almacen.ts'
import { type Guardas, sesionDe } from '../auth/autorizacion.ts'
import type { ServicioDocumentos } from './documentos.service.ts'

function enviarArchivo(respuesta: FastifyReply, archivo: ArchivoGuardado) {
  return (
    respuesta
      .header('Content-Type', archivo.mime)
      // Los nombres los pone el ERP (`OP-2026-000001.pdf`): no llevan caracteres que escapar.
      .header('Content-Disposition', `attachment; filename="${archivo.nombre.replace(/[^\w.-]/g, '_')}"`)
      .header('Cache-Control', 'private, no-store')
      .send(archivo.contenido)
  )
}

export function rutasDocumentos(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioDocumentos; guardas: Guardas },
): void {
  // Quien puede ver la orden puede descargar su PDF; QUÉ órdenes ve cada uno lo decide el servicio.
  const puedeVerOrden = guardas.requierePermiso('orden.ver_propias', 'orden.ver_todas', 'orden.ver_despacho')
  // El PDF del proveedor lleva el costo acordado: solo para quienes revisan facturas de proveedor.
  const puedeVerCostos = guardas.requierePermiso('factura_proveedor.ver')

  app.get('/api/ordenes/:id/pdf', { preHandler: puedeVerOrden }, async (peticion, respuesta) =>
    enviarArchivo(
      respuesta,
      await servicio.pdfDeOrden(sesionDe(peticion).usuario, idDeRuta(peticion.params, 'la orden de pedido')),
    ),
  )

  app.get('/api/ordenes/:id/proveedores/:proveedorId/pdf', { preHandler: puedeVerCostos }, async (peticion, respuesta) =>
    enviarArchivo(
      respuesta,
      await servicio.pdfDeProveedor(
        sesionDe(peticion).usuario,
        idDeRuta(peticion.params, 'la orden de pedido'),
        idDeRuta(peticion.params, 'ese proveedor en la orden', 'proveedorId'),
      ),
    ),
  )
}
