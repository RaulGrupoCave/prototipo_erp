import type { FastifyInstance } from 'fastify'
import { idDeRuta, validar } from '../../comun/validacion.ts'
import { type Guardas, sesionDe } from '../auth/autorizacion.ts'
import { esquemaCalcularPartes, esquemaRegistrarCliente } from './contabilidad.esquemas.ts'
import type { ServicioContabilidad } from './contabilidad.service.ts'

export function rutasContabilidad(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioContabilidad; guardas: Guardas },
): void {
  // Registrar / revisar al cliente: Admin y Contabilidad (PLAN §2).
  const puedeRegistrar = guardas.requierePermiso('cliente.registrar')
  // Los errores de este formulario llevan la ruta completa del dato: `cliente.email`, `partes.1`.
  const conRuta = { rutaCompleta: true }
  const orden = 'la orden de pedido'

  // La bandeja de órdenes por registrar es `GET /api/ordenes?estado=OP_ENVIADA` (módulo `ordenes`).

  app.get('/api/ordenes/:id/registro-cliente', { preHandler: puedeRegistrar }, async (peticion) => ({
    registro: await servicio.obtenerRegistro(sesionDe(peticion).usuario, idDeRuta(peticion.params, orden)),
  }))

  // Vista previa de un pago por partes mientras se escribe: no guarda nada.
  app.post('/api/ordenes/:id/registro-cliente/partes', { preHandler: puedeRegistrar }, async (peticion) => {
    const id = idDeRuta(peticion.params, orden)
    const { partes } = validar(esquemaCalcularPartes, peticion.body, conRuta)
    return { calculo: await servicio.calcularPartes(id, partes) }
  })

  app.post('/api/ordenes/:id/registro-cliente', { preHandler: puedeRegistrar }, async (peticion) => {
    const id = idDeRuta(peticion.params, orden)
    const datos = validar(esquemaRegistrarCliente, peticion.body, conRuta)
    return { orden: await servicio.registrar(sesionDe(peticion).usuario, id, datos) }
  })
}
