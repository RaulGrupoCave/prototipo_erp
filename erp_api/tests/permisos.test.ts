import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { tienePermiso } from '../src/modules/auth/permisos.ts'
import { alcanceDeOrdenes } from '../src/modules/auth/visibilidad.ts'
import { PERMISOS, USUARIOS } from '../src/seeds/datos.ts'
import {
  type Cookies,
  type Entorno,
  type ErrorApi,
  iniciarSesion,
  pedir,
  prepararApi,
  restablecerUsuarios,
  yo,
} from './ayudas-api.ts'

let entorno: Entorno
const sesiones: Record<string, Cookies> = {}

beforeAll(async () => {
  entorno = await prepararApi()
  await restablecerUsuarios(entorno.db)
  for (const { username } of USUARIOS) sesiones[username] = await iniciarSesion(entorno.app, username)
})
afterAll(async () => {
  await restablecerUsuarios(entorno.db)
  await entorno.cerrar()
})

const cookiesDeUsuario = (username: string): Cookies => {
  const cookies = sesiones[username]
  if (!cookies) throw new Error(`No hay sesión de ${username}`)
  return cookies
}

const TODOS = USUARIOS.map((u) => u.username)

/** Rutas protegidas de la Fase 3 y quién puede entrar (matriz de PLAN §2). */
const RUTAS: { metodo: 'GET'; url: string; permitidos: string[] }[] = [
  { metodo: 'GET', url: '/api/auth/yo', permitidos: TODOS },
  // Gestionar usuarios y sus roles: solo Admin.
  { metodo: 'GET', url: '/api/usuarios', permitidos: ['admin'] },
  { metodo: 'GET', url: '/api/roles', permitidos: ['admin'] },
  // Ver cotizaciones: todos menos Bodega.
  {
    metodo: 'GET',
    url: '/api/cotizaciones',
    permitidos: ['admin', 'vendedor1', 'vendedor2', 'contabilidad', 'finanzas', 'multirol'],
  },
  // Ver órdenes: todos (qué órdenes ve cada uno se prueba en visibilidad.test.ts).
  { metodo: 'GET', url: '/api/ordenes', permitidos: TODOS },
]

describe('Permisos por rol en la API (3.2)', () => {
  for (const ruta of RUTAS) {
    it(`${ruta.metodo} ${ruta.url}: 200 con permiso, 403 sin él`, async () => {
      for (const username of TODOS) {
        const respuesta = await pedir(entorno.app, cookiesDeUsuario(username), ruta.metodo, ruta.url)
        const esperado = ruta.permitidos.includes(username) ? 200 : 403
        expect(respuesta.statusCode, `${username} en ${ruta.url}`).toBe(esperado)
        if (esperado === 403) expect((respuesta.json() as ErrorApi).error.codigo).toBe('SIN_PERMISO')
      }
    })

    it(`${ruta.metodo} ${ruta.url}: 401 sin sesión`, async () => {
      const respuesta = await pedir(entorno.app, null, ruta.metodo, ruta.url)
      expect(respuesta.statusCode).toBe(401)
      expect((respuesta.json() as ErrorApi).error.codigo).toBe('NO_AUTENTICADO')
    })
  }

  it('las rutas que modifican también exigen el permiso, antes de mirar los datos', async () => {
    const intentos = [
      { metodo: 'POST', url: '/api/usuarios' },
      { metodo: 'PUT', url: '/api/usuarios/1' },
      { metodo: 'POST', url: '/api/usuarios/1/desbloquear' },
    ] as const

    for (const { metodo, url } of intentos) {
      expect((await pedir(entorno.app, null, metodo, url, {})).statusCode, `${metodo} ${url} sin sesión`).toBe(401)
      for (const username of TODOS.filter((u) => u !== 'admin')) {
        const respuesta = await pedir(entorno.app, cookiesDeUsuario(username), metodo, url, {})
        expect(respuesta.statusCode, `${username} en ${metodo} ${url}`).toBe(403)
      }
    }
    // Con permiso, la petición sí llega a la validación de datos.
    expect((await pedir(entorno.app, cookiesDeUsuario('admin'), 'POST', '/api/usuarios', {})).statusCode).toBe(400)
  })

  it('una ruta que no existe responde 404 con el formato de error de la API', async () => {
    const respuesta = await pedir(entorno.app, cookiesDeUsuario('admin'), 'GET', '/api/no-existe')
    expect(respuesta.statusCode).toBe(404)
    expect((respuesta.json() as ErrorApi).error.codigo).toBe('NO_ENCONTRADO')
  })
})

