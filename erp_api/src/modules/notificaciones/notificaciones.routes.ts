import type { FastifyInstance } from 'fastify'
import { idDeRuta } from '../../comun/validacion.ts'
import { type Guardas, sesionDe } from '../auth/autorizacion.ts'
import type { ServicioNotificaciones } from './notificaciones.service.ts'

export function rutasNotificaciones(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioNotificaciones; guardas: Guardas },
): void {
  // Todos los roles reciben notificaciones (PLAN §2); cada usuario solo ve las suyas.
  const puedeRecibir = guardas.requierePermiso('notificacion.recibir')

  app.get('/api/notificaciones', { preHandler: puedeRecibir }, async (peticion) =>
    servicio.bandeja(sesionDe(peticion).usuario),
  )

  app.post('/api/notificaciones/:id/leer', { preHandler: puedeRecibir }, async (peticion) =>
    servicio.marcarLeida(sesionDe(peticion).usuario, idDeRuta(peticion.params, 'la notificación')),
  )

  app.post('/api/notificaciones/leer-todas', { preHandler: puedeRecibir }, async (peticion) =>
    servicio.marcarTodasLeidas(sesionDe(peticion).usuario),
  )
}
