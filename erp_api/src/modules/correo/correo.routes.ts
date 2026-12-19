import type { FastifyInstance } from 'fastify'
import { idDeRuta } from '../../comun/validacion.ts'
import { type Guardas, sesionDe } from '../auth/autorizacion.ts'
import type { ServicioCorreo } from './correo.service.ts'

export function rutasCorreo(app: FastifyInstance, { servicio, guardas }: { servicio: ServicioCorreo; guardas: Guardas }): void {
  // La bitácora es parte de la orden: la ve quien puede ver la orden (lo decide el servicio).
  const puedeVerOrden = guardas.requierePermiso('orden.ver_propias', 'orden.ver_todas', 'orden.ver_despacho')
  // Reenviar es de quien genera la orden; el servicio comprueba además que sea SU orden.
  const puedeReenviar = guardas.requierePermiso('cotizacion.aprobar')

  app.get('/api/ordenes/:id/correos', { preHandler: puedeVerOrden }, async (peticion) =>
    servicio.listarDeOrden(sesionDe(peticion).usuario, idDeRuta(peticion.params, 'la orden de pedido')),
  )

  app.post('/api/ordenes/:id/correos/:correoId/reenviar', { preHandler: puedeReenviar }, async (peticion) =>
    servicio.reenviar(
      sesionDe(peticion).usuario,
      idDeRuta(peticion.params, 'la orden de pedido'),
      idDeRuta(peticion.params, 'ese correo en la orden', 'correoId'),
    ),
  )
}
