import { createHash } from 'node:crypto'
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { COOKIE_ACCESO, COOKIE_REFRESCO } from '../src/modules/auth/autorizacion.ts'
import {
  CLAVE,
  cookiesDe,
  type Cookies,
  type Entorno,
  type ErrorApi,
  iniciarSesion,
  login,
  pedir,
  prepararApi,
  restablecerUsuarios,
} from './ayudas-api.ts'

const MAX_INTENTOS = 3
const ACCESO_SEGUNDOS = 15 * 60
const SESION_SEGUNDOS = 12 * 3600

// Reloj de las pruebas: se adelanta para vencer tokens sin esperar.
let ahora = new Date()
const adelantar = (segundos: number) => {
  ahora = new Date(ahora.getTime() + segundos * 1000)
}

let entorno: Entorno
beforeAll(async () => {
  entorno = await prepararApi({
    auth: { maxIntentos: MAX_INTENTOS, accesoSegundos: ACCESO_SEGUNDOS, sesionSegundos: SESION_SEGUNDOS },
    reloj: () => ahora,
  })
})
beforeEach(async () => {
  ahora = new Date()
  await restablecerUsuarios(entorno.db)
})
afterAll(async () => {
  await restablecerUsuarios(entorno.db)
  await entorno.cerrar()
})

const usuarioEnBase = (username: string) =>
  entorno.db
    .selectFrom('erp.usuarios')
    .select(['id', 'intentos_fallidos', 'ultimo_login'])
    .where('username', '=', username)
    .executeTakeFirstOrThrow()

const refrescar = (cookies: Cookies) =>
  entorno.app.inject({ method: 'POST', url: '/api/auth/refresh', cookies })

describe('Login (3.1)', () => {
  it('con usuario y contraseña correctos abre la sesión y devuelve roles y permisos', async () => {
    const respuesta = await login(entorno.app, 'vendedor1')

    expect(respuesta.statusCode).toBe(200)
    const { usuario } = respuesta.json() as { usuario: Record<string, unknown> }
    expect(usuario).toMatchObject({ username: 'vendedor1', email: 'vendedor1@positronics.test', roles: ['VENDEDOR'] })
    expect(usuario.permisos).toContain('cotizacion.editar')
    expect(usuario.permisos).not.toContain('usuarios.gestionar')
    // Lo que se responde no incluye la contraseña, su hash ni los tokens.
    expect(Object.keys(usuario).sort()).toEqual(['email', 'id', 'nombre', 'permisos', 'roles', 'username'])

    expect((await usuarioEnBase('vendedor1')).ultimo_login).toBeInstanceOf(Date)
  })

  it('los tokens viajan solo en cookies httpOnly y SameSite=Strict', async () => {
    const respuesta = await login(entorno.app, 'vendedor1')
    const porNombre = Object.fromEntries(respuesta.cookies.map((c) => [c.name, c]))

    expect(porNombre[COOKIE_ACCESO]).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/api', maxAge: ACCESO_SEGUNDOS })
    // El refresh token solo se envía a las rutas de sesión.
    expect(porNombre[COOKIE_REFRESCO]).toMatchObject({ httpOnly: true, sameSite: 'Strict', path: '/api/auth' })
    expect(respuesta.body).not.toContain(porNombre[COOKIE_ACCESO]?.value)
    expect(respuesta.body).not.toContain(porNombre[COOKIE_REFRESCO]?.value)
  })

  it('en la base solo queda el hash del refresh token', async () => {
    const cookies = await iniciarSesion(entorno.app, 'vendedor1')
    const token = cookies[COOKIE_REFRESCO] ?? ''
    const sesiones = await entorno.db.selectFrom('erp.sesiones').select(['refresh_token_hash', 'revocada']).execute()

    expect(sesiones).toEqual([{ refresh_token_hash: createHash('sha256').update(token).digest('hex'), revocada: false }])
    expect(token).not.toBe('')
  })

  it('el nombre de usuario no distingue mayúsculas ni espacios alrededor', async () => {
    expect((await login(entorno.app, '  Vendedor1 ')).statusCode).toBe(200)
  })

  it('contraseña incorrecta, usuario inexistente o inactivo responden lo mismo: 401', async () => {
    await entorno.db.updateTable('erp.usuarios').set({ activo: false }).where('username', '=', 'vendedor2').execute()

    const respuestas = [
      await login(entorno.app, 'vendedor1', 'no-es-la-clave'),
      await login(entorno.app, 'no_existe'),
      await login(entorno.app, 'vendedor2'), // contraseña correcta, pero inactivo
    ]
    for (const respuesta of respuestas) {
      expect(respuesta.statusCode).toBe(401)
      expect(respuesta.json()).toEqual({
        error: { codigo: 'CREDENCIALES_INVALIDAS', mensaje: 'Usuario o contraseña incorrectos' },
      })
      expect(respuesta.cookies).toEqual([])
    }
  })

  it('sin usuario o sin contraseña responde 400 e indica el campo', async () => {
    const respuesta = await entorno.app.inject({ method: 'POST', url: '/api/auth/login', payload: { username: '' } })
    expect(respuesta.statusCode).toBe(400)
    const { error } = respuesta.json() as ErrorApi
    expect(error.codigo).toBe('DATOS_INVALIDOS')
    expect(Object.keys(error.campos ?? {}).sort()).toEqual(['password', 'username'])
  })

  it('un cuerpo que no es JSON válido responde 400, no 500', async () => {
    const respuesta = await entorno.app.inject({
      method: 'POST',
      url: '/api/auth/login',
      headers: { 'content-type': 'application/json' },
      payload: '{no es json',
    })
    expect(respuesta.statusCode).toBe(400)
    expect((respuesta.json() as ErrorApi).error.codigo).toBe('PETICION_INVALIDA')
  })
})

