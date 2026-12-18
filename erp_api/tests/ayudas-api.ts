import { randomBytes } from 'node:crypto'
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify'
import { crearApp, type Dependencias } from '../src/app.ts'
import { crearDb, crearPool, type Db } from '../src/db/conexion.ts'
import { COOKIE_ACCESO } from '../src/modules/auth/autorizacion.ts'
import { hashContrasena } from '../src/modules/auth/contrasenas.ts'
import type { UsuarioSesion } from '../src/modules/auth/permisos.ts'
import { USUARIOS } from '../src/seeds/datos.ts'

/** Contraseña de los usuarios de ejemplo durante las pruebas: aleatoria y solo en memoria. */
export const CLAVE = randomBytes(12).toString('base64url')

export interface Entorno {
  app: FastifyInstance
  db: Db
  cerrar: () => Promise<void>
}

/** API real (misma `crearApp` que usa el servidor) contra la base de pruebas. */
export async function prepararApi(opciones: Omit<Dependencias, 'db'> = {}): Promise<Entorno> {
  const db = crearDb(crearPool())
  const app = crearApp({ db, ...opciones })
  await app.ready()
  return {
    app,
    db,
    cerrar: async () => {
      await app.close()
      await db.destroy()
    },
  }
}

let hashDeClave: Promise<string> | undefined

/**
 * Deja a los usuarios de ejemplo activos, sin bloqueo, sin sesiones y con la contraseña
 * de las pruebas (el seed les pone una aleatoria que nadie conoce).
 */
export async function restablecerUsuarios(db: Db): Promise<void> {
  hashDeClave ??= hashContrasena(CLAVE)
  await db
    .updateTable('erp.usuarios')
    .set({ password_hash: await hashDeClave, activo: true, intentos_fallidos: 0 })
    .where('username', 'in', USUARIOS.map((u) => u.username))
    .execute()
  await db.deleteFrom('erp.sesiones').execute()
}

export type Cookies = Record<string, string>

export function cookiesDe(respuesta: LightMyRequestResponse): Cookies {
  return Object.fromEntries(respuesta.cookies.map((c) => [c.name, c.value]))
}

export function login(app: FastifyInstance, username: string, password: string = CLAVE) {
  return app.inject({ method: 'POST', url: '/api/auth/login', payload: { username, password } })
}

/** Inicia sesión y devuelve las cookies. Falla si el login no responde 200. */
export async function iniciarSesion(app: FastifyInstance, username: string, password: string = CLAVE): Promise<Cookies> {
  const respuesta = await login(app, username, password)
  if (respuesta.statusCode !== 200) {
    throw new Error(`No se pudo iniciar sesión como ${username}: ${respuesta.statusCode} ${respuesta.body}`)
  }
  return cookiesDe(respuesta)
}

/**
 * Petición como lo haría el navegador fuera de `/api/auth`: solo viaja el JWT de acceso
 * (el refresh token tiene `Path=/api/auth`).
 */
export function pedir(
  app: FastifyInstance,
  cookies: Cookies | null,
  method: NonNullable<InjectOptions['method']>,
  url: string,
  payload?: Record<string, unknown>,
) {
  const acceso = cookies?.[COOKIE_ACCESO]
  return app.inject({
    method,
    url,
    ...(payload === undefined ? {} : { payload }),
    ...(acceso === undefined ? {} : { cookies: { [COOKIE_ACCESO]: acceso } }),
  })
}

export async function yo(app: FastifyInstance, cookies: Cookies): Promise<UsuarioSesion> {
  const respuesta = await pedir(app, cookies, 'GET', '/api/auth/yo')
  if (respuesta.statusCode !== 200) throw new Error(`/api/auth/yo respondió ${respuesta.statusCode}`)
  return (respuesta.json() as { usuario: UsuarioSesion }).usuario
}

export interface ErrorApi {
  error: { codigo: string; mensaje: string; campos?: Record<string, string> }
}