describe('Unión de permisos de todos los roles (D20)', () => {
  it('ADMIN tiene todos los permisos', async () => {
    const admin = await yo(entorno.app, cookiesDeUsuario('admin'))
    expect(admin.permisos).toEqual(PERMISOS.map((p) => p.codigo).sort())
  })

  it('el usuario con Contabilidad y Finanzas tiene la unión de ambos, sin repetidos', async () => {
    const contabilidad = await yo(entorno.app, cookiesDeUsuario('contabilidad'))
    const finanzas = await yo(entorno.app, cookiesDeUsuario('finanzas'))
    const multirol = await yo(entorno.app, cookiesDeUsuario('multirol'))

    expect(multirol.roles).toEqual(['CONTABILIDAD', 'FINANZAS'])
    expect(multirol.permisos).toEqual([...new Set([...contabilidad.permisos, ...finanzas.permisos])].sort())
    expect(multirol.permisos).toContain('cliente.registrar') // solo Contabilidad
    expect(multirol.permisos).toContain('despacho.aprobar') // solo Finanzas
    expect(multirol.permisos).not.toContain('usuarios.gestionar')
    // Cada rol por separado no tiene lo del otro.
    expect(contabilidad.permisos).not.toContain('despacho.aprobar')
    expect(finanzas.permisos).not.toContain('cliente.registrar')
  })

  it('tienePermiso acepta cualquiera de los permisos pedidos', () => {
    const vendedor = { permisos: ['orden.ver_propias', 'cotizacion.editar'] as const }
    expect(tienePermiso({ permisos: [...vendedor.permisos] }, 'orden.ver_todas', 'orden.ver_propias')).toBe(true)
    expect(tienePermiso({ permisos: [...vendedor.permisos] }, 'orden.ver_todas', 'orden.ver_despacho')).toBe(false)
    expect(tienePermiso({ permisos: [] }, 'usuarios.gestionar')).toBe(false)
  })
})

describe('Alcance de visibilidad según permisos (3.3)', () => {
  it('Vendedor: solo lo propio', () => {
    expect(alcanceDeOrdenes({ id: 7, permisos: ['orden.ver_propias'] })).toEqual({
      todas: false,
      propiasDe: 7,
      despacho: false,
    })
  })

  it('Contabilidad, Finanzas y Admin: todo', () => {
    expect(alcanceDeOrdenes({ id: 7, permisos: ['orden.ver_todas'] }).todas).toBe(true)
  })

  it('Bodega: solo órdenes por despachar o despachadas', () => {
    expect(alcanceDeOrdenes({ id: 7, permisos: ['orden.ver_despacho'] })).toEqual({
      todas: false,
      propiasDe: null,
      despacho: true,
    })
  })

  it('varios roles: se suma lo que permite cada uno', () => {
    expect(alcanceDeOrdenes({ id: 7, permisos: ['orden.ver_propias', 'orden.ver_despacho'] })).toEqual({
      todas: false,
      propiasDe: 7,
      despacho: true,
    })
  })

  it('sin permisos de consulta no ve nada', () => {
    expect(alcanceDeOrdenes({ id: 7, permisos: ['notificacion.recibir'] })).toEqual({
      todas: false,
      propiasDe: null,
      despacho: false,
    })
  })
})
