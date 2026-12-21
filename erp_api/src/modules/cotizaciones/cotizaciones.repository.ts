import { sql } from 'kysely'
import { normalizarDecimal } from '../../comun/dinero.ts'
import type { Db } from '../../db/conexion.ts'
import type { AlcanceOrdenes } from '../auth/visibilidad.ts'
import { columnasDeSnapshot, type CotizacionArmada, type ItemArmado } from './armado.ts'
import type { Totales } from './calculo.ts'
import type { ColumnasDeCondiciones } from './condiciones.ts'
import type { FilaBox, FilaItem } from './detalle.ts'

/** Cotizaciones que el alcance deja ver, con los datos de cabecera. */
function consultaVisible(db: Db, alcance: AlcanceOrdenes) {
  let consulta = db
    .selectFrom('erp.cotizaciones as c')
    .innerJoin('erp.clientes as cl', 'cl.id', 'c.cliente_id')
    .innerJoin('erp.usuarios as v', 'v.id', 'c.vendedor_id')
    .leftJoin('erp.ordenes_pedido as o', 'o.cotizacion_id', 'c.id')
    .select([
      'c.id',
      'c.numero',
      'c.estado',
      'c.descuento_porcentaje',
      'c.iva_porcentaje',
      'c.total_productos',
      'c.descuento_total',
      'c.base_imponible',
      'c.iva_total',
      'c.total_pagar',
      'c.observacion',
      'c.vigencia_dias',
      'c.forma_pago',
      'c.credito_meses',
      'c.medio_pago',
      'c.plazo_entrega',
      'c.aprobada_en',
      'c.created_at',
      'c.updated_at',
      'c.cliente_id',
      'cl.tipo_identificacion as cliente_tipo_identificacion',
      'cl.identificacion as cliente_identificacion',
      'cl.razon_social as cliente_nombre',
      'cl.contacto as cliente_contacto',
      'cl.direccion as cliente_direccion',
      'cl.ciudad as cliente_ciudad',
      'cl.email as cliente_email',
      'cl.telefono as cliente_telefono',
      'cl.estado as cliente_estado',
      'c.vendedor_id',
      'v.nombre as vendedor_nombre',
      'v.email as vendedor_email',
      'v.telefono as vendedor_telefono',
      'o.id as orden_id',
      'o.numero as orden_numero',
    ])

  // Visibilidad (D21): sin "ver todas", solo las cotizaciones donde el usuario es el vendedor.
  // El permiso de Bodega (órdenes por despachar) no da acceso a cotizaciones.
  if (!alcance.todas) {
    consulta =
      alcance.propiasDe === null
        ? consulta.where(sql<boolean>`false`)
        : consulta.where('c.vendedor_id', '=', alcance.propiasDe)
  }
  return consulta
}

export function listarCotizaciones(db: Db, alcance: AlcanceOrdenes) {
  return consultaVisible(db, alcance).orderBy('c.id', 'desc').execute()
}

/** `undefined` si no existe O si el alcance no la deja ver (no se distingue a propósito). */
export function obtenerCotizacion(db: Db, alcance: AlcanceOrdenes, id: number) {
  return consultaVisible(db, alcance).where('c.id', '=', id).executeTakeFirst()
}

export type FilaCotizacion = Awaited<ReturnType<typeof listarCotizaciones>>[number]

/** Ítem con lo que solo usa la proforma: descripción e imagen del producto. */
export type FilaItemCotizacion = FilaItem & { descripcion: string | null; imagen_url: string | null }

/** Boxes e ítems guardados de una cotización, en el orden en que se muestran. */
export async function leerLineas(db: Db, cotizacionId: number): Promise<{ boxes: FilaBox[]; items: FilaItemCotizacion[] }> {
  const [boxes, items] = await Promise.all([
    db
      .selectFrom('erp.cotizacion_boxes')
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
      .where('cotizacion_id', '=', cotizacionId)
      .orderBy('posicion')
      .orderBy('id')
      .execute(),
    db
      .selectFrom('erp.cotizacion_items')
      .select([
        'box_id',
        'producto_id',
        'sku',
        'nombre',
        'descripcion',
        'imagen_url',
        'cantidad',
        'precio_unitario',
        'total_linea',
        'descuento_linea',
        'base_linea',
        'iva_linea',
      ])
      .where('cotizacion_id', '=', cotizacionId)
      .orderBy('id')
      .execute(),
  ])
  return { boxes, items }
}

