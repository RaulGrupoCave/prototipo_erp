import cookie from '@fastify/cookie'
import multipart from '@fastify/multipart'
import Fastify, { type FastifyInstance } from 'fastify'
import { sql } from 'kysely'
import { cuerpoDeError, ErrorApp } from './comun/errores.ts'
import { env } from './config/env.ts'
import type { Db } from './db/conexion.ts'
import { iniciarRevisionDelBuzon } from './jobs/buzon-facturas.ts'
import { iniciarColaDeCorreos } from './jobs/cola-correos.ts'
import { type Almacen, crearAlmacen } from './modules/archivos/almacen.ts'
import { rutasAuth } from './modules/auth/auth.routes.ts'
import { crearServicioAuth } from './modules/auth/auth.service.ts'
import { crearGuardas } from './modules/auth/autorizacion.ts'
import { type ConfigAuth, configAuthDesdeEnv } from './modules/auth/tokens.ts'
import { rutasBodega } from './modules/bodega/bodega.routes.ts'
import { crearServicioBodega } from './modules/bodega/bodega.service.ts'
import { crearCatalogoLocal } from './modules/catalogo/catalogo.local.ts'
import type { CatalogoProvider } from './modules/catalogo/catalogo.provider.ts'
import { rutasCatalogo } from './modules/catalogo/catalogo.routes.ts'
import { crearServicioCatalogo } from './modules/catalogo/catalogo.service.ts'
import { rutasClientes } from './modules/clientes/clientes.routes.ts'
import { crearServicioClientes } from './modules/clientes/clientes.service.ts'
import { rutasContabilidad } from './modules/contabilidad/contabilidad.routes.ts'
import { crearServicioContabilidad } from './modules/contabilidad/contabilidad.service.ts'
import { type BuzonDeFacturas, crearBuzonImap } from './modules/correo/buzon.ts'
import { rutasCorreo } from './modules/correo/correo.routes.ts'
import { type ConfigCorreo, crearServicioCorreo } from './modules/correo/correo.service.ts'
import { crearTransporteSmtp, type TransporteCorreo } from './modules/correo/transporte.ts'
import { rutasCotizaciones } from './modules/cotizaciones/cotizaciones.routes.ts'
import { crearServicioCotizaciones } from './modules/cotizaciones/cotizaciones.service.ts'
import { rutasDocumentos } from './modules/documentos/documentos.routes.ts'
import { crearServicioDocumentos } from './modules/documentos/documentos.service.ts'
import { rutasFacturas } from './modules/facturas-proveedor/facturas.routes.ts'
import { crearServicioFacturas } from './modules/facturas-proveedor/facturas.service.ts'
import { rutasFinanzas } from './modules/finanzas/finanzas.routes.ts'
import { crearServicioFinanzas } from './modules/finanzas/finanzas.service.ts'
import { rutasHistorial } from './modules/historial/historial.routes.ts'
import { crearServicioHistorial } from './modules/historial/historial.service.ts'
import { rutasMaestros } from './modules/maestros/maestros.routes.ts'
import { crearServicioMaestros } from './modules/maestros/maestros.service.ts'
import { rutasNotificaciones } from './modules/notificaciones/notificaciones.routes.ts'
import { crearServicioNotificaciones } from './modules/notificaciones/notificaciones.service.ts'
import { rutasOrdenes } from './modules/ordenes/ordenes.routes.ts'
import { crearServicioOrdenes } from './modules/ordenes/ordenes.service.ts'
import type { AdaptadorSri } from './modules/sri/sri.adaptador.ts'
import { rutasSri } from './modules/sri/sri.routes.ts'
import { adaptadorSriDesdeEnv, crearServicioSri } from './modules/sri/sri.service.ts'
import { rutasUsuarios } from './modules/usuarios/usuarios.routes.ts'
import { crearServicioUsuarios } from './modules/usuarios/usuarios.service.ts'

