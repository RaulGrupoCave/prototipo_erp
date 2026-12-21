import { noEncontrado } from '../../comun/errores.ts'
import type { Db } from '../../db/conexion.ts'
import { tienePermiso, type UsuarioSesion } from '../auth/permisos.ts'
import { alcanceDeOrdenes } from '../auth/visibilidad.ts'
import { obtenerOrden } from '../ordenes/ordenes.repository.ts'
import { aEvento, idsMencionados, numerosDeFactura } from './eventos.ts'
import type { FiltrosHistorial } from './historial.esquemas.ts'
import * as repo from './historial.repository.ts'

export const ORDENES_POR_PAGINA = 25

function aResumen(fila: Awaited<ReturnType<typeof repo.buscarOrdenes>>['filas'][number]) {
  return {
    id: fila.id,
    numero: fila.numero,
    estado: fila.estado,
    totalPagar: fila.total_pagar,
    creadaEn: fila.created_at,
    cliente: { id: fila.cliente_id, identificacion: fila.cliente_identificacion, nombre: fila.cliente_nombre },
    vendedor: { id: fila.vendedor_id, nombre: fila.vendedor_nombre },
  }
}

/**
 * Historial de órdenes (Fase 10), para Contabilidad y Finanzas. Solo lee: lo que muestra sale
 * de `erp.auditoria`, que cada módulo escribe en la misma transacción que su cambio.
 */
export function crearServicioHistorial({ db }: { db: Db }) {
  return {
    /** Órdenes que cumplen los filtros, por páginas, con los vendedores que se pueden elegir. */
    async buscar(filtros: FiltrosHistorial) {
      const [{ filas, total }, vendedores] = await Promise.all([
        repo.buscarOrdenes(db, filtros, ORDENES_POR_PAGINA),
        repo.vendedoresConOrdenes(db),
      ])
      return {
        ordenes: filas.map(aResumen),
        total,
        pagina: filtros.pagina,
        paginas: Math.max(1, Math.ceil(total / ORDENES_POR_PAGINA)),
        vendedores,
      }
    },

    /** Línea de tiempo de una orden: de la cotización a la última novedad, en el orden en que ocurrió. */
    async deOrden(usuario: UsuarioSesion, ordenId: number) {
      const orden = await obtenerOrden(db, alcanceDeOrdenes(usuario), ordenId)
      if (!orden) throw noEncontrado('la orden de pedido')

      // Las facturas de proveedor llevan costos acordados: solo para quien puede verlas.
      const verFacturas = tienePermiso(usuario, 'factura_proveedor.ver')
      const filas = (await repo.leerEventos(db, orden)).filter((fila) => verFacturas || fila.entidad !== 'facturas_proveedor')
      const contexto = {
        nombres: await repo.leerNombres(db, ordenId, idsMencionados(filas)),
        verDetalleDePagos: tienePermiso(usuario, 'pago.registrar'),
        facturas: numerosDeFactura(filas),
      }
      return { orden: aResumen(orden), eventos: filas.map((fila) => aEvento(fila, contexto)) }
    },
  }
}

export type ServicioHistorial = ReturnType<typeof crearServicioHistorial>
