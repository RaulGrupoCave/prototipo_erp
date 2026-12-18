import { randomBytes } from 'node:crypto'
import argon2 from 'argon2'

/** Longitud mínima de una contraseña (la misma que exige `SEED_PASSWORD_USUARIOS`). */
export const CONTRASENA_MIN = 8
export const CONTRASENA_MAX = 200

export function hashContrasena(clave: string): Promise<string> {
  return argon2.hash(clave, { type: argon2.argon2id })
}

export async function verificarContrasena(hash: string, clave: string): Promise<boolean> {
  try {
    return await argon2.verify(hash, clave)
  } catch {
    return false
  }
}

let hashSenuelo: Promise<string> | undefined

/**
 * Gasta el mismo tiempo que una verificación real. Se usa cuando el usuario no
 * existe o está inactivo, para que el tiempo de respuesta no lo delate.
 */
export async function verificarSenuelo(clave: string): Promise<void> {
  hashSenuelo ??= hashContrasena(randomBytes(16).toString('hex'))
  await verificarContrasena(await hashSenuelo, clave)
}