export interface Dependencias {
  db: Db
  /** Ajustes de autenticación; por defecto salen del `.env`. Las pruebas los cambian. */
  auth?: Partial<ConfigAuth>
  /** Hora actual; las pruebas la adelantan para vencer tokens y sesiones. */
  reloj?: () => Date
  /** Catálogo de productos; por defecto el esquema `catalogo` de la misma base (`CatalogoLocal`). */
  catalogo?: CatalogoProvider
  /** Acceso al SRI; por defecto el que indique `SRI_MODO` (`mock` o `real`). */
  sri?: AdaptadorSri
  /** Por dónde sale el correo; por defecto SMTP según el `.env`. Las pruebas usan uno en memoria. */
  correo?: TransporteCorreo
  /** Ajustes del correo (remitente, intentos); por defecto salen del `.env`. */
  configCorreo?: Partial<ConfigCorreo>
  /** Dónde se guardan los archivos; por defecto la carpeta `ALMACENAMIENTO_DIR`. */
  almacen?: Almacen
  /**
   * Segundos entre reintentos automáticos de la cola de correos. Sin valor, no hay
   * reintento automático: lo activa el servidor (`server.ts`), no las pruebas.
   */
  reintentarCorreosCada?: number
  /** Buzón al que llegan las facturas de proveedor; por defecto IMAP según el `.env`. Las pruebas usan uno en memoria. */
  buzon?: BuzonDeFacturas
  /**
   * Segundos entre revisiones automáticas del buzón de facturas. Sin valor, solo se revisa
   * cuando alguien lo pide desde la app: lo activa el servidor (`server.ts`), no las pruebas.
   */
  revisarBuzonCada?: number
}

