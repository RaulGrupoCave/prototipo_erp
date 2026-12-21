import { randomBytes } from 'node:crypto'
import { writeFileSync } from 'node:fs'
import path from 'node:path'
import argon2 from 'argon2'
import { sql } from 'kysely'
import { env, RAIZ_API } from '../config/env.ts'
import type { Db } from '../db/conexion.ts'
import { PLANTILLAS_PROVISIONALES, TIPOS_DE_CORREO } from '../modules/correo/plantillas.ts'
import {
  BODEGAS,
  CLIENTES,
  FORMAS_PAGO,
  PARAMETROS,
  PERMISOS,
  POSI_BOX,
  PRODUCTOS,
  PROVEEDORES,
  ROLES,
  TIPOS_CLIENTE,
  USUARIOS,
} from './datos.ts'

/** Archivo local (ignorado por git) con las contraseñas generadas para los usuarios de ejemplo. */
export const ARCHIVO_CREDENCIALES = path.join(RAIZ_API, '.credenciales-seed.local')

export interface OpcionesSiembra {
  /** Dónde guardar las contraseñas generadas. `null` = no guardarlas (pruebas). */
  archivoCredenciales?: string | null
}

export interface ResultadoSiembra {
  usuarios: number
  proveedores: number
  productos: number
  posiBox: number
  clientes: number
  /** Ruta del archivo de credenciales escrito, si se escribió. */
  archivoCredenciales: string | null
}

function requerido<T>(mapa: Map<string, T>, clave: string, que: string): T {
  const valor = mapa.get(clave)
  if (valor === undefined) throw new Error(`Datos de ejemplo inconsistentes: no existe ${que} "${clave}"`)
  return valor
}

/**
 * Carga los datos de ejemplo. Es idempotente: se puede ejecutar varias veces
 * (actualiza lo existente por su clave natural). Las contraseñas de los usuarios
 * de ejemplo se regeneran en cada ejecución.
 */
