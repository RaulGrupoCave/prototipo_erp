import { afterAll, describe, expect, it } from 'vitest'
import {
  aprobarDespacho,
  cerrarPool,
  crearArchivo,
  crearBoxCotizacion,
  crearCotizacion,
  crearOrden,
  enTransaccion,
  idBodegaDefault,
  idUsuario,
  parametrosItemEnBox,
  rechazo,
  registrarCliente,
  SQL_DESPACHO,
  SQL_ITEM_EN_BOX,
  uno,
  valoresItem,
} from './ayudas.ts'

afterAll(cerrarPool)

describe('Posi Box: máximo 4 unidades (D6)', () => {
  it('en el catálogo acepta hasta 4 y rechaza la quinta', () =>
    enTransaccion(async (c) => {
      const box = await uno<{ id: number }>(
        c,
        `INSERT INTO catalogo.posi_box_preestablecidas (codigo, nombre, precio_venta)
         VALUES ('PB-PRUEBA', 'Box de prueba', 10) RETURNING id`,
      )
      const insertar = `
        INSERT INTO catalogo.posi_box_preestablecida_items (posi_box_id, producto_id, cantidad)
        SELECT $1, id, $3 FROM catalogo.productos WHERE sku = $2`

      await c.query(insertar, [box.id, 'CAB-001', 2])
      await c.query(insertar, [box.id, 'CAR-001', 2]) // 4 unidades: permitido

      const quinta = await rechazo(c, insertar, [box.id, 'BAT-001', 1])
      expect(quinta.constraint).toBe('posi_box_max_unidades')

      // Tampoco se puede superar el máximo subiendo una cantidad existente.
      const subir = await rechazo(
        c,
        `UPDATE catalogo.posi_box_preestablecida_items SET cantidad = 3
         WHERE posi_box_id = $1 AND producto_id = (SELECT id FROM catalogo.productos WHERE sku = 'CAB-001')`,
        [box.id],
      )
      expect(subir.constraint).toBe('posi_box_max_unidades')
    }))

  it('en la cotización los repetidos cuentan por unidad', () =>
    enTransaccion(async (c) => {
      const cotizacion = await crearCotizacion(c)
      const box = await crearBoxCotizacion(c, cotizacion)

      await c.query(SQL_ITEM_EN_BOX, await parametrosItemEnBox(c, cotizacion, box, 'CAB-001', 3))
      await c.query(SQL_ITEM_EN_BOX, await parametrosItemEnBox(c, cotizacion, box, 'CAR-001', 1))

      const error = await rechazo(c, SQL_ITEM_EN_BOX, await parametrosItemEnBox(c, cotizacion, box, 'BAT-001', 1))
      expect(error.constraint).toBe('posi_box_max_unidades')
    }))

  it('los productos individuales no tienen ese límite', () =>
    enTransaccion(async (c) => {
      const cotizacion = await crearCotizacion(c)
      const v = await valoresItem(c, 'CAB-001') // 6.90 c/u
      await c.query(
        `INSERT INTO erp.cotizacion_items
           (cotizacion_id, producto_id, sku, nombre, proveedor_id, proveedor_ruc, proveedor_nombre, proveedor_email,
            cantidad, precio_unitario, costo_unitario, total_linea, descuento_linea, base_linea, iva_linea)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 10, $9, $10, 69.00, 0, 60.00, 9.00)`,
        [cotizacion, v.producto_id, v.sku, v.nombre, v.proveedor_id, v.proveedor_ruc, v.proveedor_nombre,
          v.proveedor_email, v.precio_unitario, v.costo_unitario],
      )
    }))

  it('rechaza cantidades en cero', () =>
    enTransaccion(async (c) => {
      const cotizacion = await crearCotizacion(c)
      const box = await crearBoxCotizacion(c, cotizacion)
      const error = await rechazo(c, SQL_ITEM_EN_BOX, await parametrosItemEnBox(c, cotizacion, box, 'CAB-001', 0))
      expect(error.constraint).toBe('cotizacion_items_cantidad_ck')
    }))
})

