import type { FastifyRequest } from 'fastify'
import { noAutenticado, sinPermiso } from '../../comun/errores.ts'
import type { ServicioAuth, SesionActual } from './auth.service.ts'
import { type CodigoPermiso, tienePermiso } from './permisos.ts'

export const COOKIE_ACCESO = 'erp_acceso'
export const COOKIE_REFRESCO = 'erp_refresco'

declare module 'fastify' {
  interface FastifyRequest {
    /** Usuario y sesión de la petición; lo llenan las guardas. `null` en rutas públicas. */
    sesion: SesionActual | null
  }
}

/**
 * Guardas para usar como `preHandler` de una ruta:
 *
 *   app.post('/api/…', { preHandler: guardas.requierePermiso('despacho.aprobar') }, …)
 */
export function crearGuardas(servicio: ServicioAuth) {
  /** Exige una sesión válida (401 si no la hay). */
  async function autenticar(peticion: FastifyRequest): Promise<void> {
    peticion.sesion = await servicio.autenticar(peticion.cookies[COOKIE_ACCESO])
  }

  /**
   * Exige sesión (401) y al menos UNO de los permisos indicados (403).
   * Los permisos del usuario son la unión de los de todos sus roles (D20).
   */
  function requierePermiso(...algunoDe: [CodigoPermiso, ...CodigoPermiso[]]) {
    return async function verificarPermiso(peticion: FastifyRequest): Promise<void> {
      await autenticar(peticion)
      if (!tienePermiso(sesionDe(peticion).usuario, ...algunoDe)) throw sinPermiso()
    }
  }

  return { autenticar, requierePermiso }
}

export type Guardas = ReturnType<typeof crearGuardas>

/** Sesión de una ruta protegida por una guarda. */
export function sesionDe(peticion: FastifyRequest): SesionActual {
  if (!peticion.sesion) throw noAutenticado()
  return peticion.sesion
}
