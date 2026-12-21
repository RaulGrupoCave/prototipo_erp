import type { FastifyInstance } from 'fastify'
import { validar } from '../../comun/validacion.ts'
import type { Guardas } from '../auth/autorizacion.ts'
import { esquemaIdentificacion } from '../clientes/clientes.esquemas.ts'
import type { ServicioSri } from './sri.service.ts'

export function rutasSri(app: FastifyInstance, { servicio, guardas }: { servicio: ServicioSri; guardas: Guardas }): void {
  // POST y no GET: la identificación viaja en el cuerpo, no queda en direcciones ni registros.
  app.post('/api/sri/consultar', { preHandler: guardas.requierePermiso('sri.consultar') }, async (peticion) => {
    const { identificacion } = validar(esquemaIdentificacion, peticion.body)
    const datos = await servicio.consultar(identificacion)
    // La respuesta original del SRI se queda en el servidor; al navegador va lo que usa el formulario.
    return {
      contribuyente: {
        tipoIdentificacion: datos.tipoIdentificacion,
        identificacion: datos.identificacion,
        razonSocial: datos.razonSocial,
        direccion: datos.direccion,
        ciudad: datos.ciudad,
        email: datos.email,
        representanteLegal: datos.representanteLegal,
      },
    }
  })
}