/** IVA vigente (parámetro `IVA_PORCENTAJE`), como texto con 2 decimales: `"15.00"`. */
export async function leerIvaPorcentaje(db: Db): Promise<string> {
  const fila = await db.selectFrom('erp.parametros').select('valor').where('clave', '=', 'IVA_PORCENTAJE').executeTakeFirst()
  if (!fila) throw new Error('Falta el parámetro IVA_PORCENTAJE en erp.parametros')
  return normalizarDecimal(fila.valor.trim())
}

/** Bloquea la cotización hasta el final de la transacción y devuelve su estado actual. */
export function bloquearCotizacion(trx: Db, id: number) {
  return trx
    .selectFrom('erp.cotizaciones')
    .select(['id', 'numero', 'estado', 'vendedor_id', 'cliente_id', 'updated_at'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
}

interface Cabecera extends ColumnasDeCondiciones {
  cliente_id: number
  descuento_porcentaje: string
  iva_porcentaje: string
  observacion: string | null
}

const columnasDeTotales = (totales: Totales) => ({
  total_productos: totales.totalProductos,
  descuento_total: totales.descuentoTotal,
  base_imponible: totales.baseImponible,
  iva_total: totales.ivaTotal,
  total_pagar: totales.totalPagar,
})

/** Crea la cotización en COT_BORRADOR con el siguiente número `COT-AAAA-NNNNNN`. */
export async function insertarCotizacion(
  trx: Db,
  datos: Cabecera & { vendedor_id: number },
  totales: Totales,
): Promise<{ id: number; numero: string }> {
  return trx
    .insertInto('erp.cotizaciones')
    .values({ numero: sql<string>`erp.siguiente_numero('COT')`, ...datos, ...columnasDeTotales(totales) })
    .returning(['id', 'numero'])
    .executeTakeFirstOrThrow()
}

export async function actualizarCotizacion(trx: Db, id: number, datos: Partial<Cabecera>, totales: Totales): Promise<void> {
  await trx
    .updateTable('erp.cotizaciones')
    .set({ ...datos, ...columnasDeTotales(totales) })
    .where('id', '=', id)
    .execute()
}

export async function marcarAprobada(trx: Db, id: number): Promise<void> {
  await trx
    .updateTable('erp.cotizaciones')
    .set({ estado: 'COT_APROBADA', aprobada_en: sql<Date>`now()` })
    .where('id', '=', id)
    .execute()
}

export async function marcarAnulada(trx: Db, id: number): Promise<void> {
  await trx.updateTable('erp.cotizaciones').set({ estado: 'COT_ANULADA' }).where('id', '=', id).execute()
}

const columnasDeItem = (item: ItemArmado) => ({
  ...columnasDeSnapshot(item),
  descripcion: item.descripcion,
  imagen_url: item.imagenUrl,
})

/** Deja la cotización exactamente con las líneas de `armada` (borra las anteriores). */
export async function reemplazarLineas(trx: Db, cotizacionId: number, armada: CotizacionArmada): Promise<void> {
  // Al borrar las boxes, sus ítems se van con ellas (ON DELETE CASCADE).
  await trx.deleteFrom('erp.cotizacion_items').where('cotizacion_id', '=', cotizacionId).execute()
  await trx.deleteFrom('erp.cotizacion_boxes').where('cotizacion_id', '=', cotizacionId).execute()

  if (armada.items.length > 0) {
    await trx
      .insertInto('erp.cotizacion_items')
      .values(
        armada.items.map((item) => ({
          cotizacion_id: cotizacionId,
          box_id: null,
          ...columnasDeItem(item),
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
      .insertInto('erp.cotizacion_boxes')
      .values({
        cotizacion_id: cotizacionId,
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
      .insertInto('erp.cotizacion_items')
      .values(box.items.map((item) => ({ cotizacion_id: cotizacionId, box_id: boxId, ...columnasDeItem(item) })))
      .execute()
  }
}
