import pg from 'pg'
import { conflicto, noEncontrado } from '../../comun/errores.ts'
import type { Db } from '../../db/conexion.ts'
import { registrarAuditoria } from '../auditoria/auditoria.repository.ts'
import { revocarSesionesDeUsuario } from '../auth/auth.repository.ts'
import type { SesionActual } from '../auth/auth.service.ts'
import { hashContrasena } from '../auth/contrasenas.ts'
import type { ConfigAuth } from '../auth/tokens.ts'
import type { DatosCrearUsuario, DatosEditarUsuario } from './usuarios.esquemas.ts'
import * as repo from './usuarios.repository.ts'

const usernameRepetido = () =>
  conflicto('Ya existe un usuario con ese nombre de usuario', { username: 'Ya está en uso' })

const esDuplicado = (error: unknown) => error instanceof pg.DatabaseError && error.code === '23505'

/** Lo que queda en la auditoría de un usuario: nunca la contraseña ni su hash. */
function paraAuditoria(fila: repo.FilaUsuario) {
  return {
    username: fila.username,
    nombre: fila.nombre,
    email: fila.email,
    telefono: fila.telefono,
    activo: fila.activo,
    roles: fila.roles,
  }
}

export function crearServicioUsuarios({ db, config }: { db: Db; config: ConfigAuth }) {
  function aUsuario(fila: repo.FilaUsuario) {
    return {
      id: fila.id,
      username: fila.username,
      nombre: fila.nombre,
      email: fila.email,
      telefono: fila.telefono,
      activo: fila.activo,
      roles: fila.roles,
      /** Bloqueado por intentos fallidos: no puede iniciar sesión hasta que lo desbloqueen. */
      bloqueado: fila.intentos_fallidos >= config.maxIntentos,
      intentosFallidos: fila.intentos_fallidos,
      ultimoLogin: fila.ultimo_login,
      creadoEn: fila.created_at,
    }
  }

  return {
    async listarRoles() {
      return (await repo.listarRoles(db)).map(({ codigo, nombre }) => ({ codigo, nombre }))
    },

    async listar() {
      return (await repo.listarUsuarios(db)).map(aUsuario)
    },

    async obtener(id: number) {
      const fila = await repo.obtenerUsuario(db, id)
      if (!fila) throw noEncontrado('el usuario')
      return aUsuario(fila)
    },

    async crear(datos: DatosCrearUsuario, actor: SesionActual) {
      if (await repo.existeUsername(db, datos.username)) throw usernameRepetido()
      // El hash es lento a propósito: se calcula fuera de la transacción.
      const password_hash = await hashContrasena(datos.password)

      try {
        return await db.transaction().execute(async (trx) => {
          const id = await repo.insertarUsuario(trx, {
            username: datos.username,
            nombre: datos.nombre,
            email: datos.email,
            telefono: datos.telefono,
            password_hash,
          })
          await repo.reemplazarRoles(trx, id, datos.roles)
          const creado = await repo.obtenerUsuario(trx, id)
          if (!creado) throw noEncontrado('el usuario')
          await registrarAuditoria(trx, {
            usuarioId: actor.usuario.id,
            entidad: 'usuarios',
            entidadId: id,
            accion: 'CREAR',
            despues: paraAuditoria(creado),
          })
          return aUsuario(creado)
        })
      } catch (error) {
        // Dos altas simultáneas con el mismo username: gana una, la otra recibe el conflicto.
        if (esDuplicado(error)) throw usernameRepetido()
        throw error
      }
    },

    /**
     * Edita nombre, correo, roles, estado y (opcional) contraseña. Los usuarios no se
     * borran —quedan referenciados por cotizaciones, órdenes y auditoría—: se desactivan.
     */
    async editar(id: number, datos: DatosEditarUsuario, actor: SesionActual) {
      const esElMismo = id === actor.usuario.id
      // Así siempre queda al menos un administrador activo que pueda gestionar usuarios.
      if (esElMismo && !datos.activo) {
        throw conflicto('No puedes desactivar tu propio usuario', { activo: 'No puedes desactivarte' })
      }
      if (esElMismo && !datos.roles.includes('ADMIN')) {
        throw conflicto('No puedes quitarte el rol de Administrador', {
          roles: 'No puedes quitarte el rol de Administrador',
        })
      }
      const password_hash = datos.password === undefined ? undefined : await hashContrasena(datos.password)

      return db.transaction().execute(async (trx) => {
        const antes = await repo.obtenerUsuario(trx, id)
        if (!antes) throw noEncontrado('el usuario')

        await repo.actualizarUsuario(trx, id, {
          nombre: datos.nombre,
          email: datos.email,
          telefono: datos.telefono,
          activo: datos.activo,
          // Una contraseña nueva también levanta el bloqueo por intentos fallidos.
          ...(password_hash === undefined ? {} : { password_hash, intentos_fallidos: 0 }),
        })
        await repo.reemplazarRoles(trx, id, datos.roles)

        // Contraseña nueva o usuario desactivado: sus sesiones abiertas dejan de valer
        // (si el administrador cambia su propia contraseña conserva la sesión actual).
        if (password_hash !== undefined || !datos.activo) {
          await revocarSesionesDeUsuario(trx, id, esElMismo ? actor.sesionId : undefined)
        }

        const despues = await repo.obtenerUsuario(trx, id)
        if (!despues) throw noEncontrado('el usuario')
        await registrarAuditoria(trx, {
          usuarioId: actor.usuario.id,
          entidad: 'usuarios',
          entidadId: id,
          accion: 'EDITAR',
          antes: paraAuditoria(antes),
          despues: { ...paraAuditoria(despues), ...(password_hash === undefined ? {} : { contrasenaCambiada: true }) },
        })
        return aUsuario(despues)
      })
    },

    /** Pone en cero los intentos fallidos para que el usuario pueda volver a iniciar sesión. */
    async desbloquear(id: number, actor: SesionActual) {
      return db.transaction().execute(async (trx) => {
        const antes = await repo.obtenerUsuario(trx, id)
        if (!antes) throw noEncontrado('el usuario')

        if (antes.intentos_fallidos > 0) {
          await repo.actualizarUsuario(trx, id, { intentos_fallidos: 0 })
          await registrarAuditoria(trx, {
            usuarioId: actor.usuario.id,
            entidad: 'usuarios',
            entidadId: id,
            accion: 'DESBLOQUEAR',
            antes: { intentosFallidos: antes.intentos_fallidos },
            despues: { intentosFallidos: 0 },
          })
        }
        return aUsuario({ ...antes, intentos_fallidos: 0 })
      })
    },
  }
}

export type ServicioUsuarios = ReturnType<typeof crearServicioUsuarios>