describe('Cotización', () => {
  it('el descuento debe estar entre 0 y 100 % (D5)', () =>
    enTransaccion(async (c) => {
      const cotizacion = await crearCotizacion(c)
      for (const descuento of [-1, 100.01]) {
        const error = await rechazo(c, 'UPDATE erp.cotizaciones SET descuento_porcentaje = $2 WHERE id = $1', [
          cotizacion,
          descuento,
        ])
        expect(error.constraint).toBe('cotizaciones_descuento_porcentaje_ck')
      }
      await c.query('UPDATE erp.cotizaciones SET descuento_porcentaje = 100 WHERE id = $1', [cotizacion])
    }))

  it('los totales deben cuadrar: productos − descuento = base + IVA (§1.5)', () =>
    enTransaccion(async (c) => {
      const cotizacion = await crearCotizacion(c)
      // Base + IVA cuadran con 99.99, pero productos − descuento es 100.00.
      const total = await rechazo(
        c,
        'UPDATE erp.cotizaciones SET total_pagar = 99.99, base_imponible = 86.95 WHERE id = $1',
        [cotizacion],
      )
      expect(total.constraint).toBe('cotizaciones_total_pagar_ck')

      const iva = await rechazo(c, 'UPDATE erp.cotizaciones SET iva_total = 13.05 WHERE id = $1', [cotizacion])
      expect(iva.constraint).toBe('cotizaciones_desglose_iva_ck')
    }))

  it('una vez aprobada o anulada ya no cambia de estado', () =>
    enTransaccion(async (c) => {
      const aprobada = await crearCotizacion(c)
      await c.query(`UPDATE erp.cotizaciones SET estado = 'COT_APROBADA', aprobada_en = now() WHERE id = $1`, [aprobada])
      const volver = await rechazo(
        c,
        `UPDATE erp.cotizaciones SET estado = 'COT_BORRADOR', aprobada_en = NULL WHERE id = $1`,
        [aprobada],
      )
      expect(volver.constraint).toBe('cotizaciones_transicion_estado')

      const anulada = await crearCotizacion(c)
      await c.query(`UPDATE erp.cotizaciones SET estado = 'COT_ANULADA' WHERE id = $1`, [anulada])
      const revivir = await rechazo(
        c,
        `UPDATE erp.cotizaciones SET estado = 'COT_APROBADA', aprobada_en = now() WHERE id = $1`,
        [anulada],
      )
      expect(revivir.constraint).toBe('cotizaciones_transicion_estado')
    }))

  it('un ítem no puede apuntar a una box de otra cotización', () =>
    enTransaccion(async (c) => {
      const cotizacionA = await crearCotizacion(c)
      const cotizacionB = await crearCotizacion(c)
      const boxDeA = await crearBoxCotizacion(c, cotizacionA)
      const error = await rechazo(c, SQL_ITEM_EN_BOX, await parametrosItemEnBox(c, cotizacionB, boxDeA, 'CAB-001', 1))
      expect(error.constraint).toBe('cotizacion_items_box_fk')
    }))

  it('solo los productos individuales llevan importes de línea', () =>
    enTransaccion(async (c) => {
      const cotizacion = await crearCotizacion(c)
      const box = await crearBoxCotizacion(c, cotizacion)
      // Individual (box_id NULL) sin importes: rechazado.
      const parametros = await parametrosItemEnBox(c, cotizacion, box, 'CAB-001', 1)
      parametros[1] = null
      const error = await rechazo(c, SQL_ITEM_EN_BOX, parametros)
      expect(error.constraint).toBe('cotizacion_items_linea_ck')
    }))
})

