import { sql } from 'kysely'
import type { Db } from '../../db/conexion.ts'
import type { CampoAdicional } from './factura-xml.ts'

export const ESTADOS_FACTURA = ['SIN_ASOCIAR', 'ASOCIADA', 'OBSERVADA', 'CONFORME'] as const
export type EstadoFactura = (typeof ESTADOS_FACTURA)[number]
export type FuenteNumeroOrden = 'INFO_ADICIONAL' | 'PDF' | 'ASUNTO' | 'MANUAL'

// ── Correos entrantes ────────────────────────────────────────────────────────

/** De estos `Message-ID`, cuáles ya pasaron por el ERP (PLAN 9.2: no se procesa dos veces un correo). */
export async function messageIdsConocidos(db: Db, messageIds: readonly string[]): Promise<Set<string>> {
  if (messageIds.length === 0) return new Set()
  const filas = await db.selectFrom('erp.correos_entrantes').select('message_id').where('message_id', 'in', [...messageIds]).execute()
  return new Set(filas.map((fila) => fila.message_id))
}

/** Anota el correo. Devuelve `undefined` si otro proceso ya lo había anotado. */
export async function insertarCorreoEntrante(
  trx: Db,
  correo: { message_id: string; remitente: string; asunto: string | null; recibido_en: Date },
): Promise<number | undefined> {
  const fila = await trx
    .insertInto('erp.correos_entrantes')
    .values(correo)
    .onConflict((oc) => oc.column('message_id').doNothing())
    .returning('id')
    .executeTakeFirst()
  return fila?.id
}

export async function cerrarCorreoEntrante(trx: Db, id: number, resultado: { procesado: boolean; error: string | null }): Promise<void> {
  await trx.updateTable('erp.correos_entrantes').set(resultado).where('id', '=', id).execute()
}

/** Correos de los que no salió una factura limpia (sin XML, XML ilegible, factura repetida…). */
export function listarCorreosConProblema(db: Db, limite: number) {
  return db
    .selectFrom('erp.correos_entrantes')
    .select(['id', 'remitente', 'asunto', 'recibido_en', 'procesado', 'error'])
    .where('error', 'is not', null)
    .orderBy('recibido_en', 'desc')
    .orderBy('id', 'desc')
    .limit(limite)
    .execute()
}

// ── Facturas ─────────────────────────────────────────────────────────────────

export function buscarPorClaveDeAcceso(db: Db, claveAcceso: string) {
  return db
    .selectFrom('erp.facturas_proveedor')
    .select(['id', 'numero_factura', 'estado'])
    .where('clave_acceso', '=', claveAcceso)
    .executeTakeFirst()
}

export interface FacturaNueva {
  proveedor_id: number | null
  proveedor_ruc: string
  orden_id: number | null
  numero_factura: string
  clave_acceso: string
  fecha_emision: string
  subtotal: string
  iva: string
  total: string
  total_esperado: string | null
  diferencia: string | null
  archivo_xml_id: number
  archivo_pdf_id: number | null
  correo_entrante_id: number | null
  origen: 'CORREO' | 'MANUAL'
  fuente_n_orden: FuenteNumeroOrden | null
  info_adicional: CampoAdicional[]
  estado: 'ASOCIADA' | 'SIN_ASOCIAR'
}

export interface DetalleNuevo {
  codigo: string | null
  descripcion: string
  cantidad: string
  precio_unitario: string
  descuento: string
  subtotal: string
  producto_id: number | null
  costo_esperado: string | null
  diferencia: string | null
}

export async function insertarFactura(trx: Db, factura: FacturaNueva, detalles: readonly DetalleNuevo[]): Promise<number> {
  const { id } = await trx
    .insertInto('erp.facturas_proveedor')
    .values({ ...factura, info_adicional: JSON.stringify(factura.info_adicional) })
    .returning('id')
    .executeTakeFirstOrThrow()
  await trx
    .insertInto('erp.factura_proveedor_detalles')
    .values(detalles.map((detalle) => ({ ...detalle, factura_id: id })))
    .execute()
  return id
}

const consultaFacturas = (db: Db) =>
  db
    .selectFrom('erp.facturas_proveedor as f')
    .leftJoin('erp.ordenes_pedido as o', 'o.id', 'f.orden_id')
    .leftJoin('erp.usuarios as r', 'r.id', 'f.revisado_por')
    .leftJoin('erp.correos_entrantes as c', 'c.id', 'f.correo_entrante_id')
    .select([
      'f.id',
      'f.proveedor_id',
      'f.proveedor_ruc',
      'f.orden_id',
      'o.numero as orden_numero',
      'f.numero_factura',
      'f.clave_acceso',
      'f.fecha_emision',
      'f.subtotal',
      'f.iva',
      'f.total',
      'f.total_esperado',
      'f.diferencia',
      'f.archivo_xml_id',
      'f.archivo_pdf_id',
      'f.origen',
      'f.fuente_n_orden',
      'f.info_adicional',
      'f.estado',
      'f.revisado_en',
      'r.nombre as revisado_por_nombre',
      'f.observacion',
      'f.created_at',
      'c.remitente as correo_remitente',
      'c.asunto as correo_asunto',
      'c.recibido_en as correo_recibido_en',
    ])

