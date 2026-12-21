import type { FastifyInstance, FastifyRequest } from 'fastify'
import { datosInvalidos } from '../../comun/errores.ts'
import { idDeRuta, validar } from '../../comun/validacion.ts'
import { env } from '../../config/env.ts'
import { enviarArchivo } from '../archivos/respuesta.ts'
import { type Guardas, sesionDe } from '../auth/autorizacion.ts'
import { esquemaAsignarOrden, esquemaRevision } from './facturas.esquemas.ts'
import type { ServicioFacturas } from './facturas.service.ts'

/**
 * Lee el formulario de carga manual (multipart): el XML en el campo `xml` y el PDF en `pdf`.
 * Son dos archivos, uno más que el tope general de la API; el tamaño de cada uno sigue limitado.
 */
async function leerArchivosDeFactura(peticion: FastifyRequest): Promise<{ xml: Buffer | null; pdf: Buffer | null }> {
  if (!peticion.isMultipart()) throw datosInvalidos({ xml: 'Adjunta el XML de la factura' })

  const archivos: { xml: Buffer | null; pdf: Buffer | null } = { xml: null, pdf: null }
  try {
    for await (const parte of peticion.parts({ limits: { fileSize: env.ARCHIVO_MAX_MB * 1024 * 1024, files: 2, fields: 5 } })) {
      if (parte.type !== 'file') continue
      const contenido = await parte.toBuffer()
      if (parte.fieldname === 'xml' || parte.fieldname === 'pdf') archivos[parte.fieldname] = contenido
    }
  } catch (error) {
    const codigo = (error as { code?: unknown }).code
    if (codigo === 'FST_REQ_FILE_TOO_LARGE') {
      throw datosInvalidos({ xml: `Cada archivo puede pesar hasta ${env.ARCHIVO_MAX_MB} MB` })
    }
    if (typeof codigo === 'string' && codigo.startsWith('FST_')) {
      throw datosInvalidos({ xml: 'No se pudo leer el formulario. Adjunta un XML y, si lo tienes, su PDF.' })
    }
    throw error
  }
  return archivos
}

export function rutasFacturas(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioFacturas; guardas: Guardas },
): void {
  // Ver: Admin, Contabilidad y Finanzas. Subir y conciliar: Admin y Contabilidad (PLAN §2).
  const puedeVer = guardas.requierePermiso('factura_proveedor.ver')
  const puedeSubir = guardas.requierePermiso('factura_proveedor.subir')
  const puedeConciliar = guardas.requierePermiso('factura_proveedor.conciliar')
  const factura = 'la factura de proveedor'

  // Bandeja: todas las facturas, los correos con problema y cómo está el buzón.
  app.get('/api/facturas-proveedor', { preHandler: puedeVer }, async (peticion) => servicio.listar(sesionDe(peticion).usuario))

  // Carga manual de XML + PDF (PLAN 9.7).
  app.post('/api/facturas-proveedor', { preHandler: puedeSubir }, async (peticion, respuesta) => {
    const archivos = await leerArchivosDeFactura(peticion)
    return respuesta.code(201).send({ factura: await servicio.subir(sesionDe(peticion).usuario, archivos) })
  })

  // Revisar el buzón ahora, sin esperar a la revisión automática.
  app.post('/api/facturas-proveedor/buzon/revisar', { preHandler: puedeSubir }, async () => ({
    revision: await servicio.revisarBuzon(),
  }))

  app.get('/api/facturas-proveedor/:id', { preHandler: puedeVer }, async (peticion) => ({
    factura: await servicio.obtener(sesionDe(peticion).usuario, idDeRuta(peticion.params, factura)),
  }))

  app.get('/api/facturas-proveedor/:id/pdf', { preHandler: puedeVer }, async (peticion, respuesta) =>
    enviarArchivo(respuesta, await servicio.pdfDe(idDeRuta(peticion.params, factura))),
  )

  app.get('/api/facturas-proveedor/:id/xml', { preHandler: puedeVer }, async (peticion, respuesta) =>
    enviarArchivo(respuesta, await servicio.xmlDe(idDeRuta(peticion.params, factura))),
  )

  app.post('/api/facturas-proveedor/:id/orden', { preHandler: puedeConciliar }, async (peticion) => {
    const id = idDeRuta(peticion.params, factura)
    const { ordenId } = validar(esquemaAsignarOrden, peticion.body)
    return { factura: await servicio.asignarOrden(sesionDe(peticion).usuario, id, ordenId) }
  })

  app.post('/api/facturas-proveedor/:id/revision', { preHandler: puedeConciliar }, async (peticion) => {
    const id = idDeRuta(peticion.params, factura)
    const datos = validar(esquemaRevision, peticion.body)
    return { factura: await servicio.revisar(sesionDe(peticion).usuario, id, datos) }
  })

  // Bloque "Facturas de proveedor" de una orden: una por proveedor, con las que ya llegaron.
  app.get('/api/ordenes/:id/facturas-proveedor', { preHandler: puedeVer }, async (peticion) => ({
    proveedores: await servicio.deOrden(sesionDe(peticion).usuario, idDeRuta(peticion.params, 'la orden de pedido')),
  }))
}
