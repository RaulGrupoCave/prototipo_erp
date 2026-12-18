import { afterAll, describe, expect, it } from 'vitest'
import { crearDb, crearPool } from '../src/db/conexion.ts'
import { PERMISOS, POSI_BOX, PRODUCTOS, USUARIOS } from '../src/seeds/datos.ts'
import { sembrar } from '../src/seeds/index.ts'

const pool = crearPool()
const db = crearDb(pool)
afterAll(() => db.destroy())

/** Permisos efectivos de un usuario = unión de los permisos de todos sus roles (D20). */
async function permisosDe(username: string): Promise<string[]> {
  const filas = await db
    .selectFrom('erp.usuarios as u')
    .innerJoin('erp.usuario_roles as ur', 'ur.usuario_id', 'u.id')
    .innerJoin('erp.rol_permisos as rp', 'rp.rol_id', 'ur.rol_id')
    .innerJoin('erp.permisos as p', 'p.id', 'rp.permiso_id')
    .where('u.username', '=', username)
    .select('p.codigo')
    .distinct()
    .orderBy('p.codigo')
    .execute()
  return filas.map((f) => f.codigo)
}

async function contar(tabla: 'erp.usuarios' | 'erp.roles' | 'catalogo.proveedores' | 'catalogo.productos' | 'catalogo.posi_box_preestablecidas' | 'erp.clientes' | 'erp.rol_permisos'): Promise<number> {
  const fila = await db.selectFrom(tabla).select((eb) => eb.fn.countAll<string>().as('n')).executeTakeFirstOrThrow()
  return Number(fila.n)
}

describe('Datos de ejemplo', () => {
  it('carga lo previsto en el plan (Fase 2.2)', async () => {
    expect(await contar('erp.roles')).toBe(5)
    expect(await contar('erp.usuarios')).toBe(USUARIOS.length)
    expect(await contar('catalogo.proveedores')).toBe(4)
    expect(await contar('catalogo.productos')).toBe(20)
    expect(await contar('catalogo.posi_box_preestablecidas')).toBe(3)
    expect(await contar('erp.clientes')).toBe(3)
  })

  it('es idempotente: sembrar otra vez no duplica nada', async () => {
    const antes = await Promise.all([contar('erp.usuarios'), contar('catalogo.productos'), contar('erp.rol_permisos')])
    await sembrar(db, { archivoCredenciales: null })
    const despues = await Promise.all([contar('erp.usuarios'), contar('catalogo.productos'), contar('erp.rol_permisos')])
    expect(despues).toEqual(antes)
  })

  it('las contraseñas se guardan solo como hash Argon2id', async () => {
    const usuarios = await db.selectFrom('erp.usuarios').select(['username', 'password_hash', 'email']).execute()
    for (const usuario of usuarios) {
      expect(usuario.password_hash, usuario.username).toMatch(/^\$argon2id\$/)
      expect(usuario.email, usuario.username).toMatch(/@positronics\.test$/)
    }
  })
})

describe('Roles y permisos (matriz de PLAN §2)', () => {
  it('ADMIN tiene todos los permisos', async () => {
    expect(await permisosDe('admin')).toEqual(PERMISOS.map((p) => p.codigo).sort())
  })

  it('cada rol recibe exactamente lo que le toca', async () => {
    expect(await permisosDe('bodega')).toEqual(['despacho.registrar', 'notificacion.recibir', 'orden.ver_despacho'])
    expect(await permisosDe('vendedor1')).toEqual([
      'cotizacion.aprobar',
      'cotizacion.editar',
      'cotizacion.precio_box_personalizada',
      'notificacion.recibir',
      'orden.ver_propias',
      'sri.consultar',
    ])
    expect(await permisosDe('finanzas')).toEqual([
      'despacho.aprobar',
      'factura_proveedor.ver',
      'historial.ver',
      'notificacion.recibir',
      'orden.ver_todas',
      'pago.registrar',
    ])

    const contabilidad = await permisosDe('contabilidad')
    expect(contabilidad).toContain('cliente.registrar')
    expect(contabilidad).toContain('factura_proveedor.conciliar')
    // Contabilidad no aprueba despachos ni registra pagos; Finanzas no concilia facturas.
    expect(contabilidad).not.toContain('despacho.aprobar')
    expect(contabilidad).not.toContain('pago.registrar')
    expect(await permisosDe('finanzas')).not.toContain('factura_proveedor.conciliar')
  })

  it('un usuario con varios roles tiene la unión de sus permisos (D20)', async () => {
    const union = [...new Set([...(await permisosDe('contabilidad')), ...(await permisosDe('finanzas'))])].sort()
    const multirol = await permisosDe('multirol')
    expect(multirol).toEqual(union)
    expect(multirol).toContain('cliente.registrar') // de Contabilidad
    expect(multirol).toContain('despacho.aprobar') // de Finanzas
    expect(multirol).not.toContain('usuarios.gestionar')
  })
})

