import type { Db } from '../../db/conexion.ts'
import type { ValorJson } from '../../db/tipos.generado.ts'

export interface RegistroAuditoria {
  /** Quién hizo el cambio; `null` si fue el propio sistema. */
  usuarioId: number | null
  /** Tabla afectada, p. ej. `usuarios`. */
  entidad: string
  entidadId: number | null
  /** P. ej. `CREAR`, `EDITAR`, `BLOQUEAR`. */
  accion: string
  antes?: ValorJson
  despues?: ValorJson
}

/**
 * Agrega una fila a `erp.auditoria` (tabla de solo inserción). Se llama dentro de la
 * misma transacción que el cambio, para que nunca quede un cambio sin su registro.
 * Nunca se guardan contraseñas ni hashes.
 */
export async function registrarAuditoria(db: Db, registro: RegistroAuditoria): Promise<void> {
  await db
    .insertInto('erp.auditoria')
    .values({
      usuario_id: registro.usuarioId,
      entidad: registro.entidad,
      entidad_id: registro.entidadId,
      accion: registro.accion,
      datos_antes: registro.antes === undefined ? null : JSON.stringify(registro.antes),
      datos_despues: registro.despues === undefined ? null : JSON.stringify(registro.despues),
    })
    .execute()
}
