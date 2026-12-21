import type { FastifyInstance } from 'fastify'
import { idDeRuta, validar } from '../../comun/validacion.ts'
import { type Guardas, sesionDe } from '../auth/autorizacion.ts'
import { esquemaCalcularCotizacion, esquemaGuardarCotizacion } from './cotizaciones.esquemas.ts'
import type { ServicioCotizaciones } from './cotizaciones.service.ts'

export function rutasCotizaciones(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioCotizaciones; guardas: Guardas },
): void {
  // Bodega no tiene ninguno de estos permisos: no ve cotizaciones (PLAN §2).
  const puedeVer = guardas.requierePermiso('orden.ver_propias', 'orden.ver_todas')
  const puedeEditar = guardas.requierePermiso('cotizacion.editar')
  const puedeAprobar = guardas.requierePermiso('cotizacion.aprobar')

  // Los errores de estos formularios llevan la ruta completa del dato: `boxes.1.precioUnitario`.
  const conRuta = { rutaCompleta: true }

  app.get('/api/cotizaciones', { preHandler: puedeVer }, async (peticion) => ({
    cotizaciones: await servicio.listar(sesionDe(peticion).usuario),
  }))

  app.get('/api/cotizaciones/:id', { preHandler: puedeVer }, async (peticion) => ({
    cotizacion: await servicio.obtener(sesionDe(peticion).usuario, idDeRuta(peticion.params, 'la cotización')),
  }))

  // Vista previa de importes y stock mientras se arma la cotización: no guarda nada.
  app.post('/api/cotizaciones/calcular', { preHandler: puedeEditar }, async (peticion) => {
    const contenido = validar(esquemaCalcularCotizacion, peticion.body, conRuta)
    return { calculo: await servicio.calcular(sesionDe(peticion).usuario, contenido) }
  })

  app.post('/api/cotizaciones', { preHandler: puedeEditar }, async (peticion, respuesta) => {
    const datos = validar(esquemaGuardarCotizacion, peticion.body, conRuta)
    const cotizacion = await servicio.crear(sesionDe(peticion).usuario, datos)
    return respuesta.code(201).send({ cotizacion })
  })

  app.put('/api/cotizaciones/:id', { preHandler: puedeEditar }, async (peticion) => {
    const id = idDeRuta(peticion.params, 'la cotización')
    const datos = validar(esquemaGuardarCotizacion, peticion.body, conRuta)
    return { cotizacion: await servicio.editar(sesionDe(peticion).usuario, id, datos) }
  })

  app.post('/api/cotizaciones/:id/aprobar', { preHandler: puedeAprobar }, async (peticion) =>
    servicio.aprobar(sesionDe(peticion).usuario, idDeRuta(peticion.params, 'la cotización')),
  )

  app.post('/api/cotizaciones/:id/enviar-correo', { preHandler: puedeEditar }, async (peticion) =>
    servicio.enviarPorCorreo(sesionDe(peticion).usuario, idDeRuta(peticion.params, 'la cotización')),
  )

  app.post('/api/cotizaciones/:id/anular', { preHandler: puedeEditar }, async (peticion) => ({
    cotizacion: await servicio.anular(sesionDe(peticion).usuario, idDeRuta(peticion.params, 'la cotización')),
  }))
}
