import { ErrorApp, noAutenticado } from '../../comun/errores.ts'
import type { Db } from '../../db/conexion.ts'
import { registrarAuditoria } from '../auditoria/auditoria.repository.ts'
import * as repo from './auth.repository.ts'
import { verificarContrasena, verificarSenuelo } from './contrasenas.ts'
import type { UsuarioSesion } from './permisos.ts'
import { type ConfigAuth, firmarAcceso, hashTokenRefresco, nuevoTokenRefresco, verificarAcceso } from './tokens.ts'

export interface ContextoPeticion {
  ip: string | null
  userAgent: string | null
}

/** Resultado de un login o de una renovación: lo que las rutas ponen en las cookies. */
export interface SesionAbierta {
  usuario: UsuarioSesion
  /** JWT de acceso, de corta duración. */
  acceso: string
  /** Refresh token opaco (en la base solo queda su hash). */
  refresco: string
  /** Cuándo termina la sesión, aunque se renueve el acceso. */
  expiraEn: Date
}

export interface SesionActual {
  usuario: UsuarioSesion
  sesionId: number
}

// El mismo mensaje para "no existe", "inactivo" y "contraseña incorrecta": no se revela cuál fue.
const credencialesInvalidas = () => new ErrorApp(401, 'CREDENCIALES_INVALIDAS', 'Usuario o contraseña incorrectos')

const usuarioBloqueado = () =>
  new ErrorApp(
    423,
    'USUARIO_BLOQUEADO',
    'El usuario está bloqueado por demasiados intentos fallidos. Pide a un administrador que lo desbloquee.',
  )

const sesionExpirada = () => new ErrorApp(401, 'SESION_EXPIRADA', 'Tu sesión terminó. Inicia sesión de nuevo.')

export interface DependenciasAuth {
  db: Db
  config: ConfigAuth
  reloj: () => Date
}

export function crearServicioAuth({ db, config, reloj }: DependenciasAuth) {
  async function abrir(
    usuarioId: number,
    sesionId: number,
    refresco: string,
    expiraEn: Date,
    ahora: Date,
  ): Promise<SesionAbierta> {
    const usuario = await repo.cargarUsuarioSesion(db, usuarioId, sesionId, ahora)
    if (!usuario) throw sesionExpirada()
    const acceso = await firmarAcceso(config, { usuarioId, sesionId }, ahora)
    return { usuario, acceso, refresco, expiraEn }
  }

  return {
    /**
     * Inicia sesión. Tras `maxIntentos` contraseñas incorrectas seguidas el usuario queda
     * bloqueado (ni la contraseña correcta lo deja entrar) hasta que un administrador lo desbloquee.
     */
    async login(
      credenciales: { username: string; password: string },
      contexto: ContextoPeticion,
    ): Promise<SesionAbierta> {
      const ahora = reloj()
      const usuario = await repo.buscarUsuarioPorUsername(db, credenciales.username.trim().toLowerCase())

      if (!usuario || !usuario.activo) {
        await verificarSenuelo(credenciales.password)
        throw credencialesInvalidas()
      }
      if (usuario.intentos_fallidos >= config.maxIntentos) throw usuarioBloqueado()

      if (!(await verificarContrasena(usuario.password_hash, credenciales.password))) {
        const intentos = await repo.sumarIntentoFallido(db, usuario.id)
        if (intentos < config.maxIntentos) throw credencialesInvalidas()
        // El incremento es atómico: solo una petición ve exactamente el límite y registra el bloqueo.
        if (intentos === config.maxIntentos) {
          await registrarAuditoria(db, {
            usuarioId: null,
            entidad: 'usuarios',
            entidadId: usuario.id,
            accion: 'BLOQUEAR',
            despues: { motivo: 'INTENTOS_FALLIDOS', intentos },
          })
        }
        throw usuarioBloqueado()
      }

      const refresco = nuevoTokenRefresco()
      const expiraEn = new Date(ahora.getTime() + config.sesionSegundos * 1000)
      const sesionId = await db.transaction().execute(async (trx) => {
        await repo.registrarLoginExitoso(trx, usuario.id, ahora)
        return repo.crearSesion(trx, {
          usuarioId: usuario.id,
          hashRefresco: refresco.hash,
          expiraEn,
          ip: contexto.ip,
          userAgent: contexto.userAgent,
        })
      })
      return abrir(usuario.id, sesionId, refresco.token, expiraEn, ahora)
    },

    /**
     * Entrega un JWT de acceso nuevo y ROTA el refresh token (el anterior deja de servir).
     * La sesión conserva su vencimiento original: no se alarga al renovarla.
     */
    async refrescar(tokenRefresco: string | undefined): Promise<SesionAbierta> {
      if (!tokenRefresco) throw sesionExpirada()
      const ahora = reloj()
      const hashAnterior = hashTokenRefresco(tokenRefresco)

      const sesion = await repo.buscarSesionVigente(db, hashAnterior, ahora)
      if (!sesion) throw sesionExpirada()

      const nuevo = nuevoTokenRefresco()
      if (!(await repo.rotarSesion(db, sesion.id, hashAnterior, nuevo.hash))) throw sesionExpirada()
      return abrir(sesion.usuario_id, sesion.id, nuevo.token, sesion.expira_en, ahora)
    },

    /** Revoca la sesión del refresh token. No falla si ya no existe. */
    async logout(tokenRefresco: string | undefined): Promise<void> {
      if (tokenRefresco) await repo.revocarSesionPorHash(db, hashTokenRefresco(tokenRefresco))
    },

    /**
     * Identifica al usuario de una petición a partir de su JWT de acceso. Los roles y
     * permisos se leen de la base en cada petición: un cambio de roles, una desactivación
     * o un cierre de sesión se aplican al instante, sin esperar a que venza el JWT.
     */
    async autenticar(tokenAcceso: string | undefined): Promise<SesionActual> {
      if (!tokenAcceso) throw noAutenticado()
      const ahora = reloj()
      const datos = await verificarAcceso(config, tokenAcceso, ahora)
      if (!datos) throw noAutenticado()
      const usuario = await repo.cargarUsuarioSesion(db, datos.usuarioId, datos.sesionId, ahora)
      if (!usuario) throw noAutenticado()
      return { usuario, sesionId: datos.sesionId }
    },
  }
}

export type ServicioAuth = ReturnType<typeof crearServicioAuth>