describe('Orden de pedido: estados y despacho (§1.4, D34)', () => {
  it('solo nace de una cotización aprobada', () =>
    enTransaccion(async (c) => {
      const borrador = await crearCotizacion(c)
      const error = await rechazo(
        c,
        `INSERT INTO erp.ordenes_pedido
           (numero, cotizacion_id, cliente_id, vendedor_id, descuento_porcentaje, total_productos,
            descuento_total, base_imponible, iva_porcentaje, iva_total, total_pagar)
         SELECT erp.siguiente_numero('OP'), id, cliente_id, vendedor_id, 0, 100, 0, 86.96, 15, 13.04, 100
         FROM erp.cotizaciones WHERE id = $1`,
        [borrador],
      )
      expect(error.constraint).toBe('ordenes_pedido_cotizacion_aprobada')
    }))

  it('REGLA DURA: no se despacha sin la aprobación de Finanzas', () =>
    enTransaccion(async (c) => {
      const orden = await crearOrden(c)
      const parametros = [orden, await idBodegaDefault(c), await idUsuario(c, 'bodega')]

      const enviada = await rechazo(c, SQL_DESPACHO, parametros)
      expect(enviada.constraint).toBe('despacho_requiere_aprobacion')

      await registrarCliente(c, orden)
      const registrada = await rechazo(c, SQL_DESPACHO, parametros)
      expect(registrada.constraint).toBe('despacho_requiere_aprobacion')

      // Ni siquiera cambiando el estado a mano: falta el registro de la aprobación.
      const forzar = await rechazo(c, `UPDATE erp.ordenes_pedido SET estado = 'OP_DESPACHO_APROBADO' WHERE id = $1`, [orden])
      expect(forzar.constraint).toBe('despacho_requiere_aprobacion')
    }))

  it('no permite saltarse estados', () =>
    enTransaccion(async (c) => {
      const orden = await crearOrden(c)
      for (const estado of ['OP_DESPACHO_APROBADO', 'OP_DESPACHADA']) {
        const error = await rechazo(c, 'UPDATE erp.ordenes_pedido SET estado = $2 WHERE id = $1', [orden, estado])
        expect(error.constraint).toBe('ordenes_pedido_transicion_estado')
      }
    }))

  it('para registrar al cliente exige bodega y condición de pago (D28)', () =>
    enTransaccion(async (c) => {
      const orden = await crearOrden(c)
      const error = await rechazo(c, `UPDATE erp.ordenes_pedido SET estado = 'OP_CLIENTE_REGISTRADO' WHERE id = $1`, [orden])
      expect(error.constraint).toBe('ordenes_pedido_registro_ck')
    }))

  it('flujo completo: Finanzas aprueba con saldo pendiente, Bodega despacha y luego se registra el pago', () =>
    enTransaccion(async (c) => {
      const orden = await crearOrden(c)
      await registrarCliente(c, orden)

      // Aprobación sin ningún pago registrado: el saldo es solo informativo.
      await aprobarDespacho(c, orden, '100.00')

      await c.query(SQL_DESPACHO, [orden, await idBodegaDefault(c), await idUsuario(c, 'bodega')])
      await c.query(`UPDATE erp.ordenes_pedido SET estado = 'OP_DESPACHADA' WHERE id = $1`, [orden])

      // Un pago puede registrarse incluso después del despacho.
      await c.query(
        `INSERT INTO erp.pagos (orden_id, forma_pago_id, referencia, comprobante_archivo_id, monto, registrado_por)
         VALUES ($1, (SELECT id FROM erp.formas_pago WHERE nombre = 'Transferencia'), 'TRF-0001', $2, 100.00, $3)`,
        [orden, await crearArchivo(c, 'comprobante-flujo'), await idUsuario(c, 'finanzas')],
      )

      const { estado } = await uno<{ estado: string }>(c, 'SELECT estado FROM erp.ordenes_pedido WHERE id = $1', [orden])
      expect(estado).toBe('OP_DESPACHADA')

      // Una orden se despacha una sola vez y ya no cambia de estado.
      const otra = await rechazo(c, SQL_DESPACHO, [orden, await idBodegaDefault(c), await idUsuario(c, 'bodega')])
      expect(otra.constraint).toBe('despacho_requiere_aprobacion')
      const volver = await rechazo(c, `UPDATE erp.ordenes_pedido SET estado = 'OP_DESPACHO_APROBADO' WHERE id = $1`, [orden])
      expect(volver.constraint).toBe('ordenes_pedido_transicion_estado')
    }))

  it('no pasa a OP_DESPACHADA sin un despacho registrado', () =>
    enTransaccion(async (c) => {
      const orden = await crearOrden(c)
      await registrarCliente(c, orden)
      await aprobarDespacho(c, orden)
      const error = await rechazo(c, `UPDATE erp.ordenes_pedido SET estado = 'OP_DESPACHADA' WHERE id = $1`, [orden])
      expect(error.constraint).toBe('ordenes_pedido_transicion_estado')
    }))

  it('el rechazo exige comentario y después se puede aprobar', () =>
    enTransaccion(async (c) => {
      const orden = await crearOrden(c)
      await registrarCliente(c, orden)
      const finanzas = await idUsuario(c, 'finanzas')
      const rechazar = `
        INSERT INTO erp.aprobaciones_despacho (orden_id, usuario_id, decision, comentario, saldo_pendiente_al_aprobar)
        VALUES ($1, $2, 'RECHAZADO', $3, 100.00)`

      const sinComentario = await rechazo(c, rechazar, [orden, finanzas, '  '])
      expect(sinComentario.constraint).toBe('aprobaciones_despacho_comentario_ck')

      await c.query(rechazar, [orden, finanzas, 'Falta confirmar la transferencia'])
      await c.query(`UPDATE erp.ordenes_pedido SET estado = 'OP_DESPACHO_RECHAZADO' WHERE id = $1`, [orden])

      const despachar = await rechazo(c, SQL_DESPACHO, [orden, await idBodegaDefault(c), await idUsuario(c, 'bodega')])
      expect(despachar.constraint).toBe('despacho_requiere_aprobacion')

      await aprobarDespacho(c, orden) // OP_DESPACHO_RECHAZADO → OP_DESPACHO_APROBADO
    }))

  it('las líneas de la orden son inmutables', () =>
    enTransaccion(async (c) => {
      const orden = await crearOrden(c)
      const v = await valoresItem(c, 'CAB-001')
      const item = await uno<{ id: number }>(
        c,
        `INSERT INTO erp.orden_items
           (orden_id, producto_id, sku, nombre, proveedor_id, proveedor_ruc, proveedor_nombre, proveedor_email,
            cantidad, precio_unitario, costo_unitario, total_linea, descuento_linea, base_linea, iva_linea)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, 1, 6.90, $9, 6.90, 0, 6.00, 0.90) RETURNING id`,
        [orden, v.producto_id, v.sku, v.nombre, v.proveedor_id, v.proveedor_ruc, v.proveedor_nombre,
          v.proveedor_email, v.costo_unitario],
      )
      const editar = await rechazo(c, 'UPDATE erp.orden_items SET cantidad = 2 WHERE id = $1', [item.id])
      expect(editar.constraint).toBe('orden_lineas_inmutables')
      const borrar = await rechazo(c, 'DELETE FROM erp.orden_items WHERE id = $1', [item.id])
      expect(borrar.constraint).toBe('orden_lineas_inmutables')
    }))

  it('un pago no puede cubrir una parte de otra orden', () =>
    enTransaccion(async (c) => {
      const ordenA = await crearOrden(c)
      const ordenB = await crearOrden(c)
      const parte = await uno<{ id: number }>(
        c,
        'INSERT INTO erp.orden_partes_pago (orden_id, numero_parte, monto) VALUES ($1, 1, 50) RETURNING id',
        [ordenA],
      )
      const error = await rechazo(
        c,
        `INSERT INTO erp.pagos (orden_id, parte_pago_id, forma_pago_id, referencia, comprobante_archivo_id, monto, registrado_por)
         VALUES ($1, $2, (SELECT id FROM erp.formas_pago LIMIT 1), 'REF-1', $3, 50, $4)`,
        [ordenB, parte.id, await crearArchivo(c, 'comprobante-cruzado'), await idUsuario(c, 'finanzas')],
      )
      expect(error.constraint).toBe('pagos_parte_pago_fk')
    }))
})

