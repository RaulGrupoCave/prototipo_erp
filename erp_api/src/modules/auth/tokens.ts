import { createHash, randomBytes } from 'node:crypto'
import { jwtVerify, SignJWT } from 'jose'
import { env } from '../../config/env.ts'

export interface ConfigAuth {
  /** Secreto de firma de los JWT de acceso (HS256). */
  secreto: Uint8Array
  /** Vida del JWT de acceso. */
  accesoSegundos: number
  /** Vida máxima de la sesión (refresh token). */
  sesionSegundos: number
  /** Intentos fallidos consecutivos que bloquean al usuario. */
  maxIntentos: number
  /** Cookies solo por HTTPS (producción). */
  cookiesSeguras: boolean
}

const EMISOR = 'positronics-erp'

// Sin JWT_SECRET (desarrollo y pruebas) se usa un secreto aleatorio que vive solo en
// memoria: al reiniciar la API los JWT anteriores dejan de valer y el navegador los
// renueva solo con su refresh token. En producción la variable es obligatoria (env.ts).
let secretoEfimero: Uint8Array | undefined

export function configAuthDesdeEnv(): ConfigAuth {
  const secreto = env.JWT_SECRET
    ? new TextEncoder().encode(env.JWT_SECRET)
    : (secretoEfimero ??= new Uint8Array(randomBytes(48)))
  return {
    secreto,
    accesoSegundos: env.AUTH_ACCESO_MINUTOS * 60,
    sesionSegundos: env.AUTH_SESION_HORAS * 3600,
    maxIntentos: env.AUTH_MAX_INTENTOS,
    cookiesSeguras: env.NODE_ENV === 'production',
  }
}

export interface DatosAcceso {
  usuarioId: number
  sesionId: number
}

export function firmarAcceso(config: ConfigAuth, datos: DatosAcceso, ahora: Date): Promise<string> {
  return new SignJWT({ sid: datos.sesionId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuer(EMISOR)
    .setSubject(String(datos.usuarioId))
    .setIssuedAt(ahora)
    .setExpirationTime(new Date(ahora.getTime() + config.accesoSegundos * 1000))
    .sign(config.secreto)
}

/** Devuelve los datos del JWT, o `null` si es inválido, fue alterado o ya venció. */
export async function verificarAcceso(config: ConfigAuth, token: string, ahora: Date): Promise<DatosAcceso | null> {
  try {
    const { payload } = await jwtVerify(token, config.secreto, {
      algorithms: ['HS256'],
      issuer: EMISOR,
      currentDate: ahora,
    })
    const usuarioId = Number(payload.sub)
    const sesionId = payload.sid
    if (!Number.isSafeInteger(usuarioId) || typeof sesionId !== 'number') return null
    return { usuarioId, sesionId }
  } catch {
    return null
  }
}

/** En la base solo se guarda el hash del refresh token, nunca el token. */
export function hashTokenRefresco(token: string): string {
  return createHash('sha256').update(token).digest('hex')
}

export function nuevoTokenRefresco(): { token: string; hash: string } {
  const token = randomBytes(32).toString('base64url')
  return { token, hash: hashTokenRefresco(token) }
}
