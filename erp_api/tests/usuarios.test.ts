import { randomBytes } from 'node:crypto'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  type Cookies,
  type Entorno,
  type ErrorApi,
  iniciarSesion,
  login,
  pedir,
  prepararApi,
  restablecerUsuarios,
  yo,
} from './ayudas-api.ts'

const MAX_INTENTOS = 3
/** Todos los usuarios que crean estas pruebas empiezan así, para poder borrarlos al final. */
const PREFIJO = 'prueba_'
const claveNueva = () => randomBytes(9).toString('base64url')

interface Usuario {
  id: number
  username: string
  nombre: string
  email: string
  activo: boolean
  bloqueado: boolean
  intentosFallidos: number
  roles: string[]
}

let entorno: Entorno
let admin: Cookies
let idAdmin: number

beforeAll(async () => {
  entorno = await prepararApi({ auth: { maxIntentos: MAX_INTENTOS } })
  await restablecerUsuarios(entorno.db)
  admin = await iniciarSesion(entorno.app, 'admin')
  idAdmin = (await yo(entorno.app, admin)).id
})

afterAll(async () => {
  // La auditoría es de solo inserción y no apunta a estos usuarios con llave foránea.
  await entorno.db.deleteFrom('erp.usuarios').where('username', 'like', `${PREFIJO}%`).execute()
  await restablecerUsuarios(entorno.db)
  await entorno.cerrar()
})

let secuencia = 0
function datosNuevos(cambios: Record<string, unknown> = {}) {
  secuencia += 1
  const username = `${PREFIJO}${secuencia}_${randomBytes(3).toString('hex')}`
  return {
    username,
    nombre: `Usuario de prueba ${secuencia}`,
    email: `${username}@positronics.test`,
    password: claveNueva(),
    roles: ['VENDEDOR'],
    ...cambios,
  }
}

async function crear(cambios: Record<string, unknown> = {}) {
  const datos = datosNuevos(cambios)
  const respuesta = await pedir(entorno.app, admin, 'POST', '/api/usuarios', datos)
  expect(respuesta.statusCode, respuesta.body).toBe(201)
  return { datos, usuario: (respuesta.json() as { usuario: Usuario }).usuario }
}

const editar = (id: number, cuerpo: Record<string, unknown>) => pedir(entorno.app, admin, 'PUT', `/api/usuarios/${id}`, cuerpo)

const auditoriaDe = (id: number) =>
  entorno.db
    .selectFrom('erp.auditoria')
    .select(['usuario_id', 'accion', 'datos_antes', 'datos_despues'])
    .where('entidad', '=', 'usuarios')
    .where('entidad_id', '=', id)
    .orderBy('id')
    .execute()

describe('Admin: alta de usuarios con varios roles (3.5)', () => {
  it('crea un usuario con dos roles; puede iniciar sesión y tiene la unión de permisos', async () => {
    const { datos, usuario } = await crear({ roles: ['VENDEDOR', 'BODEGA'], email: '  Mixto@Positronics.TEST ' })

    expect(usuario).toMatchObject({
      username: datos.username,
      email: 'mixto@positronics.test',
      activo: true,
      bloqueado: false,
      roles: ['VENDEDOR', 'BODEGA'],
    })

    const cookies = await iniciarSesion(entorno.app, datos.username, datos.password)
    const sesion = await yo(entorno.app, cookies)
    expect(sesion.roles).toEqual(['VENDEDOR', 'BODEGA'])
    expect(sesion.permisos).toContain('cotizacion.editar') // de Vendedor
    expect(sesion.permisos).toContain('despacho.registrar') // de Bodega
    expect(sesion.permisos).not.toContain('usuarios.gestionar')
  })

  it('la contraseña se guarda como hash Argon2id y nunca sale por la API ni queda en la auditoría', async () => {
    const { datos, usuario } = await crear()

    const fila = await entorno.db
      .selectFrom('erp.usuarios')
      .select('password_hash')
      .where('id', '=', usuario.id)
      .executeTakeFirstOrThrow()
    expect(fila.password_hash).toMatch(/^\$argon2id\$/)

    const listado = await pedir(entorno.app, admin, 'GET', '/api/usuarios')
    const detalle = await pedir(entorno.app, admin, 'GET', `/api/usuarios/${usuario.id}`)
    for (const texto of [listado.body, detalle.body, JSON.stringify(await auditoriaDe(usuario.id))]) {
      expect(texto).not.toContain(datos.password)
      expect(texto).not.toContain('argon2')
      expect(texto).not.toContain('password')
    }
  })

  it('queda registrado en la auditoría quién lo creó', async () => {
    const { datos, usuario } = await crear({ roles: ['CONTABILIDAD', 'FINANZAS'] })
    expect(await auditoriaDe(usuario.id)).toEqual([
      {
        usuario_id: idAdmin,
        accion: 'CREAR',
        datos_antes: null,
        datos_despues: {
          username: datos.username,
          nombre: datos.nombre,
          email: datos.email,
          telefono: null,
          activo: true,
          roles: ['CONTABILIDAD', 'FINANZAS'],
        },
      },
    ])
  })

  it('valida los datos e indica qué campo falla', async () => {
    const respuesta = await pedir(entorno.app, admin, 'POST', '/api/usuarios', {
      username: 'Con Espacios',
      nombre: '   ',
      email: 'no-es-correo',
      password: 'corta',
      roles: [],
    })
    expect(respuesta.statusCode).toBe(400)
    const { error } = respuesta.json() as ErrorApi
    expect(error.codigo).toBe('DATOS_INVALIDOS')
    expect(Object.keys(error.campos ?? {}).sort()).toEqual(['email', 'nombre', 'password', 'roles', 'username'])

    const rolInventado = await pedir(entorno.app, admin, 'POST', '/api/usuarios', datosNuevos({ roles: ['GERENTE'] }))
    expect(rolInventado.statusCode).toBe(400)
    expect((rolInventado.json() as ErrorApi).error.campos).toHaveProperty('roles')
  })

  it('no permite dos usuarios con el mismo nombre de usuario', async () => {
    const { datos } = await crear()
    const repetido = await pedir(entorno.app, admin, 'POST', '/api/usuarios', datosNuevos({ username: datos.username.toUpperCase() }))
    expect(repetido.statusCode).toBe(409)
    expect((repetido.json() as ErrorApi).error.campos).toHaveProperty('username')
  })

  it('el listado incluye a los usuarios de ejemplo con sus roles', async () => {
    const respuesta = await pedir(entorno.app, admin, 'GET', '/api/usuarios')
    const usuarios = (respuesta.json() as { usuarios: Usuario[] }).usuarios
    expect(usuarios.find((u) => u.username === 'multirol')?.roles).toEqual(['CONTABILIDAD', 'FINANZAS'])
    expect(usuarios.find((u) => u.username === 'admin')?.roles).toEqual(['ADMIN'])

    const roles = (await pedir(entorno.app, admin, 'GET', '/api/roles')).json() as { roles: { codigo: string }[] }
    expect(roles.roles.map((r) => r.codigo)).toEqual(['ADMIN', 'VENDEDOR', 'CONTABILIDAD', 'FINANZAS', 'BODEGA'])
  })
})

