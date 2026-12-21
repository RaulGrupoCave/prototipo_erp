import { noEncontrado } from '../../comun/errores.ts'
import type { Db } from '../../db/conexion.ts'
import { tienePermiso, type UsuarioSesion } from '../auth/permisos.ts'
import { alcanceDeOrdenes, esEstadoParaBodega } from '../auth/visibilidad.ts'
import { despachoParaOrden } from '../bodega/bodega.service.ts'
import { leerPartes, ultimaRevision } from '../contabilidad/contabilidad.repository.ts'
import { condicionPropuesta, sigueLaPropuesta } from '../contabilidad/pago-propuesto.ts'
import { aLineas } from '../cotizaciones/detalle.ts'
import { resumenParaOrden } from '../finanzas/finanzas.service.ts'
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
 * aprobar una cotización (módulo `cotizaciones`); cada paso del flujo lo hace el módulo de su área.
 */
export function crearServicioOrdenes({ db }: { db: Db }) {
  return {
    /** Con `estado`, solo las órdenes que están en ese paso del flujo (bandeja de cada área). */
    async listar(usuario: UsuarioSesion, estado?: repo.EstadoOrden): Promise<ResumenOrden[]> {
      return (await repo.listarOrdenes(db, alcanceDeOrdenes(usuario), estado)).map(aResumen)
    },

    /**
     * La orden con sus líneas (copia inmutable de la cotización aprobada).
     * Una orden que el usuario no puede ver responde igual que una inexistente: 404.
     */
    async obtener(usuario: UsuarioSesion, id: number) {
      const alcance = alcanceDeOrdenes(usuario)
      const fila = await repo.obtenerOrden(db, alcance, id)
      if (!fila) throw noEncontrado('la orden de pedido')
      const propuesta = condicionPropuesta(fila)
      const registrada = fila.condicion_pago !== null
      const [{ boxes, items }, partes, revision, finanzas, despacho] = await Promise.all([
        repo.leerLineas(db, id),
        leerPartes(db, id),
        ultimaRevision(db, id),
        registrada ? resumenParaOrden(db, id, fila.total_pagar) : null,
        fila.estado === 'OP_DESPACHADA' ? despachoParaOrden(db, id) : null,
      ])

      return {
        ...aResumen(fila),
        cliente: {
          id: fila.cliente_id,
          tipoIdentificacion: fila.cliente_tipo_identificacion,
          identificacion: fila.cliente_identificacion,
          nombre: fila.cliente_nombre,
          contacto: fila.cliente_contacto,
          direccion: fila.cliente_direccion,
          ciudad: fila.cliente_ciudad,
          email: fila.cliente_email,
          telefono: fila.cliente_telefono,
          estado: fila.cliente_estado,
        },
        cotizacion: {
          id: fila.cotizacion_id,
          numero: fila.cotizacion_numero,
          /**
           * Si este usuario puede abrirla. Cuando Contabilidad cambia el vendedor de la orden,
           * la cotización sigue siendo de quien la hizo: el vendedor nuevo ve la orden, no la cotización.
           */
          visible: alcance.todas || fila.cotizacion_vendedor_id === alcance.propiasDe,
        },
        /** Forma de pago que propuso el vendedor en la cotización; la definitiva está en `registro`. */
        pagoPropuesto: propuesta
          ? { formaPago: propuesta.formaPago, creditoMeses: propuesta.creditoMeses, medioPago: propuesta.medioPago }
          : null,
        /**
         * Lo que definió Contabilidad al registrar al cliente (Fase 6): tipo de cliente, bodega
         * y condición de pago. `null` mientras la orden sigue en OP_ENVIADA.
         */
        registro:
          fila.condicion_pago !== null && fila.bodega_id !== null && fila.bodega_codigo !== null && fila.bodega_nombre !== null
            ? {
                tipoCliente: fila.tipo_cliente_nombre,
                bodega: { id: fila.bodega_id, codigo: fila.bodega_codigo, nombre: fila.bodega_nombre },
                condicionPago: fila.condicion_pago,
                /** Solo en un pago POR_PARTES; la suma es el total de la orden. */
                partes: partes.map((parte) => ({ numero: parte.numero_parte, monto: parte.monto })),
                /** ¿Contabilidad aprobó lo que propuso el vendedor? `null` si no había propuesta. */
                pagoSegunVendedor: sigueLaPropuesta(propuesta, fila.condicion_pago),
                registradoPor: revision?.usuario_nombre ?? null,
                registradoEn: revision?.created_at ?? null,
                observacion: revision?.observacion ?? null,
                /** Si Contabilidad cambió el vendedor de la orden, quién era antes. */
                vendedorAnterior: revision?.vendedor_anterior_nombre ?? null,
              }
            : null,
        /**
         * Pagos y despacho (Fase 7): cuánto se ha pagado, cuánto falta y la última decisión de
         * Finanzas sobre el despacho. El saldo es informativo: no bloquea la aprobación (D34).
         * `null` mientras Contabilidad no registra al cliente.
         */
        finanzas,
        /**
         * Despacho (Fase 8): transportista, número de guía, quién la despachó y cuándo.
         * `null` mientras Bodega no despacha la orden.
         */
        despacho,
        /** Lo que ESTE usuario puede hacer con ella; la API lo vuelve a comprobar en cada acción. */
        puedeRegistrarCliente: fila.estado === 'OP_ENVIADA' && tienePermiso(usuario, 'cliente.registrar'),
        /** Abre la pantalla de Finanzas: registrar pagos y aprobar o rechazar el despacho. */
        puedeGestionarPagos: registrada && tienePermiso(usuario, 'pago.registrar', 'despacho.aprobar'),
        /** Abre la orden de empaque de Bodega (despacho aprobado o ya despachada). */
        puedeVerEmpaque: esEstadoParaBodega(fila.estado) && tienePermiso(usuario, 'despacho.registrar'),
        /** Puede registrar el despacho: solo con la aprobación de Finanzas y una sola vez. */
        puedeDespachar: fila.estado === 'OP_DESPACHO_APROBADO' && tienePermiso(usuario, 'despacho.registrar'),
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