export async function sembrar(db: Db, opciones: OpcionesSiembra = {}): Promise<ResultadoSiembra> {
  const archivoCredenciales =
    opciones.archivoCredenciales === undefined ? ARCHIVO_CREDENCIALES : opciones.archivoCredenciales

  // El hash es lento a propósito: se calcula fuera de la transacción.
  const credenciales = await Promise.all(
    USUARIOS.map(async (usuario) => {
      const clave = env.SEED_PASSWORD_USUARIOS ?? randomBytes(12).toString('base64url')
      return {
        username: usuario.username,
        clave,
        hash: await argon2.hash(clave, { type: argon2.argon2id }),
      }
    }),
  )
  const hashPorUsuario = new Map(credenciales.map((c) => [c.username, c.hash]))

  await db.transaction().execute(async (trx) => {
    // ── Parámetros y maestros simples ──
    for (const parametro of PARAMETROS) {
      await trx
        .insertInto('erp.parametros')
        .values(parametro)
        .onConflict((oc) =>
          oc.column('clave').doUpdateSet({ valor: parametro.valor, descripcion: parametro.descripcion }),
        )
        .execute()
    }
    for (const nombre of TIPOS_CLIENTE) {
      await trx
        .insertInto('erp.tipos_cliente')
        .values({ nombre })
        .onConflict((oc) => oc.column('nombre').doNothing())
        .execute()
    }
    for (const nombre of FORMAS_PAGO) {
      await trx
        .insertInto('erp.formas_pago')
        .values({ nombre })
        .onConflict((oc) => oc.column('nombre').doNothing())
        .execute()
    }

    // ── Plantillas de correo (provisionales hasta recibir los formatos) ──
    for (const tipo of TIPOS_DE_CORREO) {
      const { asunto, cuerpoHtml } = PLANTILLAS_PROVISIONALES[tipo]
      await trx
        .insertInto('erp.plantillas_correo')
        .values({ tipo, asunto, cuerpo_html: cuerpoHtml })
        .onConflict((oc) => oc.column('tipo').doUpdateSet({ asunto, cuerpo_html: cuerpoHtml }))
        .execute()
    }

    // ── Roles y permisos ──
    for (const rol of ROLES) {
      await trx
        .insertInto('erp.roles')
        .values(rol)
        .onConflict((oc) => oc.column('codigo').doUpdateSet({ nombre: rol.nombre }))
        .execute()
    }
    for (const permiso of PERMISOS) {
      await trx
        .insertInto('erp.permisos')
        .values({ codigo: permiso.codigo, descripcion: permiso.descripcion })
        .onConflict((oc) => oc.column('codigo').doUpdateSet({ descripcion: permiso.descripcion }))
        .execute()
    }
    const roles = new Map(
      (await trx.selectFrom('erp.roles').select(['id', 'codigo']).execute()).map((r) => [r.codigo as string, r.id]),
    )
    const permisos = new Map(
      (await trx.selectFrom('erp.permisos').select(['id', 'codigo']).execute()).map((p) => [p.codigo, p.id]),
    )
    // La matriz del seed es la fuente de verdad: se reemplaza completa.
    await trx.deleteFrom('erp.rol_permisos').execute()
    await trx
      .insertInto('erp.rol_permisos')
      .values(
        PERMISOS.flatMap((permiso) =>
          // ADMIN tiene todos los permisos.
          ['ADMIN', ...permiso.roles].map((codigoRol) => ({
            rol_id: requerido(roles, codigoRol, 'el rol'),
            permiso_id: requerido(permisos, permiso.codigo, 'el permiso'),
          })),
        ),
      )
      .execute()

    // ── Usuarios ──
    const usuarios = new Map<string, number>()
    for (const usuario of USUARIOS) {
      const password_hash = requerido(hashPorUsuario, usuario.username, 'el hash del usuario')
      const fila = await trx
        .insertInto('erp.usuarios')
        .values({ username: usuario.username, email: usuario.email, nombre: usuario.nombre, telefono: usuario.telefono, password_hash })
        .onConflict((oc) =>
          oc.column('username').doUpdateSet({
            email: usuario.email,
            nombre: usuario.nombre,
            telefono: usuario.telefono,
            password_hash,
            activo: true,
            intentos_fallidos: 0,
          }),
        )
        .returning('id')
        .executeTakeFirstOrThrow()
      usuarios.set(usuario.username, fila.id)

      await trx.deleteFrom('erp.usuario_roles').where('usuario_id', '=', fila.id).execute()
      await trx
        .insertInto('erp.usuario_roles')
        .values(usuario.roles.map((codigo) => ({ usuario_id: fila.id, rol_id: requerido(roles, codigo, 'el rol') })))
        .execute()
    }

    // ── Bodegas ──
    // Primero se quita la marca de default para no chocar con el índice único parcial.
    await trx.updateTable('erp.bodegas').set({ es_default: false }).where('es_default', '=', true).execute()
    const bodegas = new Map<string, number>()
    for (const bodega of BODEGAS) {
      const valores = {
        nombre: bodega.nombre,
        direccion: bodega.direccion,
        es_default: bodega.es_default,
        encargado_usuario_id: requerido(usuarios, bodega.encargado, 'el usuario encargado'),
      }
      const fila = await trx
        .insertInto('erp.bodegas')
        .values({ codigo: bodega.codigo, ...valores })
        .onConflict((oc) => oc.column('codigo').doUpdateSet(valores))
        .returning('id')
        .executeTakeFirstOrThrow()
      bodegas.set(bodega.codigo, fila.id)
    }

    // ── Catálogo: proveedores, productos y Posi Box preestablecidas ──
    const proveedores = new Map<string, number>()
    for (const proveedor of PROVEEDORES) {
      const { ruc, ...resto } = proveedor
      const fila = await trx
        .insertInto('catalogo.proveedores')
        .values(proveedor)
        .onConflict((oc) => oc.column('ruc').doUpdateSet(resto))
        .returning('id')
        .executeTakeFirstOrThrow()
      proveedores.set(ruc, fila.id)
    }

    const productos = new Map<string, number>()
    for (const producto of PRODUCTOS) {
      const { sku, proveedor_ruc, ...resto } = producto
      const valores = { ...resto, proveedor_id: requerido(proveedores, proveedor_ruc, 'el proveedor') }
      const fila = await trx
        .insertInto('catalogo.productos')
        .values({ sku, ...valores })
        .onConflict((oc) => oc.column('sku').doUpdateSet(valores))
        .returning('id')
        .executeTakeFirstOrThrow()
      productos.set(sku, fila.id)
    }

    for (const box of POSI_BOX) {
      const valores = { nombre: box.nombre, precio_venta: box.precio_venta }
      const fila = await trx
        .insertInto('catalogo.posi_box_preestablecidas')
        .values({ codigo: box.codigo, ...valores })
        .onConflict((oc) => oc.column('codigo').doUpdateSet(valores))
        .returning('id')
        .executeTakeFirstOrThrow()

      await trx.deleteFrom('catalogo.posi_box_preestablecida_items').where('posi_box_id', '=', fila.id).execute()
      await trx
        .insertInto('catalogo.posi_box_preestablecida_items')
        .values(
          box.items.map((item) => ({
            posi_box_id: fila.id,
            producto_id: requerido(productos, item.sku, 'el producto'),
            cantidad: item.cantidad,
          })),
        )
        .execute()
    }

    // ── Clientes ──
    const tiposCliente = new Map(
      (await trx.selectFrom('erp.tipos_cliente').select(['id', 'nombre']).execute()).map((t) => [t.nombre, t.id]),
    )
    const contabilidad = requerido(usuarios, 'contabilidad', 'el usuario')
    for (const cliente of CLIENTES) {
      const { identificacion, registro, ...resto } = cliente
      const valores = {
        ...resto,
        estado: registro ? ('REGISTRADO' as const) : ('PRE_REGISTRO' as const),
        tipo_cliente_id: registro ? requerido(tiposCliente, registro.tipo_cliente, 'el tipo de cliente') : null,
        vendedor_id: registro ? requerido(usuarios, registro.vendedor, 'el usuario') : null,
        bodega_id: registro ? requerido(bodegas, registro.bodega, 'la bodega') : null,
        registrado_por: registro ? contabilidad : null,
        registrado_en: registro ? sql<Date>`now()` : null,
      }
      await trx
        .insertInto('erp.clientes')
        .values({ identificacion, ...valores })
        .onConflict((oc) => oc.column('identificacion').doUpdateSet(valores))
        .execute()
    }
  })

  // Las contraseñas solo existen en este archivo local; no se imprimen ni se versionan.
  if (archivoCredenciales) {
    const lineas = [
      '# Usuarios de ejemplo del prototipo — generado por `pnpm db:seed`.',
      '# Archivo LOCAL, ignorado por git. No lo compartas ni lo subas al repositorio.',
      '# Se regenera (con contraseñas nuevas) cada vez que se ejecuta el seed.',
      '',
      ...credenciales.map((c) => {
        const usuario = USUARIOS.find((u) => u.username === c.username)
        return `${c.username.padEnd(14)} ${c.clave.padEnd(20)} roles: ${usuario?.roles.join(', ') ?? ''}`
      }),
      '',
    ]
    writeFileSync(archivoCredenciales, lineas.join('\n'), { encoding: 'utf8', mode: 0o600 })
  }

  return {
    usuarios: USUARIOS.length,
    proveedores: PROVEEDORES.length,
    productos: PRODUCTOS.length,
    posiBox: POSI_BOX.length,
    clientes: CLIENTES.length,
    archivoCredenciales: archivoCredenciales ?? null,
  }
}
