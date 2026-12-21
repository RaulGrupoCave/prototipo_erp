import { sql } from 'kysely'
import type { Db } from '../../db/conexion.ts'
import type { CodigoRol } from '../auth/permisos.ts'

export interface FilaUsuario {
  id: number
  username: string
  nombre: string
  email: string
  telefono: string | null
  activo: boolean
  intentos_fallidos: number
  ultimo_login: Date | null
  created_at: Date
  roles: CodigoRol[]
}

// Nunca se selecciona `password_hash`: el hash no sale de la base hacia la API.
function consultaUsuarios(id?: number) {
  return sql<FilaUsuario>`
    SELECT u.id, u.username, u.nombre, u.email, u.telefono, u.activo, u.intentos_fallidos, u.ultimo_login, u.created_at,
      COALESCE((
        SELECT array_agg(r.codigo ORDER BY r.id)
        FROM erp.usuario_roles ur
        JOIN erp.roles r ON r.id = ur.rol_id
        WHERE ur.usuario_id = u.id
      ), '{}') AS roles
    FROM erp.usuarios u
    ${id === undefined ? sql`` : sql`WHERE u.id = ${id}`}
    ORDER BY u.nombre, u.id
  `
}

export async function listarUsuarios(db: Db): Promise<FilaUsuario[]> {
  return (await consultaUsuarios().execute(db)).rows
}

export async function obtenerUsuario(db: Db, id: number): Promise<FilaUsuario | undefined> {
  return (await consultaUsuarios(id).execute(db)).rows[0]
}

export function listarRoles(db: Db) {
  return db.selectFrom('erp.roles').select(['id', 'codigo', 'nombre']).orderBy('id').execute()
}

export async function existeUsername(db: Db, username: string): Promise<boolean> {
  const fila = await db.selectFrom('erp.usuarios').select('id').where('username', '=', username).executeTakeFirst()
  return fila !== undefined
}

export async function insertarUsuario(
  db: Db,
  datos: { username: string; nombre: string; email: string; telefono: string | null; password_hash: string },
): Promise<number> {
  const fila = await db.insertInto('erp.usuarios').values(datos).returning('id').executeTakeFirstOrThrow()
  return fila.id
}

export async function actualizarUsuario(
  db: Db,
  id: number,
  cambios: { nombre?: string; email?: string; telefono?: string | null; activo?: boolean; password_hash?: string; intentos_fallidos?: number },
): Promise<void> {
  await db.updateTable('erp.usuarios').set(cambios).where('id', '=', id).execute()
}

/** Deja al usuario exactamente con los roles indicados. */
export async function reemplazarRoles(db: Db, usuarioId: number, codigos: readonly CodigoRol[]): Promise<void> {
  await db.deleteFrom('erp.usuario_roles').where('usuario_id', '=', usuarioId).execute()
  await db
    .insertInto('erp.usuario_roles')
    .columns(['usuario_id', 'rol_id'])
    .expression((eb) =>
      eb
        .selectFrom('erp.roles')
        .select([sql<number>`${usuarioId}`.as('usuario_id'), 'id'])
        .where('codigo', 'in', codigos),
    )
    .execute()
}
