import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { crearServicioNotificaciones } from '../src/modules/notificaciones/notificaciones.service.ts'
import { cerrarPool } from './ayudas.ts'
import { type Cookies, type Entorno, iniciarSesion, pedir, prepararApi, restablecerUsuarios } from './ayudas-api.ts'

interface Notificacion {
  id: number
  tipo: string
  titulo: string
  mensaje: string
  entidad: string | null
  entidadId: number | null
  leida: boolean
  creadaEn: string
}
interface Bandeja {
  notificaciones: Notificacion[]
  noLeidas: number
}

/** Marca de los avisos de estas pruebas, para borrarlos al terminar. */
const TIPO = 'PRUEBA_NOTIFICACIONES'
const USUARIOS = ['admin', 'vendedor1', 'vendedor2', 'contabilidad', 'finanzas', 'bodega', 'multirol']

let entorno: Entorno
const sesiones: Record<string, Cookies> = {}
const usuarios: Record<string, number> = {}

const sesion = (username: string): Cookies => {
  const cookies = sesiones[username]
  if (!cookies) throw new Error(`No hay sesión de ${username}`)
  return cookies
}
const get = (username: string | null, url: string) => pedir(entorno.app, username === null ? null : sesion(username), 'GET', url)
const post = (username: string | null, url: string) => pedir(entorno.app, username === null ? null : sesion(username), 'POST', url, {})

async function bandeja(username: string): Promise<Bandeja> {
  const respuesta = await get(username, '/api/notificaciones')
  expect(respuesta.statusCode, respuesta.body).toBe(200)
  return respuesta.json() as Bandeja
}
/** Solo los avisos de estas pruebas (la bandeja puede traer otros). */
const propias = (lista: Bandeja) => lista.notificaciones.filter((n) => n.tipo === TIPO)

/** Deja un aviso como lo haría otro módulo del ERP (p. ej. Finanzas al aprobar un despacho). */
async function avisar(username: string, titulo: string, entidadId: number | null = null): Promise<void> {
  const usuarioId = usuarios[username]
  if (usuarioId === undefined) throw new Error(`No existe el usuario ${username}`)
  await crearServicioNotificaciones({ db: entorno.db }).notificar(entorno.db, {
    usuarioId,
    tipo: TIPO,
    titulo,
    mensaje: `Detalle de: ${titulo}`,
    entidad: entidadId === null ? null : 'ordenes_pedido',
    entidadId,
  })
}

beforeAll(async () => {
  entorno = await prepararApi()
  await restablecerUsuarios(entorno.db)
  for (const username of USUARIOS) {
    sesiones[username] = await iniciarSesion(entorno.app, username)
    usuarios[username] = (
      await entorno.db.selectFrom('erp.usuarios').select('id').where('username', '=', username).executeTakeFirstOrThrow()
    ).id
  }
  await entorno.db.deleteFrom('erp.notificaciones').where('tipo', '=', TIPO).execute()
})

afterAll(async () => {
  await entorno.db.deleteFrom('erp.notificaciones').where('tipo', '=', TIPO).execute()
  await restablecerUsuarios(entorno.db)
  await entorno.cerrar()
  await cerrarPool()
})

