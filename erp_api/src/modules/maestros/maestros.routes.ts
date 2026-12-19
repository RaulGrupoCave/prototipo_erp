import type { FastifyInstance } from 'fastify'
import { validar } from '../../comun/validacion.ts'
import { type Guardas, sesionDe } from '../auth/autorizacion.ts'
import { esquemaCrearBodega } from './maestros.esquemas.ts'
import type { ServicioMaestros } from './maestros.service.ts'

export function rutasMaestros(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioMaestros; guardas: Guardas },
): void {
  // Gestionar bodegas y su encargado: Admin y Contabilidad (PLAN §2).
  const gestionar = guardas.requierePermiso('maestros.gestionar')

  app.post('/api/bodegas', { preHandler: gestionar }, async (peticion, respuesta) => {
    const datos = validar(esquemaCrearBodega, peticion.body)
    const bodega = await servicio.crearBodega(sesionDe(peticion).usuario, datos)
    return respuesta.code(201).send({ bodega })
  })
}
