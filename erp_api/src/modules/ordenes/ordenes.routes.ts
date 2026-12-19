import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { idDeRuta, validar } from '../../comun/validacion.ts'
import { type Guardas, sesionDe } from '../auth/autorizacion.ts'
import { ESTADOS_ORDEN } from './ordenes.repository.ts'
import type { ServicioOrdenes } from './ordenes.service.ts'

/** Filtro del listado: `?estado=OP_ENVIADA` trae solo las órdenes en ese paso del flujo. */
const esquemaFiltro = z.object({ estado: z.enum(ESTADOS_ORDEN, 'Estado de orden no válido').optional() })

export function rutasOrdenes(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioOrdenes; guardas: Guardas },
): void {
  // Cualquiera de los tres permisos deja entrar; QUÉ órdenes ve cada uno lo decide el servicio.
  const puedeVer = guardas.requierePermiso('orden.ver_propias', 'orden.ver_todas', 'orden.ver_despacho')

  app.get('/api/ordenes', { preHandler: puedeVer }, async (peticion) => {
    const { estado } = validar(esquemaFiltro, peticion.query)
    return { ordenes: await servicio.listar(sesionDe(peticion).usuario, estado) }
  })

  app.get('/api/ordenes/:id', { preHandler: puedeVer }, async (peticion) => ({
    orden: await servicio.obtener(sesionDe(peticion).usuario, idDeRuta(peticion.params, 'la orden de pedido')),
  }))
}
