import { sql } from 'kysely'
import type { Db } from '../../db/conexion.ts'
import { type AlcanceOrdenes, ESTADOS_ORDEN_PARA_BODEGA } from '../auth/visibilidad.ts'
import { columnasDeSnapshot, type CotizacionArmada } from '../cotizaciones/armado.ts'
import type { FilaBox, FilaItem } from '../cotizaciones/detalle.ts'

/** Órdenes de pedido que el alcance deja ver, con los datos de cabecera. */
function consultaVisible(db: Db, alcance: AlcanceOrdenes) {
  let consulta = db
    .selectFrom('erp.ordenes_pedido as o')
    .innerJoin('erp.clientes as cl', 'cl.id', 'o.cliente_id')
    .innerJoin('erp.usuarios as v', 'v.id', 'o.vendedor_id')
    .innerJoin('erp.cotizaciones as c', 'c.id', 'o.cotizacion_id')
    // Lo que asigna Contabilidad al registrar al cliente (Fase 6); vacío mientras la orden está en OP_ENVIADA.
    .leftJoin('erp.bodegas as b', 'b.id', 'o.bodega_id')
    .leftJoin('erp.tipos_cliente as tc', 'tc.id', 'cl.tipo_cliente_id')
    .select([
      'o.id',
      'o.numero',
      'o.estado',
      'o.descuento_porcentaje',
      'o.iva_porcentaje',
      'o.total_productos',
      'o.descuento_total',
      'o.base_imponible',
      'o.iva_total',
      'o.total_pagar',
      'o.created_at',
      'o.cotizacion_id',
      'c.numero as cotizacion_numero',
      'c.vendedor_id as cotizacion_vendedor_id',
      'c.observacion',
      'c.forma_pago',
      'c.credito_meses',
      'c.medio_pago',
      'o.cliente_id',
      'cl.tipo_identificacion as cliente_tipo_identificacion',
      'cl.identificacion as cliente_identificacion',
      'cl.razon_social as cliente_nombre',
      'cl.contacto as cliente_contacto',
      'cl.direccion as cliente_direccion',
      'cl.ciudad as cliente_ciudad',
      'cl.email as cliente_email',
      'cl.telefono as cliente_telefono',
      'cl.estado as cliente_estado',
      'o.vendedor_id',
      'v.nombre as vendedor_nombre',
      'o.condicion_pago',
      'o.bodega_id',
      'b.codigo as bodega_codigo',
      'b.nombre as bodega_nombre',
      'tc.nombre as tipo_cliente_nombre',
    ])

  // Visibilidad (PLAN §2, D21). Sin "ver todas" se suma lo que permite cada rol:
  // las órdenes propias del vendedor y/o las que Bodega puede despachar.
  if (!alcance.todas) {
    const { propiasDe, despacho } = alcance
    consulta = consulta.where((eb) => {
      const condiciones = []
      if (propiasDe !== null) condiciones.push(eb('o.vendedor_id', '=', propiasDe))
      if (despacho) condiciones.push(eb('o.estado', 'in', ESTADOS_ORDEN_PARA_BODEGA))
      return condiciones.length > 0 ? eb.or(condiciones) : sql<boolean>`false`
    })
  }
  return consulta
}

/** Estados de una orden de pedido (PLAN §1.4), en el orden del flujo. */
export const ESTADOS_ORDEN = [
  'OP_ENVIADA',
  'OP_CLIENTE_REGISTRADO',
  'OP_DESPACHO_APROBADO',
  'OP_DESPACHO_RECHAZADO',
  'OP_DESPACHADA',
] as const
export type EstadoOrden = (typeof ESTADOS_ORDEN)[number]

/**
 * Órdenes que el alcance deja ver. Con `estado` solo las que están en ese paso del flujo
 * (la bandeja de cada área); esas salen de la más antigua a la más nueva, para atenderlas
 * en orden de llegada.
 */
export function listarOrdenes(db: Db, alcance: AlcanceOrdenes, estado?: EstadoOrden) {
  const consulta = consultaVisible(db, alcance)
  return estado === undefined
    ? consulta.orderBy('o.id', 'desc').execute()
    : consulta.where('o.estado', '=', estado).orderBy('o.id', 'asc').execute()
}

/** `undefined` si no existe O si el alcance no la deja ver (no se distingue a propósito). */
export function obtenerOrden(db: Db, alcance: AlcanceOrdenes, id: number) {
  return consultaVisible(db, alcance).where('o.id', '=', id).executeTakeFirst()
}

export type FilaOrden = Awaited<ReturnType<typeof listarOrdenes>>[number]

