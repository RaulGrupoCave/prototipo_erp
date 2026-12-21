import pg from 'pg'
import { crearPool } from '../src/db/conexion.ts'

let pool: pg.Pool | undefined

export function obtenerPool(): pg.Pool {
  pool ??= crearPool()
  return pool
}

export async function cerrarPool(): Promise<void> {
  await pool?.end()
  pool = undefined
}

/** Ejecuta la prueba dentro de una transacción que SIEMPRE se revierte: no deja datos. */
export async function enTransaccion<T>(prueba: (cliente: pg.PoolClient) => Promise<T>): Promise<T> {
  const cliente = await obtenerPool().connect()
  try {
    await cliente.query('BEGIN')
    return await prueba(cliente)
  } finally {
    await cliente.query('ROLLBACK')
    cliente.release()
  }
}

/**
 * Ejecuta una sentencia que la base DEBE rechazar y devuelve el error.
 * Usa un SAVEPOINT para que la transacción de la prueba pueda continuar.
 */
export async function rechazo(
  cliente: pg.PoolClient,
  sql: string,
  parametros: unknown[] = [],
): Promise<pg.DatabaseError> {
  await cliente.query('SAVEPOINT rechazo')
  try {
    await cliente.query(sql, parametros)
  } catch (error) {
    await cliente.query('ROLLBACK TO SAVEPOINT rechazo')
    if (error instanceof pg.DatabaseError) return error
    throw error
  }
  throw new Error(`La base aceptó una sentencia que debía rechazar: ${sql}`)
}

export async function uno<T extends pg.QueryResultRow>(
  cliente: pg.PoolClient | pg.Pool,
  sql: string,
  parametros: unknown[] = [],
): Promise<T> {
  const { rows } = await cliente.query<T>(sql, parametros)
  const fila = rows[0]
  if (!fila) throw new Error(`La consulta no devolvió filas: ${sql}`)
  return fila
}

/**
 * Borra cotizaciones creadas por una prueba, con sus órdenes de pedido y todo lo que
 * cuelga de ellas (correos, avisos, PDF, revisión contable, partes de pago, pagos con sus
 * comprobantes, decisiones de despacho, el despacho y las facturas de proveedor). Las líneas
 * de una orden son inmutables en la base: solo aquí, y solo en la base de pruebas, se
 * levanta ese candado para poder dejar todo como estaba.
 */
export async function borrarCotizaciones(ids: readonly number[]): Promise<void> {
  if (ids.length === 0) return
  const cliente = await obtenerPool().connect()
  const ordenes = 'SELECT id FROM erp.ordenes_pedido WHERE cotizacion_id = ANY($1::bigint[])'
  try {
    await cliente.query('BEGIN')
    const { rows: archivos } = await cliente.query<{ id: number }>(
      `SELECT archivo_pdf_id AS id FROM erp.ordenes_pedido WHERE cotizacion_id = ANY($1::bigint[]) AND archivo_pdf_id IS NOT NULL
       UNION
       SELECT archivo_pdf_id FROM erp.orden_proveedor_documentos WHERE orden_id IN (${ordenes}) AND archivo_pdf_id IS NOT NULL
       UNION
       SELECT comprobante_archivo_id FROM erp.pagos WHERE orden_id IN (${ordenes})
       UNION
       SELECT archivo_xml_id FROM erp.facturas_proveedor WHERE orden_id IN (${ordenes})
       UNION
       SELECT archivo_pdf_id FROM erp.facturas_proveedor WHERE orden_id IN (${ordenes}) AND archivo_pdf_id IS NOT NULL`,
      [ids],
    )
    await cliente.query('ALTER TABLE erp.orden_items DISABLE TRIGGER orden_items_inmutable')
    await cliente.query('ALTER TABLE erp.orden_boxes DISABLE TRIGGER orden_boxes_inmutable')
    await cliente.query(`DELETE FROM erp.facturas_proveedor WHERE orden_id IN (${ordenes})`, [ids])
    await cliente.query(`DELETE FROM erp.revisiones_contables WHERE orden_id IN (${ordenes})`, [ids])
    await cliente.query(`DELETE FROM erp.pagos WHERE orden_id IN (${ordenes})`, [ids])
    await cliente.query(`DELETE FROM erp.despachos WHERE orden_id IN (${ordenes})`, [ids])
    await cliente.query(`DELETE FROM erp.aprobaciones_despacho WHERE orden_id IN (${ordenes})`, [ids])
    await cliente.query(`DELETE FROM erp.orden_partes_pago WHERE orden_id IN (${ordenes})`, [ids])
    await cliente.query(`DELETE FROM erp.correos_salientes WHERE orden_id IN (${ordenes})`, [ids])
    await cliente.query(`DELETE FROM erp.notificaciones WHERE entidad = 'ordenes_pedido' AND entidad_id IN (${ordenes})`, [ids])
    await cliente.query(`DELETE FROM erp.orden_items WHERE orden_id IN (${ordenes})`, [ids])
    await cliente.query(`DELETE FROM erp.orden_boxes WHERE orden_id IN (${ordenes})`, [ids])
    await cliente.query(`DELETE FROM erp.orden_proveedor_documentos WHERE orden_id IN (${ordenes})`, [ids])
    await cliente.query('DELETE FROM erp.ordenes_pedido WHERE cotizacion_id = ANY($1::bigint[])', [ids])
    await cliente.query('DELETE FROM erp.cotizaciones WHERE id = ANY($1::bigint[])', [ids])
    // Un mismo comprobante puede respaldar pagos de otra orden: ese archivo se conserva.
    await cliente.query(
      `DELETE FROM erp.archivos a WHERE a.id = ANY($1::bigint[])
         AND NOT EXISTS (SELECT 1 FROM erp.pagos p WHERE p.comprobante_archivo_id = a.id)
         AND NOT EXISTS (SELECT 1 FROM erp.facturas_proveedor f WHERE a.id IN (f.archivo_xml_id, f.archivo_pdf_id))`,
      [archivos.map((a) => a.id)],
    )
    await cliente.query('ALTER TABLE erp.orden_items ENABLE TRIGGER orden_items_inmutable')
    await cliente.query('ALTER TABLE erp.orden_boxes ENABLE TRIGGER orden_boxes_inmutable')
    await cliente.query('COMMIT')
  } catch (error) {
    await cliente.query('ROLLBACK')
    throw error
  } finally {
    cliente.release()
  }
}

