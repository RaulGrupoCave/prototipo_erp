import { conflicto, datosInvalidos, noEncontrado } from '../../comun/errores.ts'
import { env } from '../../config/env.ts'
import type { Db } from '../../db/conexion.ts'
import type { Almacen, ArchivoGuardado } from '../archivos/almacen.ts'
import { EXTENSION_DE, type TipoComprobante, tipoDeComprobante } from '../archivos/tipos.ts'
import { registrarAuditoria } from '../auditoria/auditoria.repository.ts'
import { tienePermiso, type UsuarioSesion } from '../auth/permisos.ts'
import { leerPartes } from '../contabilidad/contabilidad.repository.ts'
import type { ServicioCorreo } from '../correo/correo.service.ts'
import * as maestros from '../maestros/maestros.repository.ts'
import type { ServicioNotificaciones } from '../notificaciones/notificaciones.service.ts'
import type { DatosRegistrarPago } from './finanzas.esquemas.ts'
import * as repo from './finanzas.repository.ts'
import { resumenDePagos, validarPago } from './pagos.ts'

const sinRegistrar = () => conflicto('Contabilidad todavía no registra al cliente de esta orden')

type EstadoConPagos = (typeof repo.ESTADOS_CON_PAGOS)[number]
const admitePagos = (estado: string): estado is EstadoConPagos =>
  (repo.ESTADOS_CON_PAGOS as readonly string[]).includes(estado)

/** En qué parte de la bandeja de Finanzas cae una orden. */
function grupoDe(estado: string): 'POR_APROBAR' | 'RECHAZADA' | 'CON_SALDO' {
  if (estado === 'OP_CLIENTE_REGISTRADO') return 'POR_APROBAR'
  return estado === 'OP_DESPACHO_RECHAZADO' ? 'RECHAZADA' : 'CON_SALDO'
}

/** Cuentas de los pagos de una orden, a partir de lo que hay guardado. */
async function resumenDeOrden(ejecutor: Db, ordenId: number, total: string) {
  const [partes, pagos] = await Promise.all([leerPartes(ejecutor, ordenId), repo.leerPagos(ejecutor, ordenId)])
  const resumen = resumenDePagos(
    total,
    partes.map((parte) => ({ id: parte.id, numero: parte.numero_parte, monto: parte.monto })),
    pagos.map((pago) => ({ parteId: pago.parte_pago_id, monto: pago.monto })),
  )
  return { resumen, pagos }
}

const aDecision = (fila: repo.FilaDecision) => ({
  id: fila.id,
  decision: fila.decision,
  comentario: fila.comentario,
  /** Lo que faltaba por cobrar cuando Finanzas decidió. Solo informativo (D34). */
  saldoPendiente: fila.saldo_pendiente_al_aprobar,
  por: fila.usuario_nombre,
  en: fila.created_at,
})

/**
 * Lo que la orden muestra a cualquiera que pueda verla: cuánto se ha pagado, cuánto falta
 * y la última decisión de Finanzas sobre el despacho. El detalle de cada pago y su
 * comprobante solo lo ve Finanzas (pantalla de pagos).
 */
export async function resumenParaOrden(db: Db, ordenId: number, total: string) {
  const [{ resumen }, decisiones] = await Promise.all([resumenDeOrden(db, ordenId, total), repo.leerDecisiones(db, ordenId)])
  const ultima = decisiones[0]
  return {
    totalPagado: resumen.totalPagado,
    saldoPendiente: resumen.saldoPendiente,
    estadoPago: resumen.estado,
    despacho: ultima ? aDecision(ultima) : null,
  }
}

interface Dependencias {
  db: Db
  almacen: Almacen
  correo: Pick<ServicioCorreo, 'encolarAvisoBodega' | 'enviarPendientes'>
  notificaciones: Pick<ServicioNotificaciones, 'notificar'>
}

/**
 * Finanzas (Fase 7): registra los pagos de cada orden con su comprobante y decide cuándo
 * se puede despachar. La aprobación es a su criterio: el saldo se muestra, pero no la
 * bloquea (D34). Al aprobar se avisa al encargado de la bodega (D13).
 */
