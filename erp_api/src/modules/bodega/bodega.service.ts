import { conflicto, noEncontrado } from '../../comun/errores.ts'
import type { Db } from '../../db/conexion.ts'
import { registrarAuditoria } from '../auditoria/auditoria.repository.ts'
import { tienePermiso, type UsuarioSesion } from '../auth/permisos.ts'
import { alcanceDeOrdenes, alcanceIncluye, esEstadoParaBodega } from '../auth/visibilidad.ts'
import { leerDecisiones } from '../finanzas/finanzas.repository.ts'
import { leerLineas } from '../ordenes/ordenes.repository.ts'
import type { DatosRegistrarDespacho } from './bodega.esquemas.ts'
import * as repo from './bodega.repository.ts'
import { ordenDeEmpaque } from './empaque.ts'

const orden = 'la orden de pedido'

/** Por qué una orden que todavía no está aprobada no se puede empacar ni despachar. */
const sinAprobacion = (estado: string) =>
  conflicto(
    estado === 'OP_DESPACHO_RECHAZADO'
      ? 'Finanzas rechazó el despacho de esta orden: no se puede despachar'
      : 'Finanzas todavía no aprueba el despacho de esta orden',
  )

const aDespacho = (fila: repo.FilaDespacho) => ({
  id: fila.id,
  transportista: fila.transportista,
  numeroGuia: fila.numero_guia,
  observacion: fila.observacion,
  /** Bodega de la que salió el pedido. */
  bodega: { id: fila.bodega_id, codigo: fila.bodega_codigo, nombre: fila.bodega_nombre },
  por: fila.usuario_nombre,
  en: fila.despachado_en,
})

/**
 * Lo que la orden muestra a cualquiera que pueda verla una vez despachada: transportista,
 * número de guía, quién la despachó y cuándo. `null` mientras Bodega no la despacha.
 */
export async function despachoParaOrden(db: Db, ordenId: number) {
  const fila = await repo.leerDespacho(db, ordenId)
  return fila ? aDespacho(fila) : null
}

/**
 * Bodega (Fase 8): ve las órdenes cuyo despacho aprobó Finanzas, las empaca con la orden
 * de empaque y registra el despacho con transportista y número de guía (D19). Sin la
 * aprobación de Finanzas no se despacha: lo comprueban este servicio y la base (PLAN §1.4).
 */
