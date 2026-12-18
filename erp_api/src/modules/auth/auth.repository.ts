import { sql } from 'kysely'
import type { Db } from '../../db/conexion.ts'
import type { CodigoPermiso, CodigoRol, UsuarioSesion } from './permisos.ts'

export function buscarUsuarioPorUsername(db: Db, username: string) {
  return db
    .selectFrom('erp.usuarios')
    .select(['id', 'username', 'password_hash', 'activo', 'intentos_fallidos'])
    .where('username', '=', username)
    .executeTakeFirst()
}

/** Suma un intento fallido de forma atómica y devuelve el total acumulado. */
export async function sumarIntentoFallido(db: Db, usuarioId: number): Promise<number> {
  const fila = await db
    .updateTable('erp.usuarios')
    .set((eb) => ({ intentos_fallidos: eb('intentos_fallidos', '+', 1) }))
    .where('id', '=', usuarioId)
    .returning('intentos_fallidos')
    .executeTakeFirstOrThrow()
  return fila.intentos_fallidos
}

export async function registrarLoginExitoso(db: Db, usuarioId: number, ahora: Date): Promise<void> {
  await db
    .updateTable('erp.usuarios')
    .set({ intentos_fallidos: 0, ultimo_login: ahora })
    .where('id', '=', usuarioId)
    .execute()
}

export async function crearSesion(
  db: Db,
  datos: { usuarioId: number; hashRefresco: string; expiraEn: Date; ip: string | null; userAgent: string | null },
): Promise<number> {
  const fila = await db
    .insertInto('erp.sesiones')
    .values({
      usuario_id: datos.usuarioId,
      refresh_token_hash: datos.hashRefresco,
      expira_en: datos.expiraEn,
      ip: datos.ip,
      user_agent: datos.userAgent,
    })
    .returning('id')
    .executeTakeFirstOrThrow()
  return fila.id
}

/** Sesión no revocada ni vencida, de un usuario activo, que corresponde a ese refresh token. */
export function buscarSesionVigente(db: Db, hashRefresco: string, ahora: Date) {
  return db
    .selectFrom('erp.sesiones as s')
    .innerJoin('erp.usuarios as u', 'u.id', 's.usuario_id')
    .select(['s.id', 's.usuario_id', 's.expira_en'])
    .where('s.refresh_token_hash', '=', hashRefresco)
    .where('s.revocada', '=', false)
    .where('s.expira_en', '>', ahora)
    .where('u.activo', '=', true)
    .executeTakeFirst()
}

/**
 * Cambia el refresh token de la sesión. Solo tiene efecto si el token anterior sigue
 * siendo el vigente: dos renovaciones simultáneas con el mismo token no pasan ambas.
 */
export async function rotarSesion(
  db: Db,
  sesionId: number,
  hashAnterior: string,
  hashNuevo: string,
): Promise<boolean> {
  const resultado = await db
    .updateTable('erp.sesiones')
    .set({ refresh_token_hash: hashNuevo })
    .where('id', '=', sesionId)
    .where('refresh_token_hash', '=', hashAnterior)
    .where('revocada', '=', false)
    .executeTakeFirst()
  return resultado.numUpdatedRows > 0n
}

export async function revocarSesionPorHash(db: Db, hashRefresco: string): Promise<void> {
  await db
    .updateTable('erp.sesiones')
    .set({ revocada: true })
    .where('refresh_token_hash', '=', hashRefresco)
    .where('revocada', '=', false)
    .execute()
}

export async function revocarSesionesDeUsuario(db: Db, usuarioId: number, exceptoSesionId?: number): Promise<void> {
  let consulta = db
    .updateTable('erp.sesiones')
    .set({ revocada: true })
    .where('usuario_id', '=', usuarioId)
    .where('revocada', '=', false)
  if (exceptoSesionId !== undefined) consulta = consulta.where('id', '<>', exceptoSesionId)
  await consulta.execute()
}

/**
 * Usuario de la sesión con sus roles y la UNIÓN de los permisos de todos ellos (D20).
 * No devuelve nada si el usuario está inactivo o la sesión fue revocada o venció,
 * así que desactivar a un usuario o cerrar su sesión tiene efecto inmediato.
 */
export async function cargarUsuarioSesion(
  db: Db,
  usuarioId: number,
  sesionId: number,
  ahora: Date,
): Promise<UsuarioSesion | undefined> {
  const { rows } = await sql<{
    id: number
    username: string
    nombre: string
    email: string
    roles: CodigoRol[]
    permisos: CodigoPermiso[]
  }>`
    SELECT u.id, u.username, u.nombre, u.email,
      COALESCE((
        SELECT array_agg(r.codigo ORDER BY r.id)
        FROM erp.usuario_roles ur
        JOIN erp.roles r ON r.id = ur.rol_id
        WHERE ur.usuario_id = u.id
      ), '{}') AS roles,
      COALESCE((
        SELECT array_agg(DISTINCT p.codigo ORDER BY p.codigo)
        FROM erp.usuario_roles ur
        JOIN erp.rol_permisos rp ON rp.rol_id = ur.rol_id
        JOIN erp.permisos p ON p.id = rp.permiso_id
        WHERE ur.usuario_id = u.id
      ), '{}') AS permisos
    FROM erp.usuarios u
    JOIN erp.sesiones s ON s.usuario_id = u.id
    WHERE u.id = ${usuarioId} AND u.activo
      AND s.id = ${sesionId} AND NOT s.revocada AND s.expira_en > ${ahora}
  `.execute(db)
  return rows[0]
}
