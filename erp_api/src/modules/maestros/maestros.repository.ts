import { sql } from 'kysely'
import type { Db } from '../../db/conexion.ts'
import type { CodigoRol } from '../auth/permisos.ts'

/** Tipos de cliente que se pueden asignar (solo los activos). */
export function listarTiposCliente(db: Db) {
  return db.selectFrom('erp.tipos_cliente').select(['id', 'nombre']).where('activo', '=', true).orderBy('nombre').execute()
}

export async function existeTipoClienteActivo(db: Db, id: number): Promise<boolean> {
  const fila = await db
    .selectFrom('erp.tipos_cliente')
    .select('id')
    .where('id', '=', id)
    .where('activo', '=', true)
    .executeTakeFirst()
  return fila !== undefined
}

/** Formas de pago que Finanzas puede elegir al registrar un pago (solo las activas). */
export function listarFormasPago(db: Db) {
  return db.selectFrom('erp.formas_pago').select(['id', 'nombre']).where('activo', '=', true).orderBy('nombre').execute()
}

export function obtenerFormaPagoActiva(db: Db, id: number) {
  return db.selectFrom('erp.formas_pago').select(['id', 'nombre']).where('id', '=', id).where('activo', '=', true).executeTakeFirst()
}

function consultaBodegas(db: Db) {
  return db
    .selectFrom('erp.bodegas as b')
    .leftJoin('erp.usuarios as e', 'e.id', 'b.encargado_usuario_id')
    .select([
      'b.id',
      'b.codigo',
      'b.nombre',
      'b.direccion',
      'b.es_default',
      'b.encargado_usuario_id',
      'e.nombre as encargado_nombre',
    ])
}

/** Bodegas activas: primero la que se precarga (por defecto), luego por código. */
export function listarBodegas(db: Db) {
  return consultaBodegas(db).where('b.activo', '=', true).orderBy('b.es_default', 'desc').orderBy('b.codigo').execute()
}

export function obtenerBodegaActiva(db: Db, id: number) {
  return consultaBodegas(db).where('b.id', '=', id).where('b.activo', '=', true).executeTakeFirst()
}

export type FilaBodega = Awaited<ReturnType<typeof listarBodegas>>[number]

export async function existeBodegaConNombre(db: Db, nombre: string): Promise<boolean> {
  const fila = await db
    .selectFrom('erp.bodegas')
    .select('id')
    .where(sql<boolean>`lower(btrim(nombre)) = lower(${nombre})`)
    .executeTakeFirst()
  return fila !== undefined
}

/**
 * Siguiente código `BOD-NN`. Se pide un candado de transacción para que dos altas a la
 * vez no calculen el mismo número.
 */
export async function siguienteCodigoDeBodega(trx: Db): Promise<string> {
  await sql`SELECT pg_advisory_xact_lock(hashtext('erp.bodegas.codigo'))`.execute(trx)
  const { rows } = await sql<{ ultimo: number }>`
    SELECT COALESCE(max(substring(codigo from '^BOD-([0-9]+)$')::int), 0) AS ultimo FROM erp.bodegas
  `.execute(trx)
  return `BOD-${String((rows[0]?.ultimo ?? 0) + 1).padStart(2, '0')}`
}

export async function insertarBodega(
  trx: Db,
  datos: { codigo: string; nombre: string; direccion: string | null; encargado_usuario_id: number },
): Promise<number> {
  const fila = await trx.insertInto('erp.bodegas').values(datos).returning('id').executeTakeFirstOrThrow()
  return fila.id
}

/** Usuarios activos que tienen el rol indicado (vendedores, encargados de bodega…). */
export function listarUsuariosConRol(db: Db, rol: CodigoRol) {
  return db
    .selectFrom('erp.usuarios as u')
    .select(['u.id', 'u.nombre'])
    .where('u.activo', '=', true)
    .where((eb) =>
      eb.exists(
        eb
          .selectFrom('erp.usuario_roles as ur')
          .innerJoin('erp.roles as r', 'r.id', 'ur.rol_id')
          .select('ur.usuario_id')
          .whereRef('ur.usuario_id', '=', 'u.id')
          .where('r.codigo', '=', rol),
      ),
    )
    .orderBy('u.nombre')
    .orderBy('u.id')
    .execute()
}

export async function esUsuarioActivoConRol(db: Db, usuarioId: number, rol: CodigoRol): Promise<boolean> {
  const fila = await db
    .selectFrom('erp.usuarios as u')
    .innerJoin('erp.usuario_roles as ur', 'ur.usuario_id', 'u.id')
    .innerJoin('erp.roles as r', 'r.id', 'ur.rol_id')
    .select('u.id')
    .where('u.id', '=', usuarioId)
    .where('u.activo', '=', true)
    .where('r.codigo', '=', rol)
    .executeTakeFirst()
  return fila !== undefined
}
