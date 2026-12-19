import type { Db } from '../../db/conexion.ts'

export interface NotificacionNueva {
  usuarioId: number
  /** Clase de aviso, p. ej. `CORREO_NO_ENVIADO` o `DESPACHO_APROBADO`. */
  tipo: string
  titulo: string
  mensaje: string
  /** A qué lleva el aviso, p. ej. `ordenes_pedido` + su id. */
  entidad?: string | null
  entidadId?: number | null
}

/** Deja un aviso en la campana de un usuario. Se puede llamar dentro de una transacción. */
export async function insertarNotificacion(db: Db, nueva: NotificacionNueva): Promise<void> {
  await db
    .insertInto('erp.notificaciones')
    .values({
      usuario_id: nueva.usuarioId,
      tipo: nueva.tipo,
      titulo: nueva.titulo,
      mensaje: nueva.mensaje,
      entidad: nueva.entidad ?? null,
      entidad_id: nueva.entidadId ?? null,
    })
    .execute()
}

/** Las más recientes primero. Siempre filtradas por usuario: nadie lee avisos ajenos. */
export function listarNotificaciones(db: Db, usuarioId: number, limite: number) {
  return db
    .selectFrom('erp.notificaciones')
    .select(['id', 'tipo', 'titulo', 'mensaje', 'entidad', 'entidad_id', 'leida', 'created_at'])
    .where('usuario_id', '=', usuarioId)
    .orderBy('id', 'desc')
    .limit(limite)
    .execute()
}

export type FilaNotificacion = Awaited<ReturnType<typeof listarNotificaciones>>[number]

export async function contarNoLeidas(db: Db, usuarioId: number): Promise<number> {
  const fila = await db
    .selectFrom('erp.notificaciones')
    .select((eb) => eb.fn.countAll<string>().as('total'))
    .where('usuario_id', '=', usuarioId)
    .where('leida', '=', false)
    .executeTakeFirstOrThrow()
  return Number(fila.total)
}

/** `false` si esa notificación no existe o es de otro usuario. */
export async function marcarLeida(db: Db, usuarioId: number, id: number): Promise<boolean> {
  const fila = await db
    .updateTable('erp.notificaciones')
    .set({ leida: true })
    .where('id', '=', id)
    .where('usuario_id', '=', usuarioId)
    .returning('id')
    .executeTakeFirst()
  return fila !== undefined
}

export async function marcarTodasLeidas(db: Db, usuarioId: number): Promise<void> {
  await db
    .updateTable('erp.notificaciones')
    .set({ leida: true })
    .where('usuario_id', '=', usuarioId)
    .where('leida', '=', false)
    .execute()
}