describe('Sesión actual', () => {
  it('GET /api/auth/yo exige sesión', async () => {
    const sinSesion = await pedir(entorno.app, null, 'GET', '/api/auth/yo')
    expect(sinSesion.statusCode).toBe(401)
    expect((sinSesion.json() as ErrorApi).error.codigo).toBe('NO_AUTENTICADO')

    const cookies = await iniciarSesion(entorno.app, 'finanzas')
    const conSesion = await pedir(entorno.app, cookies, 'GET', '/api/auth/yo')
    expect(conSesion.statusCode).toBe(200)
    expect(conSesion.json()).toMatchObject({ usuario: { username: 'finanzas', roles: ['FINANZAS'] } })
  })

  it('un JWT alterado o firmado con otro secreto no vale', async () => {
    const cookies = await iniciarSesion(entorno.app, 'finanzas')
    const acceso = cookies[COOKIE_ACCESO] ?? ''

    const [cabecera, cuerpo, firma] = acceso.split('.')
    const otroUsuario = Buffer.from(
      JSON.stringify({ ...JSON.parse(Buffer.from(cuerpo ?? '', 'base64url').toString()), sub: '1' }),
    ).toString('base64url')
    const alterado = await pedir(entorno.app, { [COOKIE_ACCESO]: `${cabecera}.${otroUsuario}.${firma}` }, 'GET', '/api/auth/yo')
    expect(alterado.statusCode).toBe(401)

    // Otra instancia de la API con otro secreto: sus tokens no sirven aquí.
    const otra = await prepararApi({ auth: { secreto: new Uint8Array(48).fill(7) }, reloj: () => ahora })
    try {
      const ajeno = await iniciarSesion(otra.app, 'finanzas')
      expect((await pedir(entorno.app, ajeno, 'GET', '/api/auth/yo')).statusCode).toBe(401)
    } finally {
      await otra.cerrar()
    }
  })
})

describe('Bloqueo tras N intentos fallidos (3.1)', () => {
  it(`al intento fallido N.º ${MAX_INTENTOS} el usuario queda bloqueado, incluso con la contraseña correcta`, async () => {
    const ultimaAuditoria = await entorno.db
      .selectFrom('erp.auditoria')
      .select((eb) => eb.fn.max('id').as('id'))
      .executeTakeFirstOrThrow()

    for (let intento = 1; intento < MAX_INTENTOS; intento++) {
      expect((await login(entorno.app, 'bodega', 'incorrecta')).statusCode).toBe(401)
    }
    const ultimo = await login(entorno.app, 'bodega', 'incorrecta')
    expect(ultimo.statusCode).toBe(423)
    expect((ultimo.json() as ErrorApi).error.codigo).toBe('USUARIO_BLOQUEADO')

    const conClaveCorrecta = await login(entorno.app, 'bodega', CLAVE)
    expect(conClaveCorrecta.statusCode).toBe(423)
    expect(conClaveCorrecta.cookies).toEqual([])

    // Bloqueado no sigue sumando intentos, y el bloqueo queda una sola vez en la auditoría.
    const enBase = await usuarioEnBase('bodega')
    expect(enBase.intentos_fallidos).toBe(MAX_INTENTOS)
    const auditoria = await entorno.db
      .selectFrom('erp.auditoria')
      .select(['usuario_id', 'datos_despues'])
      .where('entidad', '=', 'usuarios')
      .where('entidad_id', '=', enBase.id)
      .where('accion', '=', 'BLOQUEAR')
      .where('id', '>', ultimaAuditoria.id ?? 0)
      .execute()
    expect(auditoria).toEqual([
      { usuario_id: null, datos_despues: { motivo: 'INTENTOS_FALLIDOS', intentos: MAX_INTENTOS } },
    ])
  })

  it('un login correcto pone en cero los intentos fallidos', async () => {
    for (let intento = 1; intento < MAX_INTENTOS; intento++) await login(entorno.app, 'bodega', 'incorrecta')
    expect((await usuarioEnBase('bodega')).intentos_fallidos).toBe(MAX_INTENTOS - 1)

    expect((await login(entorno.app, 'bodega')).statusCode).toBe(200)
    expect((await usuarioEnBase('bodega')).intentos_fallidos).toBe(0)
  })

  it('el bloqueo de un usuario no afecta a los demás', async () => {
    for (let intento = 1; intento <= MAX_INTENTOS; intento++) await login(entorno.app, 'bodega', 'incorrecta')
    expect((await login(entorno.app, 'finanzas')).statusCode).toBe(200)
  })
})