/** Las facturas más recientes (todas las áreas que las ven, ven las mismas). */
export function listarFacturas(db: Db, limite: number) {
  return consultaFacturas(db).orderBy('f.id', 'desc').limit(limite).execute()
}

export function obtenerFactura(db: Db, id: number) {
  return consultaFacturas(db).where('f.id', '=', id).executeTakeFirst()
}

export type FilaFactura = NonNullable<Awaited<ReturnType<typeof obtenerFactura>>>

export function leerDetalles(db: Db, facturaId: number) {
  return db
    .selectFrom('erp.factura_proveedor_detalles')
    .select(['id', 'codigo', 'descripcion', 'cantidad', 'precio_unitario', 'descuento', 'subtotal', 'producto_id', 'costo_esperado', 'diferencia'])
    .where('factura_id', '=', facturaId)
    .orderBy('id')
    .execute()
}

export type FilaDetalle = Awaited<ReturnType<typeof leerDetalles>>[number]

/** Bloquea la factura hasta el final de la transacción: dos revisiones a la vez se ponen en fila. */
export function bloquearFactura(trx: Db, id: number) {
  return trx
    .selectFrom('erp.facturas_proveedor')
    .select(['id', 'estado', 'orden_id', 'proveedor_ruc', 'numero_factura', 'total', 'total_esperado', 'diferencia', 'observacion'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
}

/** Deja la factura asociada a una orden, con lo que se esperaba y la diferencia. */
export async function asociarFactura(
  trx: Db,
  id: number,
  asociacion: {
    orden_id: number
    proveedor_id: number
    fuente_n_orden: FuenteNumeroOrden
    total_esperado: string
    diferencia: string
    detalles: readonly { id: number; producto_id: number | null; costo_esperado: string | null; diferencia: string | null }[]
  },
): Promise<void> {
  const { detalles, ...cabecera } = asociacion
  await trx.updateTable('erp.facturas_proveedor').set({ ...cabecera, estado: 'ASOCIADA' }).where('id', '=', id).execute()
  for (const { id: detalleId, ...valores } of detalles) {
    await trx.updateTable('erp.factura_proveedor_detalles').set(valores).where('id', '=', detalleId).execute()
  }
}

export async function guardarRevision(
  trx: Db,
  id: number,
  revision: { estado: 'CONFORME' | 'OBSERVADA'; revisado_por: number; observacion: string | null },
): Promise<void> {
  await trx
    .updateTable('erp.facturas_proveedor')
    .set({ ...revision, revisado_en: sql`now()` })
    .where('id', '=', id)
    .execute()
}

/** Las demás facturas del mismo proveedor para la misma orden (p. ej. la que corrige a una observada). */
export function otrasFacturasDe(db: Db, ordenId: number, ruc: string, exceptoId: number) {
  return db
    .selectFrom('erp.facturas_proveedor')
    .select(['id', 'numero_factura', 'estado', 'total', 'fecha_emision'])
    .where('orden_id', '=', ordenId)
    .where('proveedor_ruc', '=', ruc)
    .where('id', '<>', exceptoId)
    .orderBy('id')
    .execute()
}

/** Facturas ya asociadas a una orden, de cualquier proveedor. */
export function facturasDeOrden(db: Db, ordenId: number) {
  return db
    .selectFrom('erp.facturas_proveedor')
    .select(['id', 'proveedor_ruc', 'numero_factura', 'estado', 'total', 'diferencia', 'fecha_emision'])
    .where('orden_id', '=', ordenId)
    .orderBy('id')
    .execute()
}

// ── Órdenes ──────────────────────────────────────────────────────────────────

export function ordenPorNumero(db: Db, numero: string) {
  return db.selectFrom('erp.ordenes_pedido').select(['id', 'numero']).where('numero', '=', numero).executeTakeFirst()
}

export function ordenPorId(db: Db, id: number) {
  return db.selectFrom('erp.ordenes_pedido').select(['id', 'numero', 'estado', 'created_at']).where('id', '=', id).executeTakeFirst()
}

/**
 * Órdenes en las que ese proveedor (por RUC) tiene productos: son las únicas a las que
 * Contabilidad puede asignar su factura. De la más reciente a la más antigua.
 */
export function ordenesDelProveedor(db: Db, ruc: string, limite: number) {
  return db
    .selectFrom('erp.ordenes_pedido as o')
    .innerJoin('erp.clientes as cl', 'cl.id', 'o.cliente_id')
    .innerJoin(
      (eb) =>
        eb.selectFrom('erp.orden_items').select(['orden_id', 'proveedor_id']).where('proveedor_ruc', '=', ruc).distinct().as('pi'),
      (join) => join.onRef('pi.orden_id', '=', 'o.id'),
    )
    .innerJoin('erp.orden_proveedor_documentos as d', (join) =>
      join.onRef('d.orden_id', '=', 'o.id').onRef('d.proveedor_id', '=', 'pi.proveedor_id'),
    )
    .select([
      'o.id',
      'o.numero',
      'o.estado',
      'o.created_at',
      'cl.razon_social as cliente_nombre',
      'd.total_costo_esperado',
      sql<number>`(SELECT count(*)::int FROM erp.facturas_proveedor f WHERE f.orden_id = o.id AND f.proveedor_ruc = ${ruc})`.as('facturas'),
    ])
    .orderBy('o.id', 'desc')
    .limit(limite)
    .execute()
}
