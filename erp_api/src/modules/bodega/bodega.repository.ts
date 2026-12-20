import { sql } from 'kysely'
import type { Db } from '../../db/conexion.ts'

/** Unidades de producto de la orden `o`: las sueltas más las de cada Posi Box × N.º de boxes. */
const unidades = sql<number>`(
  SELECT COALESCE(SUM(i.cantidad * COALESCE(bx.cantidad, 1)), 0)::int
  FROM erp.orden_items i
  LEFT JOIN erp.orden_boxes bx ON bx.id = i.box_id
  WHERE i.orden_id = o.id
)`

/** Posi Box de la orden `o`, contando las repetidas. */
const boxes = sql<number>`(SELECT COALESCE(SUM(bx.cantidad), 0)::int FROM erp.orden_boxes bx WHERE bx.orden_id = o.id)`

/**
 * Órdenes por despachar (PLAN 8.1): las que Finanzas ya aprobó y Bodega todavía no
 * despacha, en el orden en que se aprobaron (la que más lleva esperando, primero).
 */
export function listarPorDespachar(db: Db) {
  return db
    .selectFrom('erp.ordenes_pedido as o')
    .innerJoin('erp.clientes as cl', 'cl.id', 'o.cliente_id')
    .innerJoin('erp.usuarios as v', 'v.id', 'o.vendedor_id')
    .leftJoin('erp.bodegas as b', 'b.id', 'o.bodega_id')
    // La aprobación de Finanzas que la dejó lista (la última, si antes hubo un rechazo).
    .innerJoinLateral(
      (eb) =>
        eb
          .selectFrom('erp.aprobaciones_despacho as a')
          .innerJoin('erp.usuarios as f', 'f.id', 'a.usuario_id')
          .select(['a.id as aprobacion_id', 'a.comentario', 'a.created_at as aprobado_en', 'f.nombre as aprobado_por'])
          .whereRef('a.orden_id', '=', 'o.id')
          .where('a.decision', '=', 'APROBADO')
          .orderBy('a.id', 'desc')
          .limit(1)
          .as('ap'),
      (join) => join.onTrue(),
    )
    .select([
      'o.id',
      'o.numero',
      'o.estado',
      'o.created_at',
      'o.cliente_id',
      'cl.identificacion as cliente_identificacion',
      'cl.razon_social as cliente_nombre',
      'cl.ciudad as cliente_ciudad',
      'o.vendedor_id',
      'v.nombre as vendedor_nombre',
      'o.bodega_id',
      'b.codigo as bodega_codigo',
      'b.nombre as bodega_nombre',
      'ap.comentario as aprobacion_comentario',
      'ap.aprobado_en',
      'ap.aprobado_por',
      unidades.as('unidades'),
      boxes.as('boxes'),
    ])
    .where('o.estado', '=', 'OP_DESPACHO_APROBADO')
    .orderBy('ap.aprobacion_id', 'asc')
    .execute()
}

export type FilaPorDespachar = Awaited<ReturnType<typeof listarPorDespachar>>[number]

/** La orden con lo que Bodega necesita para empacarla: a quién va y de qué bodega sale. */
export function obtenerParaDespacho(db: Db, ordenId: number) {
  return db
    .selectFrom('erp.ordenes_pedido as o')
    .innerJoin('erp.clientes as cl', 'cl.id', 'o.cliente_id')
    .innerJoin('erp.usuarios as v', 'v.id', 'o.vendedor_id')
    .leftJoin('erp.bodegas as b', 'b.id', 'o.bodega_id')
    .select([
      'o.id',
      'o.numero',
      'o.estado',
      'o.created_at',
      'o.cliente_id',
      'cl.tipo_identificacion as cliente_tipo_identificacion',
      'cl.identificacion as cliente_identificacion',
      'cl.razon_social as cliente_nombre',
      'cl.direccion as cliente_direccion',
      'cl.ciudad as cliente_ciudad',
      'cl.telefono as cliente_telefono',
      'o.vendedor_id',
      'v.nombre as vendedor_nombre',
      'o.bodega_id',
      'b.codigo as bodega_codigo',
      'b.nombre as bodega_nombre',
      'b.direccion as bodega_direccion',
    ])
    .where('o.id', '=', ordenId)
    .executeTakeFirst()
}

/** Bloquea la orden hasta el final de la transacción: dos despachos a la vez se ponen en fila. */
export function bloquearOrden(trx: Db, id: number) {
  return trx
    .selectFrom('erp.ordenes_pedido')
    .select(['id', 'numero', 'estado', 'vendedor_id', 'bodega_id'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
}

/** El despacho de la orden (uno por orden), con quién lo registró y de qué bodega salió. */
export function leerDespacho(db: Db, ordenId: number) {
  return db
    .selectFrom('erp.despachos as d')
    .innerJoin('erp.usuarios as u', 'u.id', 'd.usuario_id')
    .innerJoin('erp.bodegas as b', 'b.id', 'd.bodega_id')
    .select([
      'd.id',
      'd.transportista',
      'd.numero_guia',
      'd.observacion',
      'd.despachado_en',
      'u.nombre as usuario_nombre',
      'd.bodega_id',
      'b.codigo as bodega_codigo',
      'b.nombre as bodega_nombre',
    ])
    .where('d.orden_id', '=', ordenId)
    .executeTakeFirst()
}

export type FilaDespacho = NonNullable<Awaited<ReturnType<typeof leerDespacho>>>

/**
 * Registra el despacho. La base lo rechaza si Finanzas no aprobó el despacho de la orden
 * (regla dura de PLAN §1.4) o si la orden ya tiene uno.
 */
export async function insertarDespacho(
  trx: Db,
  despacho: {
    orden_id: number
    bodega_id: number
    usuario_id: number
    transportista: string
    numero_guia: string
    observacion: string | null
  },
): Promise<number> {
  const fila = await trx.insertInto('erp.despachos').values(despacho).returning('id').executeTakeFirstOrThrow()
  return fila.id
}

/** Deja la orden en OP_DESPACHADA. La base solo lo acepta con su despacho ya guardado: primero `insertarDespacho`. */
export async function marcarDespachada(trx: Db, id: number): Promise<void> {
  await trx.updateTable('erp.ordenes_pedido').set({ estado: 'OP_DESPACHADA' }).where('id', '=', id).execute()
}
