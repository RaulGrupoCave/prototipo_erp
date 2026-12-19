import { conflicto, datosInvalidos } from '../../comun/errores.ts'
import type { Db } from '../../db/conexion.ts'
import { registrarAuditoria } from '../auditoria/auditoria.repository.ts'
import type { UsuarioSesion } from '../auth/permisos.ts'
import type { DatosCrearBodega } from './maestros.esquemas.ts'
import * as repo from './maestros.repository.ts'

export function aBodega(fila: repo.FilaBodega) {
  return {
    id: fila.id,
    codigo: fila.codigo,
    nombre: fila.nombre,
    direccion: fila.direccion,
    /** La que se precarga al registrar a un cliente. */
    esDefault: fila.es_default,
    /** Quien recibe el aviso cuando hay una orden por despachar (D13). */
    encargado:
      fila.encargado_usuario_id !== null && fila.encargado_nombre !== null
        ? { id: fila.encargado_usuario_id, nombre: fila.encargado_nombre }
        : null,
  }
}

export type Bodega = ReturnType<typeof aBodega>

/**
 * Maestros que usa Contabilidad al registrar a un cliente. Por ahora solo se pueden
 * AGREGAR bodegas (PLAN 6.2: "se pueden agregar más"); editar o desactivar maestros no
 * está en ninguna fase del plan (pregunta 35 de PLAN §6).
 */
export function crearServicioMaestros({ db }: { db: Db }) {
  return {
    /** Bodega nueva, con su encargado. El código `BOD-NN` lo asigna el sistema. */
    async crearBodega(usuario: UsuarioSesion, datos: DatosCrearBodega): Promise<Bodega> {
      if (!(await repo.esUsuarioActivoConRol(db, datos.encargadoUsuarioId, 'BODEGA'))) {
        throw datosInvalidos({ encargadoUsuarioId: 'Elige un usuario activo con el rol de Bodega' })
      }

      const id = await db.transaction().execute(async (trx) => {
        const codigo = await repo.siguienteCodigoDeBodega(trx)
        if (await repo.existeBodegaConNombre(trx, datos.nombre)) {
          throw conflicto('Ya existe una bodega con ese nombre', { nombre: 'Ya existe una bodega con ese nombre' })
        }
        const creada = await repo.insertarBodega(trx, {
          codigo,
          nombre: datos.nombre,
          direccion: datos.direccion,
          encargado_usuario_id: datos.encargadoUsuarioId,
        })
        await registrarAuditoria(trx, {
          usuarioId: usuario.id,
          entidad: 'bodegas',
          entidadId: creada,
          accion: 'CREAR',
          despues: {
            codigo,
            nombre: datos.nombre,
            direccion: datos.direccion,
            encargadoUsuarioId: datos.encargadoUsuarioId,
          },
        })
        return creada
      })

      const fila = await repo.obtenerBodegaActiva(db, id)
      if (!fila) throw new Error(`No se encontró la bodega recién creada (${id})`)
      return aBodega(fila)
    },
  }
}

export type ServicioMaestros = ReturnType<typeof crearServicioMaestros>