describe('Maestros, catálogo y seguridad', () => {
  it('solo puede haber una bodega por defecto', () =>
    enTransaccion(async (c) => {
      const error = await rechazo(
        c,
        `INSERT INTO erp.bodegas (codigo, nombre, es_default) VALUES ('BOD-X', 'Otra default', TRUE)`,
      )
      expect(error.constraint).toBe('bodegas_una_default_uk')
    }))

  it('un producto siempre tiene proveedor (D3)', () =>
    enTransaccion(async (c) => {
      const error = await rechazo(
        c,
        `INSERT INTO catalogo.productos (sku, nombre, precio_venta, costo_proveedor) VALUES ('X-1', 'Sin proveedor', 1, 1)`,
      )
      expect(error.code).toBe('23502') // not_null_violation
      expect(error.column).toBe('proveedor_id')
    }))

  it('el cliente exige correo e identificación con formato válido (D8)', () =>
    enTransaccion(async (c) => {
      const insertar = `
        INSERT INTO erp.clientes (tipo_identificacion, identificacion, razon_social, email)
        VALUES ($1, $2, 'Cliente de prueba', $3)`

      const sinCorreo = await rechazo(c, insertar, ['CEDULA', '0101000032', null])
      expect(sinCorreo.column).toBe('email')

      const cedulaLarga = await rechazo(c, insertar, ['CEDULA', '1799900064001', 'a@b.test'])
      expect(cedulaLarga.constraint).toBe('clientes_identificacion_formato_ck')

      await c.query(insertar, ['CEDULA', '0101000032', 'a@b.test'])
      const repetido = await rechazo(c, insertar, ['CEDULA', '0101000032', 'otro@b.test'])
      expect(repetido.constraint).toBe('clientes_identificacion_uk')

      // No puede quedar REGISTRADO sin tipo, vendedor, bodega y quién lo registró.
      const incompleto = await rechazo(
        c,
        `UPDATE erp.clientes SET estado = 'REGISTRADO' WHERE identificacion = '0101000032'`,
      )
      expect(incompleto.constraint).toBe('clientes_registro_completo_ck')
    }))

  it('el nombre de usuario es único y en minúsculas', () =>
    enTransaccion(async (c) => {
      const insertar = `INSERT INTO erp.usuarios (username, email, nombre, password_hash) VALUES ($1, 'x@y.test', 'X', 'hash')`
      expect((await rechazo(c, insertar, ['admin'])).constraint).toBe('usuarios_username_uk')
      expect((await rechazo(c, insertar, ['Admin'])).constraint).toBe('usuarios_username_minusculas_ck')
    }))
})

