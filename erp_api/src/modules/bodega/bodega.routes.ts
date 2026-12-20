import type { FastifyInstance } from 'fastify'
import { idDeRuta, validar } from '../../comun/validacion.ts'
import { type Guardas, sesionDe } from '../auth/autorizacion.ts'
import { esquemaRegistrarDespacho } from './bodega.esquemas.ts'
import type { ServicioBodega } from './bodega.service.ts'

export function rutasBodega(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioBodega; guardas: Guardas },
): void {
  // Despachar (guía y transportista): Admin y Bodega (PLAN §2).
  const puedeDespachar = guardas.requierePermiso('despacho.registrar')
  const orden = 'la orden de pedido'

  // Bandeja de Bodega: órdenes con el despacho aprobado por Finanzas.
  app.get('/api/bodega/ordenes', { preHandler: puedeDespachar }, async () => ({ ordenes: await servicio.bandeja() }))

  // Orden de empaque: productos sueltos, cada Posi Box con su contenido y, si ya salió, el despacho.
  app.get('/api/ordenes/:id/empaque', { preHandler: puedeDespachar }, async (peticion) => ({
    empaque: await servicio.obtener(sesionDe(peticion).usuario, idDeRuta(peticion.params, orden)),
  }))

  app.post('/api/ordenes/:id/despacho', { preHandler: puedeDespachar }, async (peticion, respuesta) => {
    const id = idDeRuta(peticion.params, orden)
    const datos = validar(esquemaRegistrarDespacho, peticion.body)
    const empaque = await servicio.despachar(sesionDe(peticion).usuario, id, datos)
    return respuesta.code(201).send({ empaque })
  })
}
