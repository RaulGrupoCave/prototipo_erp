import type { Db } from '../../db/conexion.ts'
import type { CondicionPago } from './partes-pago.ts'

/** La orden con su cliente y su vendedor, tal como los necesita la pantalla de registro. */
export function obtenerParaRegistro(db: Db, ordenId: number) {
  return db
    .selectFrom('erp.ordenes_pedido as o')
    .innerJoin('erp.clientes as cl', 'cl.id', 'o.cliente_id')
    .innerJoin('erp.usuarios as v', 'v.id', 'o.vendedor_id')
    .innerJoin('erp.cotizaciones as c', 'c.id', 'o.cotizacion_id')
    .select([
      'o.id',
      'o.numero',
      'o.estado',
      'o.total_pagar',
      'o.created_at',
      'o.vendedor_id',
      'v.nombre as vendedor_nombre',
      'c.forma_pago',
      'c.credito_meses',
      'c.medio_pago',
      'o.cliente_id',
      'cl.tipo_identificacion as cliente_tipo_identificacion',
      'cl.identificacion as cliente_identificacion',
      'cl.razon_social as cliente_razon_social',
      'cl.contacto as cliente_contacto',
      'cl.direccion as cliente_direccion',
      'cl.ciudad as cliente_ciudad',
      'cl.email as cliente_email',
      'cl.telefono as cliente_telefono',
      'cl.estado as cliente_estado',
      'cl.sri_raw as cliente_sri_raw',
      'cl.datos_corregidos as cliente_datos_corregidos',
      'cl.tipo_cliente_id as cliente_tipo_cliente_id',
      'cl.bodega_id as cliente_bodega_id',
    ])
    .where('o.id', '=', ordenId)
    .executeTakeFirst()
}

/** Bloquea la orden hasta el final de la transacción y devuelve su estado actual. */
export function bloquearOrden(trx: Db, id: number) {
  return trx
    .selectFrom('erp.ordenes_pedido')
    .select(['id', 'numero', 'estado', 'cliente_id', 'vendedor_id', 'total_pagar'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
}

/** Lo que el vendedor propuso en la cotización de la orden. */
export function leerPagoPropuesto(db: Db, ordenId: number) {
  return db
    .selectFrom('erp.ordenes_pedido as o')
    .innerJoin('erp.cotizaciones as c', 'c.id', 'o.cotizacion_id')
    .select(['c.forma_pago', 'c.credito_meses', 'c.medio_pago'])
    .where('o.id', '=', ordenId)
    .executeTakeFirstOrThrow()
}

/** OP_ENVIADA → OP_CLIENTE_REGISTRADO, con lo que definió Contabilidad (PLAN 6.4). */
export async function marcarClienteRegistrado(
  trx: Db,
  id: number,
  datos: { vendedor_id: number; bodega_id: number; condicion_pago: CondicionPago },
): Promise<void> {
  await trx
    .updateTable('erp.ordenes_pedido')
    .set({ ...datos, estado: 'OP_CLIENTE_REGISTRADO' })
    .where('id', '=', id)
    .execute()
}

/** Partes de un pago POR_PARTES, numeradas desde 1 en el orden en que llegan. */
export async function insertarPartes(trx: Db, ordenId: number, montos: readonly string[]): Promise<void> {
  if (montos.length === 0) return
  await trx
    .insertInto('erp.orden_partes_pago')
    .values(montos.map((monto, indice) => ({ orden_id: ordenId, numero_parte: indice + 1, monto })))
    .execute()
}

export function leerPartes(db: Db, ordenId: number) {
  return db
    .selectFrom('erp.orden_partes_pago')
    .select(['id', 'numero_parte', 'monto'])
    .where('orden_id', '=', ordenId)
    .orderBy('numero_parte')
    .execute()
}

export async function insertarRevision(
  trx: Db,
  revision: {
    orden_id: number
    usuario_id: number
    observacion: string | null
    vendedor_anterior_id: number | null
    vendedor_nuevo_id: number | null
  },
): Promise<void> {
  await trx.insertInto('erp.revisiones_contables').values(revision).execute()
}

/** La revisión con la que Contabilidad registró al cliente de la orden. */
export function ultimaRevision(db: Db, ordenId: number) {
  return db
    .selectFrom('erp.revisiones_contables as r')
    .innerJoin('erp.usuarios as u', 'u.id', 'r.usuario_id')
    .leftJoin('erp.usuarios as va', 'va.id', 'r.vendedor_anterior_id')
    .leftJoin('erp.usuarios as vn', 'vn.id', 'r.vendedor_nuevo_id')
    .select([
      'r.id',
      'r.observacion',
      'r.created_at',
      'u.nombre as usuario_nombre',
      'va.nombre as vendedor_anterior_nombre',
      'vn.nombre as vendedor_nuevo_nombre',
    ])
    .where('r.orden_id', '=', ordenId)
    .orderBy('r.id', 'desc')
    .executeTakeFirst()
}