describe('Admin: edición de usuarios (3.5)', () => {
  it('cambia nombre, correo y roles, y deja el antes y el después en la auditoría', async () => {
    const { datos, usuario } = await crear({ roles: ['VENDEDOR'] })

    const respuesta = await editar(usuario.id, {
      nombre: 'Nombre corregido',
      email: 'corregido@positronics.test',
      roles: ['FINANZAS', 'CONTABILIDAD'],
      activo: true,
    })
    expect(respuesta.statusCode, respuesta.body).toBe(200)
    expect((respuesta.json() as { usuario: Usuario }).usuario).toMatchObject({
      username: datos.username,
      nombre: 'Nombre corregido',
      email: 'corregido@positronics.test',
      roles: ['CONTABILIDAD', 'FINANZAS'],
    })

    const [, edicion] = await auditoriaDe(usuario.id)
    expect(edicion).toMatchObject({
      usuario_id: idAdmin,
      accion: 'EDITAR',
      datos_antes: { nombre: datos.nombre, roles: ['VENDEDOR'] },
      datos_despues: { nombre: 'Nombre corregido', roles: ['CONTABILIDAD', 'FINANZAS'] },
    })
  })

  it('un cambio de roles se aplica al instante, sin volver a iniciar sesión', async () => {
    const { datos, usuario } = await crear({ roles: ['BODEGA'] })
    const cookies = await iniciarSesion(entorno.app, datos.username, datos.password)
    expect((await pedir(entorno.app, cookies, 'GET', '/api/cotizaciones')).statusCode).toBe(403)

    await editar(usuario.id, { nombre: datos.nombre, email: datos.email, roles: ['BODEGA', 'VENDEDOR'], activo: true })
    expect((await pedir(entorno.app, cookies, 'GET', '/api/cotizaciones')).statusCode).toBe(200)

    await editar(usuario.id, { nombre: datos.nombre, email: datos.email, roles: ['BODEGA'], activo: true })
    expect((await pedir(entorno.app, cookies, 'GET', '/api/cotizaciones')).statusCode).toBe(403)
  })

  it('al cambiar la contraseña la anterior deja de servir y se cierran sus sesiones', async () => {
    const { datos, usuario } = await crear()
    const cookies = await iniciarSesion(entorno.app, datos.username, datos.password)
    const nueva = claveNueva()

    const respuesta = await editar(usuario.id, {
      nombre: datos.nombre,
      email: datos.email,
      roles: datos.roles,
      activo: true,
      password: nueva,
    })
    expect(respuesta.statusCode).toBe(200)

    expect((await pedir(entorno.app, cookies, 'GET', '/api/auth/yo')).statusCode).toBe(401)
    expect((await login(entorno.app, datos.username, datos.password)).statusCode).toBe(401)
    expect((await login(entorno.app, datos.username, nueva)).statusCode).toBe(200)

    const edicion = (await auditoriaDe(usuario.id)).at(-1)
    expect(edicion?.datos_despues).toMatchObject({ contrasenaCambiada: true })
    expect(JSON.stringify(edicion)).not.toContain(nueva)
  })

  it('editar sin enviar contraseña no la cambia', async () => {
    const { datos, usuario } = await crear()
    await editar(usuario.id, { nombre: 'Otro nombre', email: datos.email, roles: datos.roles, activo: true })
    expect((await login(entorno.app, datos.username, datos.password)).statusCode).toBe(200)
  })

  it('desactivar a un usuario corta su sesión al instante y le impide entrar; reactivarlo lo permite', async () => {
    const { datos, usuario } = await crear()
    const cookies = await iniciarSesion(entorno.app, datos.username, datos.password)
    const cuerpo = { nombre: datos.nombre, email: datos.email, roles: datos.roles }

    expect((await editar(usuario.id, { ...cuerpo, activo: false })).statusCode).toBe(200)
    expect((await pedir(entorno.app, cookies, 'GET', '/api/auth/yo')).statusCode).toBe(401)
    expect((await entorno.app.inject({ method: 'POST', url: '/api/auth/refresh', cookies })).statusCode).toBe(401)
    expect((await login(entorno.app, datos.username, datos.password)).statusCode).toBe(401)

    expect((await editar(usuario.id, { ...cuerpo, activo: true })).statusCode).toBe(200)
    expect((await login(entorno.app, datos.username, datos.password)).statusCode).toBe(200)
  })

  it('el administrador no puede desactivarse ni quitarse el rol de Administrador', async () => {
    const yoMismo = await yo(entorno.app, admin)
    const cuerpo = { nombre: yoMismo.nombre, email: yoMismo.email }

    const desactivarse = await editar(idAdmin, { ...cuerpo, roles: ['ADMIN'], activo: false })
    expect(desactivarse.statusCode).toBe(409)

    const quitarseElRol = await editar(idAdmin, { ...cuerpo, roles: ['VENDEDOR'], activo: true })
    expect(quitarseElRol.statusCode).toBe(409)
    expect((quitarseElRol.json() as ErrorApi).error.campos).toHaveProperty('roles')

    // Sí puede sumarse roles y cambiar su contraseña conservando la sesión actual.
    const nueva = claveNueva()
    const permitido = await editar(idAdmin, { ...cuerpo, roles: ['ADMIN', 'VENDEDOR'], activo: true, password: nueva })
    expect(permitido.statusCode).toBe(200)
    expect((await yo(entorno.app, admin)).roles).toEqual(['ADMIN', 'VENDEDOR'])

    expect((await editar(idAdmin, { ...cuerpo, roles: ['ADMIN'], activo: true })).statusCode).toBe(200)
  })

  it('un usuario que no existe responde 404', async () => {
    const cuerpo = { nombre: 'Nadie', email: 'nadie@positronics.test', roles: ['VENDEDOR'], activo: true }
    expect((await editar(999_999_999, cuerpo)).statusCode).toBe(404)
    expect((await pedir(entorno.app, admin, 'GET', '/api/usuarios/999999999')).statusCode).toBe(404)
    expect((await pedir(entorno.app, admin, 'GET', '/api/usuarios/abc')).statusCode).toBe(404)
    expect((await pedir(entorno.app, admin, 'POST', '/api/usuarios/999999999/desbloquear')).statusCode).toBe(404)
  })
})

