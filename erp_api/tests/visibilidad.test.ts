import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { listarOrdenes } from '../src/modules/ordenes/ordenes.repository.ts'
import { aprobarDespacho, cerrarPool, crearCotizacion, crearOrden, obtenerPool, registrarCliente } from './ayudas.ts'
import {
  type Cookies,
  type Entorno,
  iniciarSesion,
  pedir,
  prepararApi,
  restablecerUsuarios,
} from './ayudas-api.ts'

interface Resumen {
  id: number
  vendedor: { id: number; nombre: string }
  estado: string
}

let entorno: Entorno
const sesiones: Record<string, Cookies> = {}
const ids: Record<string, number> = {}

// Datos de la prueba (se borran al final):
//   vendedor1 → cotización en borrador + orden OP_ENVIADA
//   vendedor2 → cotización en borrador + orden OP_DESPACHO_APROBADO
const datos = { cotV1: 0, cotV2: 0, ordenV1: 0, ordenV2: 0 }

beforeAll(async () => {
  entorno = await prepararApi()
  await restablecerUsuarios(entorno.db)

  const cliente = await obtenerPool().connect()
  try {
    datos.cotV1 = await crearCotizacion(cliente, 'vendedor1')
    datos.cotV2 = await crearCotizacion(cliente, 'vendedor2')
    datos.ordenV1 = await crearOrden(cliente, 'vendedor1')
    datos.ordenV2 = await crearOrden(cliente, 'vendedor2')
    await registrarCliente(cliente, datos.ordenV2)
    await aprobarDespacho(cliente, datos.ordenV2)
  } finally {
    cliente.release()
  }

  for (const username of ['admin', 'vendedor1', 'vendedor2', 'contabilidad', 'finanzas', 'bodega', 'multirol']) {
    sesiones[username] = await iniciarSesion(entorno.app, username)
    ids[username] = (
      await entorno.db.selectFrom('erp.usuarios').select('id').where('username', '=', username).executeTakeFirstOrThrow()
    ).id
  }
})

afterAll(async () => {
  const ordenes = [datos.ordenV1, datos.ordenV2]
  const cotizaciones = await entorno.db
    .selectFrom('erp.ordenes_pedido')
    .select('cotizacion_id')
    .where('id', 'in', ordenes)
    .execute()
  await entorno.db.deleteFrom('erp.aprobaciones_despacho').where('orden_id', 'in', ordenes).execute()
  await entorno.db.deleteFrom('erp.ordenes_pedido').where('id', 'in', ordenes).execute()
  await entorno.db
    .deleteFrom('erp.cotizaciones')
    .where('id', 'in', [datos.cotV1, datos.cotV2, ...cotizaciones.map((c) => c.cotizacion_id)])
    .execute()

  await restablecerUsuarios(entorno.db)
  await entorno.cerrar()
  await cerrarPool()
})

const sesion = (username: string): Cookies => {
  const cookies = sesiones[username]
  if (!cookies) throw new Error(`No hay sesión de ${username}`)
  return cookies
}

async function listar(username: string, recurso: 'cotizaciones' | 'ordenes'): Promise<Resumen[]> {
  const respuesta = await pedir(entorno.app, sesion(username), 'GET', `/api/${recurso}`)
  expect(respuesta.statusCode, `${username} listando ${recurso}`).toBe(200)
  return (respuesta.json() as Record<string, Resumen[]>)[recurso] ?? []
}

const estado = async (username: string, url: string) =>
  (await pedir(entorno.app, sesion(username), 'GET', url)).statusCode

