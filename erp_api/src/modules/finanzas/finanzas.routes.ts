import type { FastifyInstance, FastifyRequest } from 'fastify'
import { datosInvalidos, ErrorApp } from '../../comun/errores.ts'
import { idDeRuta, validar } from '../../comun/validacion.ts'
import { env } from '../../config/env.ts'
import { enviarArchivo } from '../archivos/respuesta.ts'
import { type Guardas, sesionDe } from '../auth/autorizacion.ts'
import { esquemaAprobarDespacho, esquemaRechazarDespacho, esquemaRegistrarPago } from './finanzas.esquemas.ts'
import type { ServicioFinanzas } from './finanzas.service.ts'

/** Nombre del campo del formulario que lleva el archivo. */
const CAMPO_COMPROBANTE = 'comprobante'

/**
 * Lee el formulario del pago (multipart): los campos de texto y el comprobante, que se
 * carga en memoria (el tamaño ya está limitado al registrar `@fastify/multipart`).
 */
async function leerFormularioDePago(peticion: FastifyRequest): Promise<{ campos: Record<string, string>; comprobante: Buffer | null }> {
  if (!peticion.isMultipart()) throw datosInvalidos({ [CAMPO_COMPROBANTE]: 'Adjunta el comprobante del pago' })

  const campos: Record<string, string> = {}
  let comprobante: Buffer | null = null
  try {
    for await (const parte of peticion.parts()) {
      if (parte.type === 'file') {
        const contenido = await parte.toBuffer()
        if (parte.fieldname === CAMPO_COMPROBANTE) comprobante = contenido
      } else if (typeof parte.value === 'string') {
        campos[parte.fieldname] = parte.value
      }
    }
  } catch (error) {
    const codigo = (error as { code?: unknown }).code
    if (codigo === 'FST_REQ_FILE_TOO_LARGE') {
      throw datosInvalidos({ [CAMPO_COMPROBANTE]: `El comprobante no puede pesar más de ${env.ARCHIVO_MAX_MB} MB` })
    }
    if (typeof codigo === 'string' && codigo.startsWith('FST_')) {
      throw datosInvalidos({ [CAMPO_COMPROBANTE]: 'No se pudo leer el formulario del pago. Adjunta un solo comprobante.' })
    }
    throw error
  }
  return { campos, comprobante }
}

/** Valida los campos del pago; si además falta el comprobante, lo dice en la misma respuesta. */
function validarPago(campos: Record<string, string>, hayComprobante: boolean) {
  try {
    return validar(esquemaRegistrarPago, campos)
  } catch (error) {
    if (error instanceof ErrorApp && error.campos && !hayComprobante) {
      throw datosInvalidos({ ...error.campos, [CAMPO_COMPROBANTE]: 'Adjunta el comprobante del pago' })
    }
    throw error
  }
}

export function rutasFinanzas(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioFinanzas; guardas: Guardas },
): void {
  // Registrar / revisar pagos y aprobar / rechazar el despacho: Admin y Finanzas (PLAN §2).
  const puedeVer = guardas.requierePermiso('pago.registrar', 'despacho.aprobar')
  const puedeRegistrarPago = guardas.requierePermiso('pago.registrar')
  const puedeDecidir = guardas.requierePermiso('despacho.aprobar')
  const orden = 'la orden de pedido'

  // Bandeja de Finanzas: órdenes por aprobar, rechazadas y con saldo por cobrar.
  app.get('/api/finanzas/ordenes', { preHandler: puedeVer }, async () => ({ ordenes: await servicio.bandeja() }))

  app.get('/api/ordenes/:id/finanzas', { preHandler: puedeVer }, async (peticion) => ({
    finanzas: await servicio.obtener(sesionDe(peticion).usuario, idDeRuta(peticion.params, orden)),
  }))

  app.post('/api/ordenes/:id/pagos', { preHandler: puedeRegistrarPago }, async (peticion, respuesta) => {
    const id = idDeRuta(peticion.params, orden)
    const { campos, comprobante } = await leerFormularioDePago(peticion)
    const datos = validarPago(campos, comprobante !== null)
    const finanzas = await servicio.registrarPago(sesionDe(peticion).usuario, id, datos, comprobante)
    return respuesta.code(201).send({ finanzas })
  })

  app.get('/api/ordenes/:id/pagos/:pagoId/comprobante', { preHandler: puedeVer }, async (peticion, respuesta) =>
    enviarArchivo(
      respuesta,
      await servicio.comprobanteDe(idDeRuta(peticion.params, orden), idDeRuta(peticion.params, 'ese pago en la orden', 'pagoId')),
    ),
  )

  app.post('/api/ordenes/:id/despacho/aprobar', { preHandler: puedeDecidir }, async (peticion) => {
    const id = idDeRuta(peticion.params, orden)
    const { comentario } = validar(esquemaAprobarDespacho, peticion.body)
    return servicio.aprobarDespacho(sesionDe(peticion).usuario, id, comentario)
  })

  app.post('/api/ordenes/:id/despacho/rechazar', { preHandler: puedeDecidir }, async (peticion) => {
    const id = idDeRuta(peticion.params, orden)
    const { comentario } = validar(esquemaRechazarDespacho, peticion.body)
    return servicio.rechazarDespacho(sesionDe(peticion).usuario, id, comentario)
  })
}
