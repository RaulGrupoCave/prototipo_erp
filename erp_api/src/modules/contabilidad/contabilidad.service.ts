import { conflicto, datosInvalidos, noEncontrado, sinPermiso } from '../../comun/errores.ts'
import type { Db } from '../../db/conexion.ts'
import { registrarAuditoria } from '../auditoria/auditoria.repository.ts'
import { tienePermiso, type UsuarioSesion } from '../auth/permisos.ts'
import type { ServicioClientes } from '../clientes/clientes.service.ts'
import * as maestros from '../maestros/maestros.repository.ts'
import { aBodega } from '../maestros/maestros.service.ts'
import type { DatosRegistrarCliente } from './contabilidad.esquemas.ts'
import * as repo from './contabilidad.repository.ts'
import { condicionPropuesta, sigueLaPropuesta } from './pago-propuesto.ts'
import { MAX_PARTES, MIN_PARTES, repartirEnPartes, resumenDePartes, validarCondicionDePago } from './partes-pago.ts'

const yaRegistrada = () => conflicto('El cliente de esta orden ya fue registrado por Contabilidad')

/**
 * Contabilidad: registro del cliente de una orden de pedido (Fase 6). Revisa lo que
 * ingresó el vendedor, asigna tipo de cliente, vendedor y bodega, y define la condición
 * de pago. Al guardar, el cliente queda REGISTRADO y la orden pasa a OP_CLIENTE_REGISTRADO.
 */
