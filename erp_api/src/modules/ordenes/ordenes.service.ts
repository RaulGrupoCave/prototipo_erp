import { noEncontrado } from '../../comun/errores.ts'
import type { Db } from '../../db/conexion.ts'
import type { UsuarioSesion } from '../auth/permisos.ts'
import { alcanceDeOrdenes } from '../auth/visibilidad.ts'
import { aLineas } from '../cotizaciones/detalle.ts'
import * as repo from './ordenes.repository.ts'

function aResumen(fila: repo.FilaOrden) {
  return {
    id: fila.id,
    numero: fila.numero,
    estado: fila.estado,
    /** Dinero como texto con 2 decimales (NUMERIC); el front no hace cálculos con él. */
    totalPagar: fila.total_pagar,
    creadaEn: fila.created_at,
    cliente: { id: fila.cliente_id, identificacion: fila.cliente_identificacion, nombre: fila.cliente_nombre },
    vendedor: { id: fila.vendedor_id, nombre: fila.vendedor_nombre },
  }
}

export type ResumenOrden = ReturnType<typeof aResumen>

/**
 * Consulta de órdenes de pedido con el filtro de visibilidad (PLAN §2). La orden nace al
 * aprobar una cotización (módulo `cotizaciones`); el resto del flujo llega en las fases siguientes.
 */
export function crearServicioOrdenes({ db }: { db: Db }) {
  return {
    async listar(usuario: UsuarioSesion): Promise<ResumenOrden[]> {
      return (await repo.listarOrdenes(db, alcanceDeOrdenes(usuario))).map(aResumen)
    },

    /**
     * La orden con sus líneas (copia inmutable de la cotización aprobada).
     * Una orden que el usuario no puede ver responde igual que una inexistente: 404.
     */
    async obtener(usuario: UsuarioSesion, id: number) {
      const fila = await repo.obtenerOrden(db, alcanceDeOrdenes(usuario), id)
      if (!fila) throw noEncontrado('la orden de pedido')
      const { boxes, items } = await repo.leerLineas(db, id)

      return {
        ...aResumen(fila),
        cliente: {
          id: fila.cliente_id,
          tipoIdentificacion: fila.cliente_tipo_identificacion,
          identificacion: fila.cliente_identificacion,
          nombre: fila.cliente_nombre,
          direccion: fila.cliente_direccion,
          ciudad: fila.cliente_ciudad,
          email: fila.cliente_email,
          telefono: fila.cliente_telefono,
          estado: fila.cliente_estado,
        },
        cotizacion: { id: fila.cotizacion_id, numero: fila.cotizacion_numero },
        observacion: fila.observacion,
        descuentoPorcentaje: fila.descuento_porcentaje,
        ivaPorcentaje: fila.iva_porcentaje,
        ...aLineas(boxes, items),
        totales: {
          totalProductos: fila.total_productos,
          descuentoTotal: fila.descuento_total,
          baseImponible: fila.base_imponible,
          ivaTotal: fila.iva_total,
          totalPagar: fila.total_pagar,
        },
      }
    },
  }
}

export type ServicioOrdenes = ReturnType<typeof crearServicioOrdenes>
