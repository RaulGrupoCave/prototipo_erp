import { readFileSync } from 'node:fs'
import { afterAll, describe, expect, it } from 'vitest'
import { crearApp } from '../src/app.ts'
import { crearDb, crearPool } from '../src/db/conexion.ts'
import { generarDocs } from '../src/db/generar-docs.ts'
import { generarTipos } from '../src/db/generar-tipos.ts'
import { leerEstructura } from '../src/db/introspeccion.ts'
import { migrar } from '../src/db/migrador.ts'
import path from 'node:path'
import { RAIZ_API } from '../src/config/env.ts'

const pool = crearPool()
afterAll(() => pool.end())

const leer = (...partes: string[]) => readFileSync(path.join(RAIZ_API, ...partes), 'utf8').replace(/\r\n/g, '\n')

/** Tablas definidas en PLAN §3. */
const TABLAS_DEL_PLAN = [
  'catalogo.proveedores', 'catalogo.productos', 'catalogo.posi_box_preestablecidas', 'catalogo.posi_box_preestablecida_items',
  'erp.roles', 'erp.permisos', 'erp.rol_permisos', 'erp.usuarios', 'erp.usuario_roles', 'erp.sesiones',
  'erp.tipos_cliente', 'erp.bodegas', 'erp.formas_pago', 'erp.clientes',
  'erp.cotizaciones', 'erp.cotizacion_boxes', 'erp.cotizacion_items', 'erp.ordenes_pedido',
  'erp.orden_proveedor_documentos', 'erp.orden_boxes', 'erp.orden_items',
  'erp.revisiones_contables', 'erp.orden_partes_pago', 'erp.pagos', 'erp.aprobaciones_despacho', 'erp.despachos',
  'erp.archivos', 'erp.correos_entrantes', 'erp.facturas_proveedor', 'erp.factura_proveedor_detalles',
  'erp.correos_salientes', 'erp.plantillas_correo', 'erp.notificaciones',
  'erp.auditoria', 'erp.secuencias', 'erp.parametros',
]

describe('Estructura de la base de datos', () => {
  it('existen todas las tablas del plan (§3) y ninguna de más', async () => {
    const tablas = await leerEstructura(pool)
    expect(tablas.map((t) => t.nombreCompleto).sort()).toEqual([...TABLAS_DEL_PLAN].sort())
  })

  it('todas las tablas tienen created_at y updated_at (salvo auditoría) y están documentadas', async () => {
    for (const tabla of await leerEstructura(pool)) {
      const columnas = tabla.columnas.map((c) => c.nombre)
      expect(columnas, tabla.nombreCompleto).toContain('created_at')
      if (tabla.nombreCompleto !== 'erp.auditoria') expect(columnas, tabla.nombreCompleto).toContain('updated_at')
      expect(tabla.comentario, `${tabla.nombreCompleto} sin COMMENT ON TABLE`).toBeTruthy()
    }
  })

  it('el dinero es NUMERIC(12,2) y los porcentajes NUMERIC(5,2)', async () => {
    for (const tabla of await leerEstructura(pool)) {
      for (const columna of tabla.columnas) {
        if (columna.tipoBase !== 'numeric') continue
        const esperado = columna.nombre.endsWith('_porcentaje')
          ? 'numeric(5,2)'
          : // El XML del SRI trae cantidad y precio unitario con hasta 6 decimales.
            tabla.nombre === 'factura_proveedor_detalles' && ['cantidad', 'precio_unitario'].includes(columna.nombre)
            ? 'numeric(18,6)'
            : 'numeric(12,2)'
        expect(columna.tipoSql, `${tabla.nombreCompleto}.${columna.nombre}`).toBe(esperado)
      }
    }
  })

  it('no quedan migraciones pendientes y volver a migrar no hace nada', async () => {
    expect(await migrar(pool)).toEqual([])
  })

  it('los tipos de Kysely y el diccionario de datos están al día con las migraciones', async () => {
    const tablas = await leerEstructura(pool)
    const aviso = 'Desactualizado: ejecuta `pnpm db:migrate && pnpm db:docs`'
    expect(leer('src', 'db', 'tipos.generado.ts'), aviso).toBe(generarTipos(tablas))
    expect(leer('docs', 'base-de-datos.md'), aviso).toBe(generarDocs(tablas))
  })
})

describe('API', () => {
  it('GET /api/salud responde y llega a la base de datos', async () => {
    const db = crearDb(crearPool())
    const app = crearApp({ db })
    try {
      const respuesta = await app.inject({ method: 'GET', url: '/api/salud' })
      expect(respuesta.statusCode).toBe(200)
      expect(respuesta.json()).toEqual({ estado: 'ok', baseDeDatos: 'ok' })
    } finally {
      await app.close()
      await db.destroy()
    }
  })
})