describe('Transversal', () => {
  it('la numeración es consecutiva y con formato COD-AAAA-NNNNNN', () =>
    enTransaccion(async (c) => {
      const a = (await uno<{ n: string }>(c, `SELECT erp.siguiente_numero('OP') AS n`)).n
      const b = (await uno<{ n: string }>(c, `SELECT erp.siguiente_numero('OP') AS n`)).n
      expect(a).toMatch(/^OP-\d{4}-\d{6}$/)
      expect(Number(b.slice(-6))).toBe(Number(a.slice(-6)) + 1)
      // Cada tipo de documento lleva su propia cuenta.
      expect((await uno<{ n: string }>(c, `SELECT erp.siguiente_numero('COT') AS n`)).n).toMatch(/^COT-\d{4}-\d{6}$/)
    }))

  it('la auditoría es de solo inserción', () =>
    enTransaccion(async (c) => {
      const fila = await uno<{ id: number }>(
        c,
        `INSERT INTO erp.auditoria (entidad, entidad_id, accion, datos_despues)
         VALUES ('ordenes_pedido', 1, 'CAMBIO_ESTADO', '{"estado":"OP_ENVIADA"}') RETURNING id`,
      )
      expect((await rechazo(c, `UPDATE erp.auditoria SET accion = 'X' WHERE id = $1`, [fila.id])).constraint).toBe('solo_insercion')
      expect((await rechazo(c, 'DELETE FROM erp.auditoria WHERE id = $1', [fila.id])).constraint).toBe('solo_insercion')
    }))

  it('updated_at se actualiza solo', () =>
    enTransaccion(async (c) => {
      const fila = await uno<{ id: number }>(
        c,
        `INSERT INTO erp.tipos_cliente (nombre, updated_at) VALUES ('Tipo de prueba', '2000-01-01') RETURNING id`,
      )
      const despues = await uno<{ updated_at: Date }>(
        c,
        'UPDATE erp.tipos_cliente SET activo = FALSE WHERE id = $1 RETURNING updated_at',
        [fila.id],
      )
      expect(despues.updated_at.getFullYear()).toBeGreaterThan(2000)
    }))

  it('una factura de proveedor no se carga dos veces (clave de acceso única)', () =>
    enTransaccion(async (c) => {
      const xml = await crearArchivo(c, 'factura-xml')
      const insertar = `
        INSERT INTO erp.facturas_proveedor
          (proveedor_ruc, numero_factura, clave_acceso, fecha_emision, subtotal, iva, total, archivo_xml_id, origen)
        VALUES ('1799900013001', '001-001-000000001', $1, '2026-12-18', 86.96, 13.04, 100.00, $2, 'MANUAL')`
      const clave = '1'.repeat(49)

      await c.query(insertar, [clave, xml])
      expect((await rechazo(c, insertar, [clave, xml])).constraint).toBe('facturas_proveedor_clave_acceso_uk')

      // No puede quedar ASOCIADA sin orden.
      const asociar = await rechazo(c, `UPDATE erp.facturas_proveedor SET estado = 'ASOCIADA' WHERE clave_acceso = $1`, [clave])
      expect(asociar.constraint).toBe('facturas_proveedor_asociacion_ck')
    }))
})