describe('El vendedor solo ve lo suyo (D21, 3.3)', () => {
  it('en el listado de cotizaciones no aparecen las de otro vendedor', async () => {
    const deV1 = await listar('vendedor1', 'cotizaciones')
    expect(deV1.map((c) => c.id)).toContain(datos.cotV1)
    expect(deV1.map((c) => c.id)).not.toContain(datos.cotV2)
    expect(deV1.every((c) => c.vendedor.id === ids.vendedor1)).toBe(true)

    const deV2 = await listar('vendedor2', 'cotizaciones')
    expect(deV2.map((c) => c.id)).toContain(datos.cotV2)
    expect(deV2.every((c) => c.vendedor.id === ids.vendedor2)).toBe(true)
  })

  it('pedir por id una cotización ajena responde 404, igual que una que no existe', async () => {
    expect(await estado('vendedor1', `/api/cotizaciones/${datos.cotV1}`)).toBe(200)
    expect(await estado('vendedor1', `/api/cotizaciones/${datos.cotV2}`)).toBe(404)
    expect(await estado('vendedor1', '/api/cotizaciones/999999999')).toBe(404)
    expect(await estado('vendedor1', '/api/cotizaciones/abc')).toBe(404)
  })

  it('lo mismo con las órdenes de pedido, aunque la ajena ya tenga despacho aprobado', async () => {
    const deV1 = await listar('vendedor1', 'ordenes')
    expect(deV1.map((o) => o.id)).toContain(datos.ordenV1)
    expect(deV1.map((o) => o.id)).not.toContain(datos.ordenV2)
    expect(deV1.every((o) => o.vendedor.id === ids.vendedor1)).toBe(true)

    expect(await estado('vendedor1', `/api/ordenes/${datos.ordenV1}`)).toBe(200)
    expect(await estado('vendedor1', `/api/ordenes/${datos.ordenV2}`)).toBe(404)
    expect(await estado('vendedor2', `/api/ordenes/${datos.ordenV2}`)).toBe(200)
    expect(await estado('vendedor2', `/api/ordenes/${datos.ordenV1}`)).toBe(404)
  })
})

describe('Contabilidad, Finanzas y Admin ven todo', () => {
  for (const username of ['admin', 'contabilidad', 'finanzas', 'multirol']) {
    it(`${username} ve las cotizaciones y órdenes de todos los vendedores`, async () => {
      const cotizaciones = (await listar(username, 'cotizaciones')).map((c) => c.id)
      expect(cotizaciones).toEqual(expect.arrayContaining([datos.cotV1, datos.cotV2]))

      const ordenes = (await listar(username, 'ordenes')).map((o) => o.id)
      expect(ordenes).toEqual(expect.arrayContaining([datos.ordenV1, datos.ordenV2]))

      expect(await estado(username, `/api/cotizaciones/${datos.cotV2}`)).toBe(200)
      expect(await estado(username, `/api/ordenes/${datos.ordenV1}`)).toBe(200)
    })
  }
})

describe('Bodega solo ve órdenes con despacho aprobado o despachadas', () => {
  it('no ve cotizaciones', async () => {
    expect(await estado('bodega', '/api/cotizaciones')).toBe(403)
    expect(await estado('bodega', `/api/cotizaciones/${datos.cotV1}`)).toBe(403)
  })

  it('ve la orden aprobada por Finanzas y no la que sigue en OP_ENVIADA', async () => {
    const ordenes = await listar('bodega', 'ordenes')
    expect(ordenes.map((o) => o.id)).toContain(datos.ordenV2)
    expect(ordenes.map((o) => o.id)).not.toContain(datos.ordenV1)
    expect(ordenes.every((o) => ['OP_DESPACHO_APROBADO', 'OP_DESPACHADA'].includes(o.estado))).toBe(true)

    expect(await estado('bodega', `/api/ordenes/${datos.ordenV2}`)).toBe(200)
    expect(await estado('bodega', `/api/ordenes/${datos.ordenV1}`)).toBe(404)
  })
})

describe('Varios roles: la visibilidad se suma (D20)', () => {
  it('un Vendedor que además es Bodega ve sus órdenes y las que están por despachar', async () => {
    const vendedor1 = ids.vendedor1 ?? 0
    const visibles = await listarOrdenes(entorno.db, { todas: false, propiasDe: vendedor1, despacho: true })
    expect(visibles.map((o) => o.id)).toEqual(expect.arrayContaining([datos.ordenV1, datos.ordenV2]))

    const sinPermisos = await listarOrdenes(entorno.db, { todas: false, propiasDe: null, despacho: false })
    expect(sinPermisos).toEqual([])
  })
})