// ── Fábricas de datos para las pruebas ───────────────────────────────────────

export async function idUsuario(cliente: pg.PoolClient, username: string): Promise<number> {
  return (await uno<{ id: number }>(cliente, 'SELECT id FROM erp.usuarios WHERE username = $1', [username])).id
}

export async function idClienteDeEjemplo(cliente: pg.PoolClient): Promise<number> {
  return (await uno<{ id: number }>(cliente, `SELECT id FROM erp.clientes WHERE estado = 'REGISTRADO' ORDER BY id LIMIT 1`)).id
}

export async function idBodegaDefault(cliente: pg.PoolClient): Promise<number> {
  return (await uno<{ id: number }>(cliente, 'SELECT id FROM erp.bodegas WHERE es_default')).id
}

/** Cotización en borrador con totales coherentes: 100.00 con IVA 15 % → base 86.96 + IVA 13.04. */
export async function crearCotizacion(cliente: pg.PoolClient, vendedor = 'vendedor1'): Promise<number> {
  const fila = await uno<{ id: number }>(
    cliente,
    `INSERT INTO erp.cotizaciones
       (numero, cliente_id, vendedor_id, iva_porcentaje, total_productos, descuento_total, base_imponible, iva_total, total_pagar)
     VALUES (erp.siguiente_numero('COT'), $1, $2, 15, 100.00, 0, 86.96, 13.04, 100.00)
     RETURNING id`,
    [await idClienteDeEjemplo(cliente), await idUsuario(cliente, vendedor)],
  )
  return fila.id
}

/** Aprueba una cotización nueva y crea su orden de pedido en OP_ENVIADA. */
export async function crearOrden(cliente: pg.PoolClient, vendedor = 'vendedor1'): Promise<number> {
  const cotizacionId = await crearCotizacion(cliente, vendedor)
  await cliente.query(
    `UPDATE erp.cotizaciones SET estado = 'COT_APROBADA', aprobada_en = now() WHERE id = $1`,
    [cotizacionId],
  )
  const fila = await uno<{ id: number }>(
    cliente,
    `INSERT INTO erp.ordenes_pedido
       (numero, cotizacion_id, cliente_id, vendedor_id, descuento_porcentaje, total_productos,
        descuento_total, base_imponible, iva_porcentaje, iva_total, total_pagar)
     SELECT erp.siguiente_numero('OP'), id, cliente_id, vendedor_id, descuento_porcentaje, total_productos,
            descuento_total, base_imponible, iva_porcentaje, iva_total, total_pagar
     FROM erp.cotizaciones WHERE id = $1
     RETURNING id`,
    [cotizacionId],
  )
  return fila.id
}