/** Construye la aplicación (sin abrir el puerto) para poder probarla. */
export function crearApp({
  db,
  auth,
  reloj = () => new Date(),
  catalogo = crearCatalogoLocal(db),
  sri = adaptadorSriDesdeEnv(),
  correo = crearTransporteSmtp(),
  configCorreo,
  almacen = crearAlmacen(),
  reintentarCorreosCada,
  buzon = crearBuzonImap(),
  revisarBuzonCada,
}: Dependencias): FastifyInstance {
  const app = Fastify({ logger: false })
  const config: ConfigAuth = { ...configAuthDesdeEnv(), ...auth }

  app.register(cookie)
  // Formularios con archivo (comprobantes de pago): un solo archivo por petición y con tope de tamaño (PLAN §8).
  app.register(multipart, { limits: { fileSize: env.ARCHIVO_MAX_MB * 1024 * 1024, files: 1, fields: 20 } })
  app.decorateRequest('sesion', null)

  // Todos los errores salen con el mismo formato: { error: { codigo, mensaje, campos? } }.
  app.setErrorHandler((error, _peticion, respuesta) => {
    if (error instanceof ErrorApp) return respuesta.code(error.estado).send(cuerpoDeError(error))

    // Errores del propio Fastify por una petición mal formada (JSON inválido, cuerpo muy grande…).
    const estado = (error as { statusCode?: unknown }).statusCode
    if (typeof estado === 'number' && estado >= 400 && estado < 500) {
      return respuesta.code(estado).send(cuerpoDeError(new ErrorApp(estado, 'PETICION_INVALIDA', 'La petición no es válida')))
    }

    // Lo inesperado se registra en el servidor; al cliente no se le dan detalles internos.
    if (env.NODE_ENV !== 'test') console.error(error)
    return respuesta.code(500).send(cuerpoDeError(new ErrorApp(500, 'ERROR_INTERNO', 'Ocurrió un error inesperado')))
  })
  app.setNotFoundHandler((_peticion, respuesta) =>
    respuesta.code(404).send(cuerpoDeError(new ErrorApp(404, 'NO_ENCONTRADO', 'La ruta no existe'))),
  )

  // Verificación de vida: la API responde y llega a la base de datos.
  app.get('/api/salud', async (_peticion, respuesta) => {
    try {
      await sql`SELECT 1`.execute(db)
      return { estado: 'ok', baseDeDatos: 'ok' }
    } catch {
      return respuesta.code(503).send({ estado: 'error', baseDeDatos: 'sin conexión' })
    }
  })

  const servicioAuth = crearServicioAuth({ db, config, reloj })
  const guardas = crearGuardas(servicioAuth)

  rutasAuth(app, { servicio: servicioAuth, guardas, config })
  rutasUsuarios(app, { servicio: crearServicioUsuarios({ db, config }), guardas })

  const servicioSri = crearServicioSri({ adaptador: sri, reloj })
  const servicioClientes = crearServicioClientes({ db, sri: servicioSri })
  rutasSri(app, { servicio: servicioSri, guardas })
  rutasClientes(app, { servicio: servicioClientes, guardas })
  rutasCatalogo(app, { servicio: crearServicioCatalogo({ catalogo }), guardas })

  // Documentos, correos y notificaciones (Fase 5).
  const servicioNotificaciones = crearServicioNotificaciones({ db })
  const servicioDocumentos = crearServicioDocumentos({ db, almacen })
  const servicioCorreo = crearServicioCorreo({
    db,
    transporte: correo,
    almacen,
    documentos: servicioDocumentos,
    notificaciones: servicioNotificaciones,
    ...(configCorreo ? { config: configCorreo } : {}),
    reloj,
  })
  rutasNotificaciones(app, { servicio: servicioNotificaciones, guardas })
  rutasDocumentos(app, { servicio: servicioDocumentos, guardas })
  rutasCorreo(app, { servicio: servicioCorreo, guardas })

  rutasCotizaciones(app, {
    servicio: crearServicioCotizaciones({
      db,
      catalogo,
      clientes: servicioClientes,
      correo: servicioCorreo,
      documentos: servicioDocumentos,
    }),
    guardas,
  })
  rutasOrdenes(app, { servicio: crearServicioOrdenes({ db }), guardas })

  // Contabilidad: registro del cliente de la orden y condición de pago (Fase 6).
  rutasMaestros(app, { servicio: crearServicioMaestros({ db }), guardas })
  rutasContabilidad(app, { servicio: crearServicioContabilidad({ db, clientes: servicioClientes }), guardas })

  // Finanzas: pagos con comprobante y aprobación del despacho, con aviso a Bodega (Fase 7).
  rutasFinanzas(app, {
    servicio: crearServicioFinanzas({ db, almacen, correo: servicioCorreo, notificaciones: servicioNotificaciones }),
    guardas,
  })

  // Bodega: bandeja de órdenes por despachar, orden de empaque y registro del despacho (Fase 8).
  rutasBodega(app, { servicio: crearServicioBodega({ db }), guardas })

  // Facturas de proveedor: buzón de correo, carga manual, asociación a la orden y conciliación (Fase 9).
  const servicioFacturas = crearServicioFacturas({
    db,
    almacen,
    catalogo,
    buzon,
    revisionAutomaticaMinutos: revisarBuzonCada === undefined ? null : Math.round(revisarBuzonCada / 60),
    reloj,
  })
  rutasFacturas(app, { servicio: servicioFacturas, guardas })

  // Historial: búsqueda de órdenes y su línea de tiempo, a partir de la auditoría (Fase 10).
  rutasHistorial(app, { servicio: crearServicioHistorial({ db }), guardas })

  if (revisarBuzonCada !== undefined) {
    const detenerBuzon = iniciarRevisionDelBuzon(servicioFacturas, revisarBuzonCada)
    app.addHook('onClose', async () => detenerBuzon())
  }
  if (reintentarCorreosCada !== undefined) {
    const detenerCola = iniciarColaDeCorreos(servicioCorreo, reintentarCorreosCada)
    app.addHook('onClose', async () => detenerCola())
  }
  app.addHook('onClose', async () => correo.cerrar?.())

  return app
}