export function crearServicioBodega({ db }: { db: Db }) {
  /** Orden de empaque de una orden (PLAN 8.2) y, si ya salió, su despacho. */
  async function obtener(usuario: UsuarioSesion, ordenId: number) {
    const fila = await repo.obtenerParaDespacho(db, ordenId)
    // Una orden que este usuario no puede ver responde igual que una inexistente (D21).
    if (!fila || !alcanceIncluye(alcanceDeOrdenes(usuario), { vendedorId: fila.vendedor_id, estado: fila.estado })) {
      throw noEncontrado(orden)
    }
    if (!esEstadoParaBodega(fila.estado)) throw sinAprobacion(fila.estado)

    const [{ boxes, items }, decisiones, despacho] = await Promise.all([
      leerLineas(db, ordenId),
      leerDecisiones(db, ordenId),
      repo.leerDespacho(db, ordenId),
    ])
    const aprobacion = decisiones.find((decision) => decision.decision === 'APROBADO')

    return {
      orden: { id: fila.id, numero: fila.numero, estado: fila.estado, creadaEn: fila.created_at },
      /** A quién va el pedido: lo que se necesita para rotular el paquete y la guía. */
      cliente: {
        id: fila.cliente_id,
        tipoIdentificacion: fila.cliente_tipo_identificacion,
        identificacion: fila.cliente_identificacion,
        nombre: fila.cliente_nombre,
        direccion: fila.cliente_direccion,
        ciudad: fila.cliente_ciudad,
        telefono: fila.cliente_telefono,
      },
      vendedor: { id: fila.vendedor_id, nombre: fila.vendedor_nombre },
      /** Bodega que despacha: la asignó Contabilidad al registrar al cliente. */
      bodega:
        fila.bodega_id !== null && fila.bodega_codigo !== null && fila.bodega_nombre !== null
          ? { id: fila.bodega_id, codigo: fila.bodega_codigo, nombre: fila.bodega_nombre, direccion: fila.bodega_direccion }
          : null,
      /** La aprobación de Finanzas que permite despachar, con su comentario para Bodega. */
      aprobacion: aprobacion ? { por: aprobacion.usuario_nombre, en: aprobacion.created_at, comentario: aprobacion.comentario } : null,
      /** Productos sueltos, cada Posi Box con su contenido y el total por producto. Sin precios. */
      ...ordenDeEmpaque(boxes, items),
      /** `null` mientras no se despacha. */
      despacho: despacho ? aDespacho(despacho) : null,
      /** Lo que ESTE usuario puede hacer; la API lo vuelve a comprobar al despachar. */
      puedeDespachar: fila.estado === 'OP_DESPACHO_APROBADO' && tienePermiso(usuario, 'despacho.registrar'),
    }
  }

  return {
    /** Bandeja de Bodega (PLAN 8.1): órdenes con el despacho aprobado, de la que más lleva esperando a la más reciente. */
    async bandeja() {
      return (await repo.listarPorDespachar(db)).map((fila) => ({
        id: fila.id,
        numero: fila.numero,
        estado: fila.estado,
        creadaEn: fila.created_at,
        cliente: {
          id: fila.cliente_id,
          identificacion: fila.cliente_identificacion,
          nombre: fila.cliente_nombre,
          ciudad: fila.cliente_ciudad,
        },
        vendedor: { id: fila.vendedor_id, nombre: fila.vendedor_nombre },
        bodega:
          fila.bodega_id !== null && fila.bodega_codigo !== null && fila.bodega_nombre !== null
            ? { id: fila.bodega_id, codigo: fila.bodega_codigo, nombre: fila.bodega_nombre }
            : null,
        aprobacion: { por: fila.aprobado_por, en: fila.aprobado_en, comentario: fila.aprobacion_comentario },
        /** Unidades de producto que salen (sueltas + dentro de Posi Box) y cuántas Posi Box hay que armar. */
        unidades: fila.unidades,
        boxes: fila.boxes,
      }))
    },

    obtener,

    /**
     * Registra el despacho (PLAN 8.4, D19): transportista y número de guía. La orden pasa
     * a OP_DESPACHADA y ya no cambia de estado. Solo se despacha una orden con el despacho
     * aprobado por Finanzas, y una sola vez. El ERP no descuenta stock (PLAN §1.7).
     */
    async despachar(usuario: UsuarioSesion, ordenId: number, datos: DatosRegistrarDespacho) {
      await db.transaction().execute(async (trx) => {
        const fila = await repo.bloquearOrden(trx, ordenId)
        if (!fila || !alcanceIncluye(alcanceDeOrdenes(usuario), { vendedorId: fila.vendedor_id, estado: fila.estado })) {
          throw noEncontrado(orden)
        }
        if (fila.estado === 'OP_DESPACHADA') throw conflicto('Esta orden ya fue despachada')
        if (fila.estado !== 'OP_DESPACHO_APROBADO') throw sinAprobacion(fila.estado)
        if (fila.bodega_id === null) throw conflicto('La orden no tiene una bodega asignada')

        // Primero el despacho y después el estado: la base exige ese orden (T7).
        const despachoId = await repo.insertarDespacho(trx, {
          orden_id: ordenId,
          bodega_id: fila.bodega_id,
          usuario_id: usuario.id,
          transportista: datos.transportista,
          numero_guia: datos.numeroGuia,
          observacion: datos.observacion,
        })
        await repo.marcarDespachada(trx, ordenId)

        await registrarAuditoria(trx, {
          usuarioId: usuario.id,
          entidad: 'ordenes_pedido',
          entidadId: ordenId,
          accion: 'DESPACHAR',
          antes: { estado: fila.estado },
          despues: {
            estado: 'OP_DESPACHADA',
            despachoId,
            bodegaId: fila.bodega_id,
            transportista: datos.transportista,
            numeroGuia: datos.numeroGuia,
            observacion: datos.observacion,
          },
        })
      })

      return obtener(usuario, ordenId)
    },
  }
}

export type ServicioBodega = ReturnType<typeof crearServicioBodega>