/** Lleva la orden a OP_CLIENTE_REGISTRADO (lo que hace Contabilidad). */
export async function registrarCliente(cliente: pg.PoolClient, ordenId: number): Promise<void> {
  await cliente.query(
    `UPDATE erp.ordenes_pedido
     SET estado = 'OP_CLIENTE_REGISTRADO', bodega_id = $2, condicion_pago = 'COMPLETO'
     WHERE id = $1`,
    [ordenId, await idBodegaDefault(cliente)],
  )
}

/** Registra la aprobación de Finanzas y deja la orden en OP_DESPACHO_APROBADO. */
export async function aprobarDespacho(
  cliente: pg.PoolClient,
  ordenId: number,
  saldoPendiente = '100.00',
): Promise<void> {
  await cliente.query(
    `INSERT INTO erp.aprobaciones_despacho (orden_id, usuario_id, decision, saldo_pendiente_al_aprobar)
     VALUES ($1, $2, 'APROBADO', $3)`,
    [ordenId, await idUsuario(cliente, 'finanzas'), saldoPendiente],
  )
  await cliente.query(`UPDATE erp.ordenes_pedido SET estado = 'OP_DESPACHO_APROBADO' WHERE id = $1`, [ordenId])
}

export const SQL_DESPACHO = `
  INSERT INTO erp.despachos (orden_id, bodega_id, usuario_id, transportista, numero_guia)
  VALUES ($1, $2, $3, 'Transportes de Ejemplo', 'GUIA-0001')`

export async function crearArchivo(cliente: pg.PoolClient, semilla: string): Promise<number> {
  const fila = await uno<{ id: number }>(
    cliente,
    `INSERT INTO erp.archivos (nombre_original, mime, tamano, sha256, ruta_almacenamiento)
     VALUES ($1::text, 'application/pdf', 10, encode(sha256(convert_to($1::text, 'UTF8')), 'hex'), $1::text)
     RETURNING id`,
    [semilla],
  )
  return fila.id
}

/** Datos mínimos de un ítem (snapshot) tomados de un producto del catálogo. */
export async function valoresItem(cliente: pg.PoolClient, sku: string) {
  return uno<{
    producto_id: number
    sku: string
    nombre: string
    proveedor_id: number
    proveedor_ruc: string
    proveedor_nombre: string
    proveedor_email: string
    precio_unitario: string
    costo_unitario: string
  }>(
    cliente,
    `SELECT p.id AS producto_id, p.sku, p.nombre, pr.id AS proveedor_id, pr.ruc AS proveedor_ruc,
            pr.razon_social AS proveedor_nombre, pr.email_pedidos AS proveedor_email,
            p.precio_venta AS precio_unitario, p.costo_proveedor AS costo_unitario
     FROM catalogo.productos p JOIN catalogo.proveedores pr ON pr.id = p.proveedor_id
     WHERE p.sku = $1`,
    [sku],
  )
}

/** Inserta un ítem DENTRO de una box de cotización (sin importes de línea). */
export const SQL_ITEM_EN_BOX = `
  INSERT INTO erp.cotizacion_items
    (cotizacion_id, box_id, producto_id, sku, nombre, proveedor_id, proveedor_ruc, proveedor_nombre,
     proveedor_email, cantidad, precio_unitario, costo_unitario)
  VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)`

export async function parametrosItemEnBox(
  cliente: pg.PoolClient,
  cotizacionId: number,
  boxId: number,
  sku: string,
  cantidad: number,
): Promise<unknown[]> {
  const v = await valoresItem(cliente, sku)
  return [
    cotizacionId, boxId, v.producto_id, v.sku, v.nombre, v.proveedor_id, v.proveedor_ruc,
    v.proveedor_nombre, v.proveedor_email, cantidad, v.precio_unitario, v.costo_unitario,
  ]
}

/** Box personalizada de 50.00 en una cotización. */
export async function crearBoxCotizacion(cliente: pg.PoolClient, cotizacionId: number): Promise<number> {
  const fila = await uno<{ id: number }>(
    cliente,
    `INSERT INTO erp.cotizacion_boxes
       (cotizacion_id, tipo, nombre, cantidad, precio_unitario, precio_referencia, total_linea, descuento_linea, base_linea, iva_linea)
     VALUES ($1, 'PERSONALIZADA', 'Box de prueba', 1, 50.00, 55.00, 50.00, 0, 43.48, 6.52)
     RETURNING id`,
    [cotizacionId],
  )
  return fila.id
}
