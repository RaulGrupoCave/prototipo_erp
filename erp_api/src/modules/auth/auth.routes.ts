import type { FastifyInstance, FastifyReply, FastifyRequest } from 'fastify'
import { z } from 'zod'
import { validar } from '../../comun/validacion.ts'
import type { ContextoPeticion, ServicioAuth, SesionAbierta } from './auth.service.ts'
import { COOKIE_ACCESO, COOKIE_REFRESCO, type Guardas, sesionDe } from './autorizacion.ts'
import { CONTRASENA_MAX } from './contrasenas.ts'
import type { ConfigAuth } from './tokens.ts'

const esquemaLogin = z.object({
  username: z.string('Ingresa tu usuario').trim().min(1, 'Ingresa tu usuario').max(100, 'Usuario no válido'),
  password: z
    .string('Ingresa tu contraseña')
    .min(1, 'Ingresa tu contraseña')
    .max(CONTRASENA_MAX, 'Contraseña no válida'),
})

// El JWT de acceso viaja a toda la API; el refresh token solo a las rutas de sesión.
const RUTA_ACCESO = '/api'
const RUTA_REFRESCO = '/api/auth'

export interface DependenciasRutasAuth {
  servicio: ServicioAuth
  guardas: Guardas
  config: ConfigAuth
}

export function rutasAuth(app: FastifyInstance, { servicio, guardas, config }: DependenciasRutasAuth): void {
  // httpOnly: el JavaScript de la página no puede leer los tokens.
  // SameSite=Strict: otros sitios no pueden hacer peticiones con la sesión del usuario (CSRF).
  const base = { httpOnly: true, sameSite: 'strict', secure: config.cookiesSeguras } as const

  function ponerCookies(respuesta: FastifyReply, sesion: SesionAbierta): void {
    respuesta.setCookie(COOKIE_ACCESO, sesion.acceso, { ...base, path: RUTA_ACCESO, maxAge: config.accesoSegundos })
    respuesta.setCookie(COOKIE_REFRESCO, sesion.refresco, { ...base, path: RUTA_REFRESCO, expires: sesion.expiraEn })
  }

  function quitarCookies(respuesta: FastifyReply): void {
    respuesta.clearCookie(COOKIE_ACCESO, { ...base, path: RUTA_ACCESO })
    respuesta.clearCookie(COOKIE_REFRESCO, { ...base, path: RUTA_REFRESCO })
  }

  const contextoDe = (peticion: FastifyRequest): ContextoPeticion => ({
    ip: peticion.ip || null,
    userAgent: peticion.headers['user-agent']?.slice(0, 300) ?? null,
  })

  app.post('/api/auth/login', async (peticion, respuesta) => {
    const credenciales = validar(esquemaLogin, peticion.body)
    const sesion = await servicio.login(credenciales, contextoDe(peticion))
    ponerCookies(respuesta, sesion)
    return { usuario: sesion.usuario }
  })

  app.post('/api/auth/refresh', async (peticion, respuesta) => {
    try {
      const sesion = await servicio.refrescar(peticion.cookies[COOKIE_REFRESCO])
      ponerCookies(respuesta, sesion)
      return { usuario: sesion.usuario }
    } catch (error) {
      quitarCookies(respuesta)
      throw error
    }
  })

  app.post('/api/auth/logout', async (peticion, respuesta) => {
    await servicio.logout(peticion.cookies[COOKIE_REFRESCO])
    quitarCookies(respuesta)
    return respuesta.code(204).send()
  })

  /** Usuario de la sesión, con sus roles y permisos (el front arma el menú con esto). */
  app.get('/api/auth/yo', { preHandler: guardas.autenticar }, async (peticion) => ({
    usuario: sesionDe(peticion).usuario,
  }))
}