describe('Catálogo y maestros de ejemplo', () => {
  it('hay productos sin stock y todos tienen proveedor y costo acordado', async () => {
    const productos = await db
      .selectFrom('catalogo.productos as p')
      .innerJoin('catalogo.proveedores as pr', 'pr.id', 'p.proveedor_id')
      .select(['p.sku', 'p.stock', 'p.precio_venta', 'p.costo_proveedor', 'pr.ruc'])
      .execute()

    expect(productos).toHaveLength(PRODUCTOS.length)
    expect(productos.filter((p) => p.stock === 0).length).toBeGreaterThanOrEqual(1)
    for (const producto of productos) {
      // El costo acordado es distinto del precio de venta (D17).
      expect(Number(producto.costo_proveedor), producto.sku).toBeLessThan(Number(producto.precio_venta))
      expect(producto.ruc).toMatch(/^\d{13}$/)
    }
  })

  it('cada Posi Box preestablecida tiene entre 1 y 4 unidades (D6)', async () => {
    const boxes = await db
      .selectFrom('catalogo.posi_box_preestablecida_items')
      .select(['posi_box_id', (eb) => eb.fn.sum<string>('cantidad').as('unidades')])
      .groupBy('posi_box_id')
      .execute()

    expect(boxes).toHaveLength(POSI_BOX.length)
    for (const box of boxes) {
      expect(Number(box.unidades)).toBeGreaterThanOrEqual(1)
      expect(Number(box.unidades)).toBeLessThanOrEqual(4)
    }
  })

  it('la bodega por defecto tiene un encargado con correo (D13)', async () => {
    const bodegas = await db
      .selectFrom('erp.bodegas as b')
      .innerJoin('erp.usuarios as u', 'u.id', 'b.encargado_usuario_id')
      .where('b.es_default', '=', true)
      .select(['b.codigo', 'u.username', 'u.email'])
      .execute()

    expect(bodegas).toHaveLength(1)
    expect(bodegas[0]?.username).toBe('bodega')
    expect(bodegas[0]?.email).toContain('@')
  })

  it('el IVA es 15 % y hay un cliente con descuento previo para la precarga (D4, D23)', async () => {
    const iva = await db.selectFrom('erp.parametros').select('valor').where('clave', '=', 'IVA_PORCENTAJE').executeTakeFirstOrThrow()
    expect(iva.valor).toBe('15')

    const cliente = await db
      .selectFrom('erp.clientes')
      .select(['descuento_porcentaje', 'estado'])
      .where('identificacion', '=', '1799900056001')
      .executeTakeFirstOrThrow()
    expect(cliente.descuento_porcentaje).toBe('10.00')
    expect(cliente.estado).toBe('REGISTRADO')

    const formas = await db.selectFrom('erp.formas_pago').select('nombre').orderBy('nombre').execute()
    expect(formas.map((f) => f.nombre)).toEqual(['Depósito', 'Efectivo', 'Tarjeta', 'Transferencia'])
  })
})
