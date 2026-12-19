import { noEncontrado } from '../../comun/errores.ts'
import type { Db } from '../../db/conexion.ts'
import type { UsuarioSesion } from '../auth/permisos.ts'
import * as repo from './notificaciones.repository.ts'

/** Cuántas notificaciones muestra la campana (las más recientes). */
const LIMITE = 50

const aNotificacion = (fila: repo.FilaNotificacion) => ({
  id: fila.id,
  tipo: fila.tipo,
  titulo: fila.titulo,
  mensaje: fila.mensaje,
  /** A qué lleva el aviso: el front arma el enlace (p. ej. `ordenes_pedido` → la orden). */
  entidad: fila.entidad,
  entidadId: fila.entidad_id,
  leida: fila.leida,
  creadaEn: fila.created_at,
})

/**
 * Avisos dentro de la aplicación (campana, PLAN 5.5). Cada usuario solo ve y marca
 * los suyos. Los avisos los crean otros módulos con `notificar`.
 */
export function crearServicioNotificaciones({ db }: { db: Db }) {
  async function bandeja(usuario: UsuarioSesion) {
    const [filas, noLeidas] = await Promise.all([
      repo.listarNotificaciones(db, usuario.id, LIMITE),
      repo.contarNoLeidas(db, usuario.id),
    ])
    return { notificaciones: filas.map(aNotificacion), noLeidas }
  }

  return {
    /** Deja un aviso a un usuario. Acepta la transacción de quien lo origina. */
    notificar: (trx: Db, nueva: repo.NotificacionNueva) => repo.insertarNotificacion(trx, nueva),

    /** Las últimas notificaciones del usuario y cuántas tiene sin leer (el contador de la campana). */
    bandeja,

    async marcarLeida(usuario: UsuarioSesion, id: number) {
      // Una notificación ajena responde igual que una inexistente.
      if (!(await repo.marcarLeida(db, usuario.id, id))) throw noEncontrado('la notificación')
      return bandeja(usuario)
    },

    async marcarTodasLeidas(usuario: UsuarioSesion) {
      await repo.marcarTodasLeidas(db, usuario.id)
      return bandeja(usuario)
    },
  }
}

export type ServicioNotificaciones = ReturnType<typeof crearServicioNotificaciones>
