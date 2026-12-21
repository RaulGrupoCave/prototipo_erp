import { sql } from 'kysely'
import type { Db } from '../../db/conexion.ts'
import type { Plantilla, TipoCorreo } from './plantillas.ts'

export interface CorreoNuevo {
  tipo: TipoCorreo
  ordenId: number
  /** Solo en `ORDEN_PROVEEDOR`. */
  proveedorId: number | null
  destinatario: string
  asunto: string
  archivoAdjuntoId: number | null
}

/** Encola un correo: queda en PENDIENTE hasta que la cola lo envía. */
export async function insertarCorreo(trx: Db, correo: CorreoNuevo): Promise<void> {
  await trx
    .insertInto('erp.correos_salientes')
    .values({
      tipo: correo.tipo,
      orden_id: correo.ordenId,
      proveedor_id: correo.proveedorId,
      destinatario: correo.destinatario,
      asunto: correo.asunto,
      archivo_adjunto_id: correo.archivoAdjuntoId,
    })
    .execute()
}

/** Bitácora de correos de una orden, en el orden en que se encolaron. */
export function listarDeOrden(db: Db, ordenId: number) {
  return db
    .selectFrom('erp.correos_salientes')
    .select([
      'id',
      'tipo',
      'orden_id',
      'proveedor_id',
      'destinatario',
      'asunto',
      'archivo_adjunto_id',
      'estado',
      'intentos',
      'error',
      'enviado_en',
      'created_at',
    ])
    .where('orden_id', '=', ordenId)
    .orderBy('id')
    .execute()
}

export type FilaCorreo = Awaited<ReturnType<typeof listarDeOrden>>[number]

/**
 * Correos que la cola debe intentar: los que no han salido y todavía tienen intentos
 * automáticos. Con `ordenId`, solo los de esa orden.
 */
export async function idsPorEnviar(db: Db, { ordenId, maxIntentos }: { ordenId?: number; maxIntentos: number }): Promise<number[]> {
  let consulta = db
    .selectFrom('erp.correos_salientes')
    .select('id')
    .where('estado', '<>', 'ENVIADO')
    .where('intentos', '<', maxIntentos)
  if (ordenId !== undefined) consulta = consulta.where('orden_id', '=', ordenId)
  return (await consulta.orderBy('id').execute()).map((fila) => fila.id)
}

/**
 * Toma un correo para enviarlo y lo deja bloqueado hasta el final de la transacción.
 * `undefined` si ya salió o si otro proceso lo está enviando ahora mismo (SKIP LOCKED):
 * así la cola y un reenvío manual nunca mandan dos veces el mismo correo.
 */
export function tomarParaEnviar(trx: Db, id: number) {
  return trx
    .selectFrom('erp.correos_salientes')
    .select(['id', 'tipo', 'orden_id', 'proveedor_id', 'destinatario', 'asunto', 'archivo_adjunto_id', 'estado', 'intentos'])
    .where('id', '=', id)
    .where('estado', '<>', 'ENVIADO')
    .forUpdate()
    .skipLocked()
    .executeTakeFirst()
}

export async function marcarEnviado(trx: Db, id: number, enviadoEn: Date): Promise<void> {
  await trx
    .updateTable('erp.correos_salientes')
    .set({ estado: 'ENVIADO', enviado_en: enviadoEn, error: null, intentos: sql<number>`intentos + 1` })
    .where('id', '=', id)
    .execute()
}

export async function marcarError(trx: Db, id: number, error: string): Promise<void> {
  await trx
    .updateTable('erp.correos_salientes')
    .set({ estado: 'ERROR', error, intentos: sql<number>`intentos + 1` })
    .where('id', '=', id)
    .execute()
}

/** Datos de la orden que usan las plantillas y los avisos de fallo. */
export function contextoDeOrden(db: Db, ordenId: number) {
  return db
    .selectFrom('erp.ordenes_pedido as o')
    .innerJoin('erp.clientes as cl', 'cl.id', 'o.cliente_id')
    .innerJoin('erp.usuarios as v', 'v.id', 'o.vendedor_id')
    .leftJoin('erp.bodegas as b', 'b.id', 'o.bodega_id')
    .leftJoin('erp.usuarios as e', 'e.id', 'b.encargado_usuario_id')
    .select([
      'o.numero',
      'o.total_pagar',
      'o.vendedor_id',
      'cl.razon_social as cliente_nombre',
      'v.nombre as vendedor_nombre',
      'b.nombre as bodega_nombre',
      'e.nombre as encargado_nombre',
      'e.email as encargado_email',
    ])
    .where('o.id', '=', ordenId)
    .executeTakeFirst()
}

/** Proveedores de una orden (id → razón social), según el snapshot guardado en sus líneas. */
export async function proveedoresDeOrden(db: Db, ordenId: number): Promise<Map<number, string>> {
  const filas = await db
    .selectFrom('erp.orden_items')
    .select(['proveedor_id', 'proveedor_nombre'])
    .distinct()
    .where('orden_id', '=', ordenId)
    .execute()
  return new Map(filas.map((fila) => [fila.proveedor_id, fila.proveedor_nombre]))
}

/** Plantilla guardada para ese tipo de correo; `undefined` si no está en la base. */
export async function leerPlantilla(db: Db, tipo: TipoCorreo): Promise<Plantilla | undefined> {
  const fila = await db
    .selectFrom('erp.plantillas_correo')
    .select(['asunto', 'cuerpo_html'])
    .where('tipo', '=', tipo)
    .executeTakeFirst()
  return fila ? { asunto: fila.asunto, cuerpoHtml: fila.cuerpo_html } : undefined
}