describe('Admin: desbloqueo de usuarios (3.1 + 3.5)', () => {
  async function bloquear(username: string) {
    for (let intento = 1; intento <= MAX_INTENTOS; intento++) await login(entorno.app, username, 'incorrecta')
  }

  it('el listado muestra al usuario bloqueado y "Desbloquear" le devuelve el acceso', async () => {
    const { datos, usuario } = await crear()
    await bloquear(datos.username)
    expect((await login(entorno.app, datos.username, datos.password)).statusCode).toBe(423)

    const detalle = await pedir(entorno.app, admin, 'GET', `/api/usuarios/${usuario.id}`)
    expect((detalle.json() as { usuario: Usuario }).usuario).toMatchObject({
      bloqueado: true,
      intentosFallidos: MAX_INTENTOS,
    })

    const respuesta = await pedir(entorno.app, admin, 'POST', `/api/usuarios/${usuario.id}/desbloquear`)
    expect(respuesta.statusCode).toBe(200)
    expect((respuesta.json() as { usuario: Usuario }).usuario).toMatchObject({ bloqueado: false, intentosFallidos: 0 })
    expect((await login(entorno.app, datos.username, datos.password)).statusCode).toBe(200)

    expect((await auditoriaDe(usuario.id)).map((a) => a.accion)).toEqual(['CREAR', 'BLOQUEAR', 'DESBLOQUEAR'])
  })

  it('asignar una contraseña nueva también levanta el bloqueo', async () => {
    const { datos, usuario } = await crear()
    await bloquear(datos.username)
    const nueva = claveNueva()

    await editar(usuario.id, { nombre: datos.nombre, email: datos.email, roles: datos.roles, activo: true, password: nueva })
    expect((await login(entorno.app, datos.username, nueva)).statusCode).toBe(200)
  })
})