describe('Refresh y logout (3.1)', () => {
  it('el JWT de acceso vence pronto y se renueva con el refresh token', async () => {
    const cookies = await iniciarSesion(entorno.app, 'contabilidad')
    expect((await pedir(entorno.app, cookies, 'GET', '/api/auth/yo')).statusCode).toBe(200)

    adelantar(ACCESO_SEGUNDOS + 1)
    expect((await pedir(entorno.app, cookies, 'GET', '/api/auth/yo')).statusCode).toBe(401)

    const renovacion = await refrescar(cookies)
    expect(renovacion.statusCode).toBe(200)
    expect(renovacion.json()).toMatchObject({ usuario: { username: 'contabilidad' } })
    const nuevas = cookiesDe(renovacion)
    expect((await pedir(entorno.app, nuevas, 'GET', '/api/auth/yo')).statusCode).toBe(200)
  })

  it('el refresh token rota: el anterior deja de servir', async () => {
    const cookies = await iniciarSesion(entorno.app, 'contabilidad')
    const nuevas = cookiesDe(await refrescar(cookies))
    expect(nuevas[COOKIE_REFRESCO]).not.toBe(cookies[COOKIE_REFRESCO])

    const conElAnterior = await refrescar(cookies)
    expect(conElAnterior.statusCode).toBe(401)
    expect((conElAnterior.json() as ErrorApi).error.codigo).toBe('SESION_EXPIRADA')
    expect((await refrescar(nuevas)).statusCode).toBe(200)
  })

  it('dos renovaciones simultáneas con el mismo token: solo pasa una', async () => {
    const cookies = await iniciarSesion(entorno.app, 'contabilidad')
    const estados = (await Promise.all([refrescar(cookies), refrescar(cookies)])).map((r) => r.statusCode)
    expect(estados.sort()).toEqual([200, 401])
  })

  it('la sesión tiene una duración máxima que renovar no alarga', async () => {
    let cookies = await iniciarSesion(entorno.app, 'contabilidad')
    adelantar(SESION_SEGUNDOS - 60)
    cookies = cookiesDe(await refrescar(cookies)) // todavía vigente

    adelantar(61)
    const vencida = await refrescar(cookies)
    expect(vencida.statusCode).toBe(401)
    // El servidor le pide al navegador que borre las cookies.
    expect(vencida.cookies.map((c) => [c.name, c.value]).sort()).toEqual([[COOKIE_ACCESO, ''], [COOKIE_REFRESCO, '']])
  })

  it('sin refresh token no hay renovación', async () => {
    expect((await entorno.app.inject({ method: 'POST', url: '/api/auth/refresh' })).statusCode).toBe(401)
    expect((await refrescar({ [COOKIE_REFRESCO]: 'inventado' })).statusCode).toBe(401)
  })

  it('logout revoca la sesión al instante y borra las cookies', async () => {
    const cookies = await iniciarSesion(entorno.app, 'contabilidad')

    const salida = await entorno.app.inject({ method: 'POST', url: '/api/auth/logout', cookies })
    expect(salida.statusCode).toBe(204)
    expect(salida.cookies.map((c) => c.value)).toEqual(['', ''])

    // Aunque alguien conserve las cookies anteriores, ya no sirven.
    expect((await pedir(entorno.app, cookies, 'GET', '/api/auth/yo')).statusCode).toBe(401)
    expect((await refrescar(cookies)).statusCode).toBe(401)
    // Cerrar sesión dos veces (o sin sesión) no es un error.
    expect((await entorno.app.inject({ method: 'POST', url: '/api/auth/logout' })).statusCode).toBe(204)
  })

  it('cada login es una sesión aparte: cerrar una no cierra la otra', async () => {
    const enLaOficina = await iniciarSesion(entorno.app, 'contabilidad')
    const enCasa = await iniciarSesion(entorno.app, 'contabilidad')

    await entorno.app.inject({ method: 'POST', url: '/api/auth/logout', cookies: enLaOficina })
    expect((await pedir(entorno.app, enLaOficina, 'GET', '/api/auth/yo')).statusCode).toBe(401)
    expect((await pedir(entorno.app, enCasa, 'GET', '/api/auth/yo')).statusCode).toBe(200)
  })
})
