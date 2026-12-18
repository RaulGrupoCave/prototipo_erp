import type { FastifyInstance } from 'fastify'
import { idDeRuta } from '../../comun/validacion.ts'
import { type Guardas, sesionDe } from '../auth/autorizacion.ts'
import type { ServicioOrdenes } from './ordenes.service.ts'

export function rutasOrdenes(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioOrdenes; guardas: Guardas },
): void {
  // Cualquiera de los tres permisos deja entrar; QUÉ órdenes ve cada uno lo decide el servicio.
  const puedeVer = guardas.requierePermiso('orden.ver_propias', 'orden.ver_todas', 'orden.ver_despacho')

  app.get('/api/ordenes', { preHandler: puedeVer }, async (peticion) => ({
    ordenes: await servicio.listar(sesionDe(peticion).usuario),
  }))

  app.get('/api/ordenes/:id', { preHandler: puedeVer }, async (peticion) => ({
    orden: await servicio.obtener(sesionDe(peticion).usuario, idDeRuta(peticion.params, 'la orden de pedido')),
  }))
}