/** Boxes e ítems de una orden (copia inmutable de la cotización), en el orden en que se muestran. */
export async function leerLineas(db: Db, ordenId: number): Promise<{ boxes: FilaBox[]; items: FilaItem[] }> {
  const [boxes, items] = await Promise.all([
    db
      .selectFrom('erp.orden_boxes')
      .select([
        'id',
        'tipo',
        'posi_box_origen_id',
        'nombre',
        'cantidad',
        'precio_unitario',
        'precio_referencia',
        'total_linea',
        'descuento_linea',
        'base_linea',
        'iva_linea',
      ])
      .where('orden_id', '=', ordenId)
      .orderBy('posicion')
      .orderBy('id')
      .execute(),
    db
      .selectFrom('erp.orden_items')
      .select([
        'box_id',
        'producto_id',
        'sku',
        'nombre',
        'cantidad',
        'precio_unitario',
        'total_linea',
        'descuento_linea',
        'base_linea',
        'iva_linea',
      ])
      .where('orden_id', '=', ordenId)
      .orderBy('id')
      .execute(),
  ])
  return { boxes, items }
}

/**
 * Crea la orden de pedido de una cotización recién aprobada, en OP_ENVIADA, con el
 * siguiente número `OP-AAAA-NNNNNN`. Cabecera y totales se copian de la cotización.
 * La bodega y la condición de pago las define después Contabilidad (Fase 6).
 */
export async function insertarOrdenDesdeCotizacion(trx: Db, cotizacionId: number): Promise<{ id: number; numero: string }> {
  return trx
    .insertInto('erp.ordenes_pedido')
    .columns([
      'numero',
      'cotizacion_id',
      'cliente_id',
      'vendedor_id',
      'descuento_porcentaje',
      'total_productos',
      'descuento_total',
      'base_imponible',
      'iva_porcentaje',
      'iva_total',
      'total_pagar',
    ])
    .expression((eb) =>
      eb
        .selectFrom('erp.cotizaciones')
        .select([
          sql<string>`erp.siguiente_numero('OP')`.as('numero'),
          'id',
          'cliente_id',
          'vendedor_id',
          'descuento_porcentaje',
          'total_productos',
          'descuento_total',
          'base_imponible',
          'iva_porcentaje',
          'iva_total',
          'total_pagar',
        ])
        .where('id', '=', cotizacionId),
    )
    .returning(['id', 'numero'])
    .executeTakeFirstOrThrow()
}

/** Copia a la orden las líneas de la cotización aprobada. Después ya no se pueden cambiar (BD). */
export async function copiarLineas(trx: Db, ordenId: number, armada: CotizacionArmada): Promise<void> {
  if (armada.items.length > 0) {
    await trx
      .insertInto('erp.orden_items')
      .values(
        armada.items.map((item) => ({
          orden_id: ordenId,
          box_id: null,
          ...columnasDeSnapshot(item),
          total_linea: item.totalLinea,
          descuento_linea: item.descuentoLinea,
          base_linea: item.baseLinea,
          iva_linea: item.ivaLinea,
        })),
      )
      .execute()
  }

  for (const [posicion, box] of armada.boxes.entries()) {
    const { id: boxId } = await trx
      .insertInto('erp.orden_boxes')
      .values({
        orden_id: ordenId,
        tipo: box.tipo,
        posi_box_origen_id: box.posiBoxOrigenId,
        nombre: box.nombre,
        cantidad: box.cantidad,
        precio_unitario: box.precioUnitario,
        precio_referencia: box.precioReferencia,
        total_linea: box.totalLinea,
        descuento_linea: box.descuentoLinea,
        base_linea: box.baseLinea,
        iva_linea: box.ivaLinea,
        posicion,
      })
      .returning('id')
      .executeTakeFirstOrThrow()

    await trx
      .insertInto('erp.orden_items')
      .values(box.items.map((item) => ({ orden_id: ordenId, box_id: boxId, ...columnasDeSnapshot(item) })))
      .execute()
  }
}

/**
 * Una fila por proveedor de la orden con el total que se espera que facture (D26, PLAN §1.8).
 * Su PDF (`archivo_pdf_id`) se genera en la Fase 5.
 */
export async function insertarDocumentosDeProveedor(
  trx: Db,
  ordenId: number,
  proveedores: readonly { proveedorId: number; total: string }[],
): Promise<void> {
  if (proveedores.length === 0) return
  await trx
    .insertInto('erp.orden_proveedor_documentos')
    .values(
      proveedores.map(({ proveedorId, total }) => ({
        orden_id: ordenId,
        proveedor_id: proveedorId,
        total_costo_esperado: total,
      })),
    )
    .execute()
}