export function crearServicioContabilidad({ db, clientes }: { db: Db; clientes: ServicioClientes }) {
  return {
    /** Todo lo que necesita la pantalla de registro: la orden, el cliente y las listas para elegir. */
    async obtenerRegistro(usuario: UsuarioSesion, ordenId: number) {
      const fila = await repo.obtenerParaRegistro(db, ordenId)
      if (!fila) throw noEncontrado('la orden de pedido')

      const [tiposCliente, bodegas, vendedores, encargados] = await Promise.all([
        maestros.listarTiposCliente(db),
        maestros.listarBodegas(db),
        maestros.listarUsuariosConRol(db, 'VENDEDOR'),
        maestros.listarUsuariosConRol(db, 'BODEGA'),
      ])
      // El vendedor de la orden siempre se puede conservar, aunque ya no esté en la lista
      // (p. ej. la cotización la hizo un Administrador).
      if (!vendedores.some((vendedor) => vendedor.id === fila.vendedor_id)) {
        vendedores.unshift({ id: fila.vendedor_id, nombre: fila.vendedor_nombre })
      }

      // Precarga: lo que el cliente ya tenía si Contabilidad lo registró antes; si no, la bodega por defecto.
      const bodegaPrecargada =
        bodegas.find((bodega) => bodega.id === fila.cliente_bodega_id) ?? bodegas.find((bodega) => bodega.es_default)
      const tipoPrecargado = tiposCliente.find((tipo) => tipo.id === fila.cliente_tipo_cliente_id)

      return {
        orden: {
          id: fila.id,
          numero: fila.numero,
          estado: fila.estado,
          totalPagar: fila.total_pagar,
          creadaEn: fila.created_at,
        },
        cliente: {
          id: fila.cliente_id,
          tipoIdentificacion: fila.cliente_tipo_identificacion,
          identificacion: fila.cliente_identificacion,
          razonSocial: fila.cliente_razon_social,
          contacto: fila.cliente_contacto,
          direccion: fila.cliente_direccion,
          ciudad: fila.cliente_ciudad,
          email: fila.cliente_email,
          telefono: fila.cliente_telefono,
          /** PRE_REGISTRO si es su primera orden; REGISTRADO si Contabilidad ya lo revisó antes. */
          estado: fila.cliente_estado,
          /** El vendedor cambió algo de lo que respondió el SRI (D8). */
          datosCorregidos: fila.cliente_datos_corregidos,
          /** Lo que respondió el SRI, para comparar; `null` si no se consultó. */
          sri: clientes.datosDelSri(fila.cliente_sri_raw),
        },
        vendedor: { id: fila.vendedor_id, nombre: fila.vendedor_nombre },
        /**
         * Forma de pago que registró el vendedor, ya llevada a condición de pago para que
         * Contabilidad solo la apruebe (o la cambie). `null` si el vendedor no la indicó.
         */
        pagoPropuesto: condicionPropuesta(fila),
        tipoClienteId: tipoPrecargado?.id ?? null,
        bodegaId: bodegaPrecargada?.id ?? null,
        opciones: {
          tiposCliente,
          bodegas: bodegas.map(aBodega),
          vendedores,
          /** Usuarios que pueden quedar a cargo de una bodega nueva. */
          encargados,
        },
        limites: { minPartes: MIN_PARTES, maxPartes: MAX_PARTES },
        /** Lo que ESTE usuario puede hacer; la API lo vuelve a comprobar al guardar. */
        puedeRegistrar: fila.estado === 'OP_ENVIADA' && tienePermiso(usuario, 'orden.condicion_pago'),
        puedeCambiarVendedor: tienePermiso(usuario, 'orden.cambiar_vendedor'),
        puedeAgregarBodega: tienePermiso(usuario, 'maestros.gestionar'),
      }
    },

    /**
     * Vista previa de un pago por partes, SIN guardar nada: cuánto suman los montos
     * escritos, cuánto falta o sobra y cómo quedaría repartido en partes iguales.
     * Los importes siempre salen de aquí; el front no calcula.
     */
    async calcularPartes(ordenId: number, montos: readonly string[]) {
      const fila = await repo.obtenerParaRegistro(db, ordenId)
      if (!fila) throw noEncontrado('la orden de pedido')
      return {
        ...resumenDePartes(fila.total_pagar, montos),
        /** El total repartido en ese mismo número de partes iguales. */
        partesIguales: repartirEnPartes(fila.total_pagar, montos.length),
      }
    },

    /**
     * Registra al cliente de la orden (PLAN 6.2–6.4), todo en una transacción: datos
     * revisados, tipo de cliente, vendedor, bodega y condición de pago; deja al cliente
     * REGISTRADO y la orden en OP_CLIENTE_REGISTRADO, con su revisión contable y auditoría.
     */
    async registrar(usuario: UsuarioSesion, ordenId: number, datos: DatosRegistrarCliente) {
      // La condición de pago es parte obligatoria del registro (D28).
      if (!tienePermiso(usuario, 'orden.condicion_pago')) {
        throw sinPermiso('No tienes permiso para definir la condición de pago de la orden')
      }

      return db.transaction().execute(async (trx) => {
        const orden = await repo.bloquearOrden(trx, ordenId)
        if (!orden) throw noEncontrado('la orden de pedido')
        if (orden.estado !== 'OP_ENVIADA') throw yaRegistrada()

        const cambiaVendedor = datos.vendedorId !== orden.vendedor_id
        if (cambiaVendedor && !tienePermiso(usuario, 'orden.cambiar_vendedor')) {
          throw sinPermiso('No tienes permiso para cambiar el vendedor asignado')
        }

        const campos: Record<string, string> = {}
        if (!(await maestros.existeTipoClienteActivo(trx, datos.tipoClienteId))) {
          campos.tipoClienteId = 'Elige un tipo de cliente de la lista'
        }
        if (!(await maestros.obtenerBodegaActiva(trx, datos.bodegaId))) {
          campos.bodegaId = 'Elige una bodega de la lista'
        }
        if (cambiaVendedor && !(await maestros.esUsuarioActivoConRol(trx, datos.vendedorId, 'VENDEDOR'))) {
          campos.vendedorId = 'Elige un vendedor activo de la lista'
        }
        const condicion = validarCondicionDePago(orden.total_pagar, datos.condicionPago, datos.partes)
        if (!condicion.valida) Object.assign(campos, condicion.campos)
        if (!condicion.valida || Object.keys(campos).length > 0) throw datosInvalidos(campos)

        const propuesta = condicionPropuesta(await repo.leerPagoPropuesto(trx, ordenId))

        await clientes.registrar(
          trx,
          orden.cliente_id,
          datos.cliente,
          { tipo_cliente_id: datos.tipoClienteId, vendedor_id: datos.vendedorId, bodega_id: datos.bodegaId },
          usuario,
        )
        await repo.insertarPartes(trx, ordenId, condicion.partes)
        await repo.marcarClienteRegistrado(trx, ordenId, {
          vendedor_id: datos.vendedorId,
          bodega_id: datos.bodegaId,
          condicion_pago: datos.condicionPago,
        })
        await repo.insertarRevision(trx, {
          orden_id: ordenId,
          usuario_id: usuario.id,
          observacion: datos.observacion,
          vendedor_anterior_id: cambiaVendedor ? orden.vendedor_id : null,
          vendedor_nuevo_id: cambiaVendedor ? datos.vendedorId : null,
        })
        await registrarAuditoria(trx, {
          usuarioId: usuario.id,
          entidad: 'ordenes_pedido',
          entidadId: ordenId,
          accion: 'REGISTRAR_CLIENTE',
          antes: { estado: 'OP_ENVIADA', vendedorId: orden.vendedor_id },
          despues: {
            estado: 'OP_CLIENTE_REGISTRADO',
            clienteId: orden.cliente_id,
            tipoClienteId: datos.tipoClienteId,
            vendedorId: datos.vendedorId,
            bodegaId: datos.bodegaId,
            condicionPago: datos.condicionPago,
            partes: condicion.partes,
            /** ¿Aprobó lo que propuso el vendedor? `null` si no había propuesta. */
            pagoSegunVendedor: sigueLaPropuesta(propuesta, datos.condicionPago),
            observacion: datos.observacion,
          },
        })

        return { id: orden.id, numero: orden.numero, estado: 'OP_CLIENTE_REGISTRADO' as const }
      })
    },
  }
}

export type ServicioContabilidad = ReturnType<typeof crearServicioContabilidad>
