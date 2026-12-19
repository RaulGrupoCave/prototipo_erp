import { sql } from 'kysely'
import type { Db } from '../../db/conexion.ts'

/** Estados en los que Finanzas trabaja una orden: desde que Contabilidad registra al cliente. */
export const ESTADOS_CON_PAGOS = [
  'OP_CLIENTE_REGISTRADO',
  'OP_DESPACHO_APROBADO',
  'OP_DESPACHO_RECHAZADO',
  'OP_DESPACHADA',
] as const

/** Suma de los pagos registrados de la orden `o` (0 si no tiene). */
const totalPagado = sql<string>`(SELECT COALESCE(SUM(p.monto), 0) FROM erp.pagos p WHERE p.orden_id = o.id)`

/**
 * Órdenes que Finanzas tiene por atender (PLAN 7.1), de la más antigua a la más nueva:
 * las que esperan su decisión sobre el despacho (recién registradas o rechazadas) y las
 * ya aprobadas o despachadas que todavía tienen saldo por cobrar.
 */
export function listarBandeja(db: Db) {
  return db
    .selectFrom('erp.ordenes_pedido as o')
    .innerJoin('erp.clientes as cl', 'cl.id', 'o.cliente_id')
    .innerJoin('erp.usuarios as v', 'v.id', 'o.vendedor_id')
    .select([
      'o.id',
      'o.numero',
      'o.estado',
      'o.total_pagar',
      'o.created_at',
      'o.condicion_pago',
      'o.cliente_id',
      'cl.identificacion as cliente_identificacion',
      'cl.razon_social as cliente_nombre',
      'o.vendedor_id',
      'v.nombre as vendedor_nombre',
      totalPagado.as('total_pagado'),
    ])
    .where((eb) =>
      eb.or([
        eb('o.estado', 'in', ['OP_CLIENTE_REGISTRADO', 'OP_DESPACHO_RECHAZADO']),
        eb.and([eb('o.estado', 'in', ['OP_DESPACHO_APROBADO', 'OP_DESPACHADA']), sql<boolean>`o.total_pagar > ${totalPagado}`]),
      ]),
    )
    .orderBy('o.id', 'asc')
    .execute()
}

export type FilaBandeja = Awaited<ReturnType<typeof listarBandeja>>[number]

/** La orden con su cliente, su vendedor y la bodega que despacha (con su encargado). */
export function obtenerParaFinanzas(db: Db, ordenId: number) {
  return db
    .selectFrom('erp.ordenes_pedido as o')
    .innerJoin('erp.clientes as cl', 'cl.id', 'o.cliente_id')
    .innerJoin('erp.usuarios as v', 'v.id', 'o.vendedor_id')
    .leftJoin('erp.bodegas as b', 'b.id', 'o.bodega_id')
    .leftJoin('erp.usuarios as e', 'e.id', 'b.encargado_usuario_id')
    .select([
      'o.id',
      'o.numero',
      'o.estado',
      'o.total_pagar',
      'o.created_at',
      'o.condicion_pago',
      'o.cliente_id',
      'cl.identificacion as cliente_identificacion',
      'cl.razon_social as cliente_nombre',
      'o.vendedor_id',
      'v.nombre as vendedor_nombre',
      'o.bodega_id',
      'b.codigo as bodega_codigo',
      'b.nombre as bodega_nombre',
      'b.encargado_usuario_id as encargado_id',
      'e.nombre as encargado_nombre',
    ])
    .where('o.id', '=', ordenId)
    .executeTakeFirst()
}

/** Bloquea la orden hasta el final de la transacción: dos pagos o decisiones a la vez se ponen en fila. */
export function bloquearOrden(trx: Db, id: number) {
  return trx
    .selectFrom('erp.ordenes_pedido')
    .select(['id', 'numero', 'estado', 'total_pagar', 'condicion_pago', 'bodega_id'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
}

/** Pagos registrados de la orden, del primero al último. */
export function leerPagos(db: Db, ordenId: number) {
  return db
    .selectFrom('erp.pagos as p')
    .innerJoin('erp.formas_pago as f', 'f.id', 'p.forma_pago_id')
    .innerJoin('erp.usuarios as u', 'u.id', 'p.registrado_por')
    .innerJoin('erp.archivos as a', 'a.id', 'p.comprobante_archivo_id')
    .leftJoin('erp.orden_partes_pago as pp', 'pp.id', 'p.parte_pago_id')
    .select([
      'p.id',
      'p.parte_pago_id',
      'pp.numero_parte',
      'p.forma_pago_id',
      'f.nombre as forma_pago_nombre',
      'p.referencia',
      'p.monto',
      'p.comprobante_archivo_id',
      'a.mime as comprobante_mime',
      'p.registrado_en',
      'u.nombre as registrado_por_nombre',
    ])
    .where('p.orden_id', '=', ordenId)
    .orderBy('p.id')
    .execute()
}

export type FilaPago = Awaited<ReturnType<typeof leerPagos>>[number]

export async function insertarPago(
  trx: Db,
  pago: {
    orden_id: number
    parte_pago_id: number | null
    forma_pago_id: number
    referencia: string
    comprobante_archivo_id: number
    monto: string
    registrado_por: number
  },
): Promise<number> {
  const fila = await trx.insertInto('erp.pagos').values(pago).returning('id').executeTakeFirstOrThrow()
  return fila.id
}

/** Decisiones de Finanzas sobre el despacho de la orden, de la más reciente a la más antigua. */
export function leerDecisiones(db: Db, ordenId: number) {
  return db
    .selectFrom('erp.aprobaciones_despacho as d')
    .innerJoin('erp.usuarios as u', 'u.id', 'd.usuario_id')
    .select(['d.id', 'd.decision', 'd.comentario', 'd.saldo_pendiente_al_aprobar', 'd.created_at', 'u.nombre as usuario_nombre'])
    .where('d.orden_id', '=', ordenId)
    .orderBy('d.id', 'desc')
    .execute()
}

export type FilaDecision = Awaited<ReturnType<typeof leerDecisiones>>[number]

export async function insertarDecision(
  trx: Db,
  decision: {
    orden_id: number
    usuario_id: number
    decision: 'APROBADO' | 'RECHAZADO'
    comentario: string | null
    saldo_pendiente_al_aprobar: string
  },
): Promise<void> {
  await trx.insertInto('erp.aprobaciones_despacho').values(decision).execute()
}

/**
 * Cambia el estado de la orden. La base solo lo acepta si la decisión de Finanzas que lo
 * respalda ya está guardada (regla dura de PLAN §1.4): primero `insertarDecision`.
 */
export async function cambiarEstado(trx: Db, id: number, estado: 'OP_DESPACHO_APROBADO' | 'OP_DESPACHO_RECHAZADO'): Promise<void> {
  await trx.updateTable('erp.ordenes_pedido').set({ estado }).where('id', '=', id).execute()
}

/** Encargado de la bodega: quien recibe el aviso cuando hay una orden por despachar (D13). */
export function encargadoDeBodega(db: Db, bodegaId: number) {
  return db
    .selectFrom('erp.bodegas as b')
    .innerJoin('erp.usuarios as e', 'e.id', 'b.encargado_usuario_id')
    .select(['e.id', 'e.nombre', 'e.email', 'b.nombre as bodega_nombre'])
    .where('b.id', '=', bodegaId)
    .executeTakeFirst()
}
