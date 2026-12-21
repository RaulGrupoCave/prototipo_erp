import type { FastifyInstance } from 'fastify'
import { idDeRuta } from '../../comun/validacion.ts'
import { enviarArchivo } from '../archivos/respuesta.ts'
import { type Guardas, sesionDe } from '../auth/autorizacion.ts'
import type { ServicioDocumentos } from './documentos.service.ts'

export function rutasDocumentos(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioDocumentos; guardas: Guardas },
): void {
  // Quien puede ver la orden puede descargar su PDF; QUÉ órdenes ve cada uno lo decide el servicio.
  const puedeVerOrden = guardas.requierePermiso('orden.ver_propias', 'orden.ver_todas', 'orden.ver_despacho')
  // El PDF del proveedor lleva el costo acordado: solo para quienes revisan facturas de proveedor.
  const puedeVerCostos = guardas.requierePermiso('factura_proveedor.ver')

  // Proforma: la descarga quien puede ver la cotización (Bodega no ve cotizaciones).
  app.get(
    '/api/cotizaciones/:id/proforma',
    { preHandler: guardas.requierePermiso('orden.ver_propias', 'orden.ver_todas') },
    async (peticion, respuesta) =>
      enviarArchivo(respuesta, await servicio.proforma(sesionDe(peticion).usuario, idDeRuta(peticion.params, 'la cotización'))),
  )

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
