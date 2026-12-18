import type { FastifyInstance } from 'fastify'
import { z } from 'zod'
import { validar } from '../../comun/validacion.ts'
import type { Guardas } from '../auth/autorizacion.ts'
import type { ServicioCatalogo } from './catalogo.service.ts'

const esquemaBusqueda = z.object({
  buscar: z.string().trim().max(80, 'Máximo 80 caracteres').default(''),
})

export function rutasCatalogo(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioCatalogo; guardas: Guardas },
): void {
  // El catálogo se consulta para cotizar: lo ven quienes crean cotizaciones.
  const cotizar = guardas.requierePermiso('cotizacion.editar')

  app.get('/api/catalogo/productos', { preHandler: cotizar }, async (peticion) => {
    const { buscar } = validar(esquemaBusqueda, peticion.query)
    return { productos: await servicio.buscarProductos(buscar) }
  })

  app.get('/api/catalogo/posi-box', { preHandler: cotizar }, async () => ({
    posiBox: await servicio.listarPosiBox(),
  }))
}
