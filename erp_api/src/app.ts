import cookie from '@fastify/cookie'
import Fastify, { type FastifyInstance } from 'fastify'
import { sql } from 'kysely'
import { cuerpoDeError, ErrorApp } from './comun/errores.ts'
import { env } from './config/env.ts'
import type { Db } from './db/conexion.ts'
import { rutasAuth } from './modules/auth/auth.routes.ts'
import { crearServicioAuth } from './modules/auth/auth.service.ts'
import { crearGuardas } from './modules/auth/autorizacion.ts'
import { type ConfigAuth, configAuthDesdeEnv } from './modules/auth/tokens.ts'
import { crearCatalogoLocal } from './modules/catalogo/catalogo.local.ts'
import type { CatalogoProvider } from './modules/catalogo/catalogo.provider.ts'
import { rutasCatalogo } from './modules/catalogo/catalogo.routes.ts'
import { crearServicioCatalogo } from './modules/catalogo/catalogo.service.ts'
import { rutasClientes } from './modules/clientes/clientes.routes.ts'
import { crearServicioClientes } from './modules/clientes/clientes.service.ts'
import { rutasCotizaciones } from './modules/cotizaciones/cotizaciones.routes.ts'
import { crearServicioCotizaciones } from './modules/cotizaciones/cotizaciones.service.ts'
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
}

/** Construye la aplicación (sin abrir el puerto) para poder probarla. */
export function crearApp({
  db,
  auth,
  reloj = () => new Date(),
  catalogo = crearCatalogoLocal(db),
  sri = adaptadorSriDesdeEnv(),
}: Dependencias): FastifyInstance {
  const app = Fastify({ logger: false })
  const config: ConfigAuth = { ...configAuthDesdeEnv(), ...auth }

  app.register(cookie)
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
  rutasCotizaciones(app, { servicio: crearServicioCotizaciones({ db, catalogo, clientes: servicioClientes }), guardas })
  rutasOrdenes(app, { servicio: crearServicioOrdenes({ db }), guardas })

  return app
}
