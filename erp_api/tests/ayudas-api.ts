import { randomBytes } from 'node:crypto'
import type { FastifyInstance, InjectOptions, LightMyRequestResponse } from 'fastify'
import { crearApp, type Dependencias } from '../src/app.ts'
import { crearDb, crearPool, type Db } from '../src/db/conexion.ts'
import { COOKIE_ACCESO } from '../src/modules/auth/autorizacion.ts'
import { hashContrasena } from '../src/modules/auth/contrasenas.ts'
import type { MensajeCorreo, TransporteCorreo } from '../src/modules/correo/transporte.ts'
import type { UsuarioSesion } from '../src/modules/auth/permisos.ts'
import { USUARIOS } from '../src/seeds/datos.ts'

/** Contraseña de los usuarios de ejemplo durante las pruebas: aleatoria y solo en memoria. */
export const CLAVE = randomBytes(12).toString('base64url')

/** Correo de las pruebas: no sale nada a la red; lo "enviado" queda en memoria para revisarlo. */
export interface CorreoDePrueba extends TransporteCorreo {
  enviados: MensajeCorreo[]
  /** Si devuelve un texto, el envío de ese mensaje falla con ese motivo (servidor de correo caído…). */
  fallarSi: ((mensaje: MensajeCorreo) => string | null) | null
}

export function crearCorreoDePrueba(): CorreoDePrueba {
  const correo: CorreoDePrueba = {
    enviados: [],
    fallarSi: null,
    async enviar(mensaje) {
      const motivo = correo.fallarSi?.(mensaje) ?? null
      if (motivo !== null) throw new Error(motivo)
      correo.enviados.push(mensaje)
    },
  }
  return correo
}

export interface Entorno {
  app: FastifyInstance
  db: Db
  /** Lo que la API "envió" por correo durante la prueba. */
  correo: CorreoDePrueba
  cerrar: () => Promise<void>
}

/**
 * API real (misma `crearApp` que usa el servidor) contra la base de pruebas. El correo
 * nunca sale a la red: va al transporte en memoria de `entorno.correo`.
 */
export async function prepararApi(opciones: Omit<Dependencias, 'db' | 'correo'> = {}): Promise<Entorno> {
  const db = crearDb(crearPool())
  const correo = crearCorreoDePrueba()
  const app = crearApp({ db, correo, ...opciones })
  await app.ready()
  return {
    app,
    db,
    correo,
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

export interface ArchivoDePrueba {
  nombre: string
  /** Tipo que DECLARA el navegador; la API no se fía de él. */
  mime: string
  contenido: Buffer
}

/**
 * Petición con un formulario `multipart/form-data`, como la envía el navegador al subir
 * un archivo: los campos de texto y, si se indica, el archivo en el campo `campoArchivo`.
 */
export function pedirConArchivo(
  app: FastifyInstance,
  cookies: Cookies | null,
  url: string,
  campos: Record<string, string>,
  archivo?: ArchivoDePrueba | null,
  campoArchivo = 'comprobante',
) {
  const limite = `----prueba${randomBytes(8).toString('hex')}`
  const partes: Buffer[] = Object.entries(campos).map(([nombre, valor]) =>
    Buffer.from(`--${limite}\r\nContent-Disposition: form-data; name="${nombre}"\r\n\r\n${valor}\r\n`),
  )
  if (archivo) {
    partes.push(
      Buffer.from(
        `--${limite}\r\nContent-Disposition: form-data; name="${campoArchivo}"; filename="${archivo.nombre}"\r\n` +
          `Content-Type: ${archivo.mime}\r\n\r\n`,
      ),
      archivo.contenido,
      Buffer.from('\r\n'),
    )
  }
  partes.push(Buffer.from(`--${limite}--\r\n`))

  const acceso = cookies?.[COOKIE_ACCESO]
  return app.inject({
    method: 'POST',
    url,
    payload: Buffer.concat(partes),
    headers: { 'content-type': `multipart/form-data; boundary=${limite}` },
    ...(acceso === undefined ? {} : { cookies: { [COOKIE_ACCESO]: acceso } }),
  })
}

/** Formulario `multipart/form-data` con varios archivos, cada uno en su campo (carga manual de facturas). */
export function pedirConArchivos(
  app: FastifyInstance,
  cookies: Cookies | null,
  url: string,
  archivos: Record<string, ArchivoDePrueba | null | undefined>,
) {
  const limite = `----prueba${randomBytes(8).toString('hex')}`
  const partes: Buffer[] = []
  for (const [campo, archivo] of Object.entries(archivos)) {
    if (!archivo) continue
    partes.push(
      Buffer.from(
        `--${limite}\r\nContent-Disposition: form-data; name="${campo}"; filename="${archivo.nombre}"\r\n` +
          `Content-Type: ${archivo.mime}\r\n\r\n`,
      ),
      archivo.contenido,
      Buffer.from('\r\n'),
    )
  }
  partes.push(Buffer.from(`--${limite}--\r\n`))

  const acceso = cookies?.[COOKIE_ACCESO]
  return app.inject({
    method: 'POST',
    url,
    payload: Buffer.concat(partes),
    headers: { 'content-type': `multipart/form-data; boundary=${limite}` },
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
