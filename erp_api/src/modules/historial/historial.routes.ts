import type { FastifyInstance } from 'fastify'
import { idDeRuta, validar } from '../../comun/validacion.ts'
import { type Guardas, sesionDe } from '../auth/autorizacion.ts'
import { esquemaFiltrosHistorial } from './historial.esquemas.ts'
import type { ServicioHistorial } from './historial.service.ts'

export function rutasHistorial(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioHistorial; guardas: Guardas },
): void {
  const puedeVer = guardas.requierePermiso('historial.ver')

  app.get('/api/historial/ordenes', { preHandler: puedeVer }, async (peticion) =>
    servicio.buscar(validar(esquemaFiltrosHistorial, peticion.query)),
  )

  app.get('/api/historial/ordenes/:id', { preHandler: puedeVer }, async (peticion) =>
    servicio.deOrden(sesionDe(peticion).usuario, idDeRuta(peticion.params, 'la orden de pedido')),
  )
}
