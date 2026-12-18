import type { FastifyInstance } from 'fastify'
import { validar } from '../../comun/validacion.ts'
import type { Guardas } from '../auth/autorizacion.ts'
import { esquemaIdentificacion } from './clientes.esquemas.ts'
import type { ServicioClientes } from './clientes.service.ts'

export function rutasClientes(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioClientes; guardas: Guardas },
): void {
  // Quien cotiza necesita saber si el cliente ya existe, para cargar sus datos y su descuento (PLAN 4.3).
  // POST y no GET: la identificación viaja en el cuerpo, no queda en direcciones ni registros.
  app.post('/api/clientes/buscar', { preHandler: guardas.requierePermiso('cotizacion.editar') }, async (peticion) => {
    const { identificacion } = validar(esquemaIdentificacion, peticion.body)
    return { cliente: await servicio.buscar(identificacion) }
  })
}