describe('Notificaciones en la aplicación (5.5, D13)', () => {
  it('todos los roles tienen campana; sin sesión, 401', async () => {
    expect((await get(null, '/api/notificaciones')).statusCode).toBe(401)
    expect((await post(null, '/api/notificaciones/leer-todas')).statusCode).toBe(401)
    for (const username of USUARIOS) {
      expect((await get(username, '/api/notificaciones')).statusCode, username).toBe(200)
    }
  })

  it('la campana empieza vacía', async () => {
    const vacia = await bandeja('bodega')
    expect(propias(vacia)).toEqual([])
    expect(vacia.noLeidas).toBe(0)
  })

  it('lista los avisos del usuario, del más reciente al más antiguo, y cuenta los no leídos', async () => {
    await avisar('bodega', 'Primer aviso', 41)
    await avisar('bodega', 'Segundo aviso')
    await avisar('bodega', 'Tercer aviso', 43)

    const lista = await bandeja('bodega')
    expect(lista.noLeidas).toBe(3)
    expect(propias(lista).map((n) => n.titulo)).toEqual(['Tercer aviso', 'Segundo aviso', 'Primer aviso'])
    expect(propias(lista)[0]).toMatchObject({
      titulo: 'Tercer aviso',
      mensaje: 'Detalle de: Tercer aviso',
      entidad: 'ordenes_pedido',
      entidadId: 43,
      leida: false,
      creadaEn: expect.any(String),
    })
    // Un aviso puede no llevar a ningún documento.
    expect(propias(lista)[1]).toMatchObject({ entidad: null, entidadId: null })
  })

  it('cada usuario ve solo sus avisos', async () => {
    await avisar('finanzas', 'Aviso de Finanzas')

    expect(propias(await bandeja('finanzas')).map((n) => n.titulo)).toEqual(['Aviso de Finanzas'])
    expect(propias(await bandeja('bodega')).map((n) => n.titulo)).not.toContain('Aviso de Finanzas')
    // Ni siquiera el Administrador lee los avisos de otros.
    expect(propias(await bandeja('admin'))).toEqual([])
  })

  it('marcar como leída baja el contador y devuelve la campana actualizada', async () => {
    const primero = propias(await bandeja('bodega')).find((n) => n.titulo === 'Primer aviso')
    if (!primero) throw new Error('Falta el primer aviso')

    const respuesta = await post('bodega', `/api/notificaciones/${primero.id}/leer`)
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    const lista = respuesta.json() as Bandeja
    expect(lista.noLeidas).toBe(2)
    expect(propias(lista).find((n) => n.id === primero.id)?.leida).toBe(true)

    // Marcarla otra vez no cambia nada.
    expect(((await post('bodega', `/api/notificaciones/${primero.id}/leer`)).json() as Bandeja).noLeidas).toBe(2)
  })

  it('nadie puede marcar un aviso ajeno: responde 404, como si no existiera', async () => {
    const deBodega = propias(await bandeja('bodega')).find((n) => !n.leida)
    if (!deBodega) throw new Error('Falta un aviso sin leer')

    for (const username of ['finanzas', 'admin']) {
      expect((await post(username, `/api/notificaciones/${deBodega.id}/leer`)).statusCode, username).toBe(404)
    }
    expect((await post('bodega', '/api/notificaciones/999999999/leer')).statusCode).toBe(404)
    expect((await post('bodega', '/api/notificaciones/abc/leer')).statusCode).toBe(404)
    expect((await bandeja('bodega')).noLeidas).toBe(2)
  })

  it('"marcar todas como leídas" solo toca las del usuario', async () => {
    const respuesta = await post('bodega', '/api/notificaciones/leer-todas')
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    const lista = respuesta.json() as Bandeja
    expect(lista.noLeidas).toBe(0)
    expect(propias(lista).every((n) => n.leida)).toBe(true)

    expect((await bandeja('finanzas')).noLeidas).toBe(1)
  })

  it('un usuario con varios roles tiene una sola campana (D20)', async () => {
    await avisar('multirol', 'Aviso para Contabilidad y Finanzas')
    const lista = await bandeja('multirol')
    expect(propias(lista)).toHaveLength(1)
    expect(lista.noLeidas).toBe(1)
  })

  it('la campana muestra como máximo las 50 más recientes, pero cuenta todas las no leídas', async () => {
    for (let i = 1; i <= 55; i += 1) await avisar('vendedor2', `Aviso ${i}`)
    const lista = await bandeja('vendedor2')
    expect(lista.notificaciones).toHaveLength(50)
    expect(lista.notificaciones[0]?.titulo).toBe('Aviso 55')
    expect(lista.noLeidas).toBeGreaterThanOrEqual(55)
  })
})