export function crearServicioFinanzas({ db, almacen, correo, notificaciones }: Dependencias) {
  /** Todo lo que necesita la pantalla de pagos de una orden. */
  async function obtener(usuario: UsuarioSesion, ordenId: number) {
    const fila = await repo.obtenerParaFinanzas(db, ordenId)
    if (!fila) throw noEncontrado('la orden de pedido')
    if (fila.condicion_pago === null || !admitePagos(fila.estado)) throw sinRegistrar()

    const [{ resumen, pagos }, decisiones, formasPago] = await Promise.all([
      resumenDeOrden(db, ordenId, fila.total_pagar),
      repo.leerDecisiones(db, ordenId),
      maestros.listarFormasPago(db),
    ])
    const haySaldo = resumen.saldoPendiente !== '0.00'

    return {
      orden: { id: fila.id, numero: fila.numero, estado: fila.estado, totalPagar: fila.total_pagar, creadaEn: fila.created_at },
      cliente: { id: fila.cliente_id, identificacion: fila.cliente_identificacion, nombre: fila.cliente_nombre },
      vendedor: { id: fila.vendedor_id, nombre: fila.vendedor_nombre },
      /** Bodega que despacha y su encargado: a él se le avisa al aprobar (D13). */
      bodega:
        fila.bodega_id !== null && fila.bodega_codigo !== null && fila.bodega_nombre !== null
          ? {
              id: fila.bodega_id,
              codigo: fila.bodega_codigo,
              nombre: fila.bodega_nombre,
              encargado:
                fila.encargado_id !== null && fila.encargado_nombre !== null
                  ? { id: fila.encargado_id, nombre: fila.encargado_nombre }
                  : null,
            }
          : null,
      /** La definió Contabilidad al registrar al cliente (D28). */
      condicionPago: fila.condicion_pago,
      /** Solo en un pago POR_PARTES: cada parte con lo que ya se le pagó y lo que le falta. */
      partes: resumen.partes,
      pagos: pagos.map((pago, indice) => ({
        id: pago.id,
        /** N.º del pago dentro de la orden: 1, 2, 3… */
        numero: indice + 1,
        parte: pago.parte_pago_id !== null && pago.numero_parte !== null ? { id: pago.parte_pago_id, numero: pago.numero_parte } : null,
        formaPago: { id: pago.forma_pago_id, nombre: pago.forma_pago_nombre },
        referencia: pago.referencia,
        monto: pago.monto,
        comprobante: {
          /** Ruta de la API para descargarlo. */
          ruta: `/ordenes/${fila.id}/pagos/${pago.id}/comprobante`,
          esPdf: pago.comprobante_mime === 'application/pdf',
        },
        registradoPor: pago.registrado_por_nombre,
        registradoEn: pago.registrado_en,
      })),
      totalPagado: resumen.totalPagado,
      saldoPendiente: resumen.saldoPendiente,
      estadoPago: resumen.estado,
      /** Decisiones sobre el despacho, de la más reciente a la más antigua. */
      decisiones: decisiones.map(aDecision),
      formasPago,
      limites: { comprobanteMaxMb: env.ARCHIVO_MAX_MB },
      /** Lo que ESTE usuario puede hacer; la API lo vuelve a comprobar en cada acción. */
      puedeRegistrarPago: haySaldo && tienePermiso(usuario, 'pago.registrar'),
      puedeAprobar:
        (fila.estado === 'OP_CLIENTE_REGISTRADO' || fila.estado === 'OP_DESPACHO_RECHAZADO') && tienePermiso(usuario, 'despacho.aprobar'),
      puedeRechazar: fila.estado === 'OP_CLIENTE_REGISTRADO' && tienePermiso(usuario, 'despacho.aprobar'),
    }
  }

  return {
    /** Bandeja de Finanzas (PLAN 7.1): cada orden con su condición de pago y su saldo. */
    async bandeja() {
      return (await repo.listarBandeja(db)).map((fila) => {
        const resumen = resumenDePagos(fila.total_pagar, [], [{ parteId: null, monto: fila.total_pagado }])
        return {
          id: fila.id,
          numero: fila.numero,
          estado: fila.estado,
          totalPagar: fila.total_pagar,
          creadaEn: fila.created_at,
          cliente: { id: fila.cliente_id, identificacion: fila.cliente_identificacion, nombre: fila.cliente_nombre },
          vendedor: { id: fila.vendedor_id, nombre: fila.vendedor_nombre },
          condicionPago: fila.condicion_pago,
          totalPagado: resumen.totalPagado,
          saldoPendiente: resumen.saldoPendiente,
          estadoPago: resumen.estado,
          /** POR_APROBAR: espera la decisión; RECHAZADA: se puede aprobar luego; CON_SALDO: ya aprobada, falta cobrar. */
          grupo: grupoDe(fila.estado),
        }
      })
    },

    obtener,

    /**
     * Registra un pago recibido (PLAN 7.2): forma de pago, referencia, monto y comprobante
     * adjunto, y la parte que cubre si la orden es por partes. Se puede registrar en
     * cualquier momento desde que Contabilidad registró al cliente, incluso con la orden
     * ya despachada.
     */
    async registrarPago(usuario: UsuarioSesion, ordenId: number, datos: DatosRegistrarPago, comprobante: Buffer | null) {
      if (comprobante === null || comprobante.length === 0) throw datosInvalidos({ comprobante: 'Adjunta el comprobante del pago' })
      const tipo = tipoDeComprobante(comprobante)
      if (tipo === null) throw datosInvalidos({ comprobante: 'El comprobante debe ser un PDF o una imagen (PNG o JPG)' })

      await db.transaction().execute(async (trx) => {
        const orden = await repo.bloquearOrden(trx, ordenId)
        if (!orden) throw noEncontrado('la orden de pedido')
        if (orden.condicion_pago === null || !admitePagos(orden.estado)) throw sinRegistrar()

        const formaPago = await maestros.obtenerFormaPagoActiva(trx, datos.formaPagoId)
        if (!formaPago) throw datosInvalidos({ formaPagoId: 'Elige una forma de pago de la lista' })

        const cuentas = await resumenDeOrden(trx, ordenId, orden.total_pagar)
        const revision = validarPago(cuentas.resumen, orden.condicion_pago, { parteId: datos.partePagoId, monto: datos.monto })
        if (!revision.valido) throw datosInvalidos(revision.campos)

        const parte = cuentas.resumen.partes.find((candidata) => candidata.id === datos.partePagoId) ?? null
        const numeroDePago = cuentas.pagos.length + 1
        const archivoId = await almacen.guardar(trx, {
          nombre: `Comprobante-${orden.numero}-pago-${numeroDePago}.${EXTENSION_DE[tipo]}`,
          mime: tipo,
          contenido: comprobante,
          creadoPor: usuario.id,
        })
        const pagoId = await repo.insertarPago(trx, {
          orden_id: ordenId,
          parte_pago_id: datos.partePagoId,
          forma_pago_id: formaPago.id,
          referencia: datos.referencia,
          comprobante_archivo_id: archivoId,
          monto: datos.monto,
          registrado_por: usuario.id,
        })

        const despues = await resumenDeOrden(trx, ordenId, orden.total_pagar)
        await registrarAuditoria(trx, {
          usuarioId: usuario.id,
          entidad: 'pagos',
          entidadId: pagoId,
          accion: 'REGISTRAR',
          despues: {
            ordenId,
            numeroOrden: orden.numero,
            numeroParte: parte?.numero ?? null,
            formaPago: formaPago.nombre,
            referencia: datos.referencia,
            monto: datos.monto,
            comprobanteArchivoId: archivoId,
            totalPagado: despues.resumen.totalPagado,
            saldoPendiente: despues.resumen.saldoPendiente,
          },
        })
      })

      return obtener(usuario, ordenId)
    },

    /** El comprobante de un pago, para descargarlo. Lleva el nombre que le pone el ERP. */
    async comprobanteDe(ordenId: number, pagoId: number): Promise<ArchivoGuardado> {
      const fila = await repo.obtenerParaFinanzas(db, ordenId)
      if (!fila) throw noEncontrado('la orden de pedido')
      const pagos = await repo.leerPagos(db, ordenId)
      const indice = pagos.findIndex((pago) => pago.id === pagoId)
      const pago = pagos[indice]
      if (!pago) throw noEncontrado('ese pago en la orden')

      const archivo = await almacen.leer(db, pago.comprobante_archivo_id)
      if (!archivo) throw noEncontrado('el comprobante de ese pago')
      // El mismo archivo puede respaldar varios pagos: el nombre sale del pago, no del archivo.
      const extension = EXTENSION_DE[archivo.mime as TipoComprobante] ?? 'pdf'
      return { ...archivo, nombre: `Comprobante-${fila.numero}-pago-${indice + 1}.${extension}` }
    },

    /**
     * Finanzas aprueba el despacho (PLAN 7.3–7.4), a su criterio y sin importar el saldo
     * (D34). La orden pasa a OP_DESPACHO_APROBADO y se avisa al encargado de la bodega con
     * una notificación en la app y un correo (D13). El correo sale después, fuera de la
     * transacción: si falla, la aprobación sigue en pie y el correo se reintenta.
     */
    async aprobarDespacho(usuario: UsuarioSesion, ordenId: number, comentario: string | null) {
      const aviso = await db.transaction().execute(async (trx) => {
        const orden = await repo.bloquearOrden(trx, ordenId)
        if (!orden) throw noEncontrado('la orden de pedido')
        if (orden.estado === 'OP_ENVIADA') throw sinRegistrar()
        if (orden.estado !== 'OP_CLIENTE_REGISTRADO' && orden.estado !== 'OP_DESPACHO_RECHAZADO') {
          throw conflicto('El despacho de esta orden ya fue aprobado')
        }

        const { resumen } = await resumenDeOrden(trx, ordenId, orden.total_pagar)
        await repo.insertarDecision(trx, {
          orden_id: ordenId,
          usuario_id: usuario.id,
          decision: 'APROBADO',
          comentario,
          saldo_pendiente_al_aprobar: resumen.saldoPendiente,
        })
        await repo.cambiarEstado(trx, ordenId, 'OP_DESPACHO_APROBADO')

        // Aviso al encargado de la bodega: campana + correo (D13).
        const encargado = orden.bodega_id === null ? undefined : await repo.encargadoDeBodega(trx, orden.bodega_id)
        if (encargado) {
          await notificaciones.notificar(trx, {
            usuarioId: encargado.id,
            tipo: 'DESPACHO_APROBADO',
            titulo: `Orden ${orden.numero} lista para despachar`,
            mensaje:
              `Finanzas aprobó el despacho de la orden ${orden.numero} desde ${encargado.bodega_nombre}. ` +
              `Ya puedes prepararla y registrar la guía y el transportista.` +
              (comentario ? ` Comentario de Finanzas: ${comentario}` : ''),
            entidad: 'ordenes_pedido',
            entidadId: ordenId,
          })
          await correo.encolarAvisoBodega(trx, ordenId)
        }

        await registrarAuditoria(trx, {
          usuarioId: usuario.id,
          entidad: 'ordenes_pedido',
          entidadId: ordenId,
          accion: 'APROBAR_DESPACHO',
          antes: { estado: orden.estado },
          despues: {
            estado: 'OP_DESPACHO_APROBADO',
            comentario,
            totalPagado: resumen.totalPagado,
            saldoPendiente: resumen.saldoPendiente,
            encargadoAvisadoId: encargado?.id ?? null,
          },
        })
        return { encargado: encargado ? { id: encargado.id, nombre: encargado.nombre } : null }
      })

      // Primer intento de envío, ya con la aprobación guardada. Lo que no salga lo reintenta la cola.
      const correos = await correo.enviarPendientes({ ordenId })
      return {
        finanzas: await obtener(usuario, ordenId),
        /** A quién se avisó (`null` si la bodega no tiene encargado) y si su correo ya salió. */
        aviso: { ...aviso, correoEnviado: aviso.encargado !== null && correos.conError === 0 },
      }
    },

    /** Finanzas rechaza el despacho con un comentario. Más adelante puede aprobarlo (PLAN §1.4). */
    async rechazarDespacho(usuario: UsuarioSesion, ordenId: number, comentario: string) {
      await db.transaction().execute(async (trx) => {
        const orden = await repo.bloquearOrden(trx, ordenId)
        if (!orden) throw noEncontrado('la orden de pedido')
        if (orden.estado === 'OP_ENVIADA') throw sinRegistrar()
        if (orden.estado === 'OP_DESPACHO_RECHAZADO') {
          throw conflicto('El despacho de esta orden ya está rechazado. Cuando corresponda, apruébalo.')
        }
        if (orden.estado !== 'OP_CLIENTE_REGISTRADO') {
          throw conflicto('El despacho de esta orden ya fue aprobado y no se puede rechazar')
        }

        const { resumen } = await resumenDeOrden(trx, ordenId, orden.total_pagar)
        await repo.insertarDecision(trx, {
          orden_id: ordenId,
          usuario_id: usuario.id,
          decision: 'RECHAZADO',
          comentario,
          saldo_pendiente_al_aprobar: resumen.saldoPendiente,
        })
        await repo.cambiarEstado(trx, ordenId, 'OP_DESPACHO_RECHAZADO')
        await registrarAuditoria(trx, {
          usuarioId: usuario.id,
          entidad: 'ordenes_pedido',
          entidadId: ordenId,
          accion: 'RECHAZAR_DESPACHO',
          antes: { estado: orden.estado },
          despues: {
            estado: 'OP_DESPACHO_RECHAZADO',
            comentario,
            totalPagado: resumen.totalPagado,
            saldoPendiente: resumen.saldoPendiente,
          },
        })
      })
      return { finanzas: await obtener(usuario, ordenId) }
    },
  }
}

export type ServicioFinanzas = ReturnType<typeof crearServicioFinanzas>
