import { dineroLegible } from '../../comun/dinero.ts'
import { conflicto, ErrorApp, noEncontrado, sinPermiso } from '../../comun/errores.ts'
import { env } from '../../config/env.ts'
import type { Db } from '../../db/conexion.ts'
import type { Almacen } from '../archivos/almacen.ts'
import { registrarAuditoria } from '../auditoria/auditoria.repository.ts'
import { tienePermiso, type UsuarioSesion } from '../auth/permisos.ts'
import { alcanceDeOrdenes } from '../auth/visibilidad.ts'
import type { ServicioDocumentos } from '../documentos/documentos.service.ts'
import type { ServicioNotificaciones } from '../notificaciones/notificaciones.service.ts'
import { obtenerOrden } from '../ordenes/ordenes.repository.ts'
import * as repo from './correo.repository.ts'
import {
  componerAsunto,
  componerCuerpo,
  PLANTILLA_PROFORMA,
  PLANTILLAS_PROVISIONALES,
  type Plantilla,
  type TipoCorreo,
  type VariablesCorreo,
  type VariablesProforma,
} from './plantillas.ts'
import type { AdjuntoCorreo, MensajeCorreo, TransporteCorreo } from './transporte.ts'

export interface ConfigCorreo {
  /** Remitente de todos los correos del ERP. */
  remitente: string
  /** Intentos automáticos por correo; después queda en ERROR hasta que alguien lo reenvíe. */
  maxIntentos: number
}

export const configCorreoDesdeEnv = (): ConfigCorreo => ({
  remitente: env.CORREO_REMITENTE,
  maxIntentos: env.CORREO_MAX_INTENTOS,
})

/** Correos que se envían a la vez; cada uno ocupa una conexión a la base mientras sale. */
const ENVIOS_SIMULTANEOS = 4

const A_QUIEN: Record<TipoCorreo, string> = {
  ORDEN_CLIENTE: 'el cliente',
  ORDEN_VENDEDOR: 'el vendedor',
  ORDEN_PROVEEDOR: 'el proveedor',
  AVISO_BODEGA: 'el encargado de bodega',
}

/** Motivo del fallo para la bitácora: corto y sin datos de más. */
function motivoDe(error: unknown): string {
  const mensaje = error instanceof Error ? error.message : String(error)
  return mensaje.replace(/\s+/g, ' ').trim().slice(0, 300) || 'Error desconocido'
}

interface Dependencias {
  db: Db
  transporte: TransporteCorreo
  almacen: Almacen
  documentos: ServicioDocumentos
  notificaciones: ServicioNotificaciones
  config?: Partial<ConfigCorreo>
  reloj?: () => Date
}

/**
 * Correos del ERP: una cola en `erp.correos_salientes` (que además es la bitácora de
 * cada orden) y su envío por SMTP con reintentos. Encolar ocurre DENTRO de la
 * transacción de negocio; enviar, siempre fuera: un fallo del correo nunca revierte
 * la orden, queda en ERROR y se puede reenviar (PLAN 5.2).
 */
export function crearServicioCorreo({
  db,
  transporte,
  almacen,
  documentos,
  notificaciones,
  config: ajustes,
  reloj = () => new Date(),
}: Dependencias) {
  const config: ConfigCorreo = { ...configCorreoDesdeEnv(), ...ajustes }

  /** La plantilla guardada en la base; si falta, la provisional del código. */
  const plantillaDe = async (ejecutor: Db, tipo: TipoCorreo): Promise<Plantilla> =>
    (await repo.leerPlantilla(ejecutor, tipo)) ?? PLANTILLAS_PROVISIONALES[tipo]

  async function variablesDe(ejecutor: Db, ordenId: number, proveedorId: number | null) {
    const contexto = await repo.contextoDeOrden(ejecutor, ordenId)
    if (!contexto) throw new Error(`El correo apunta a una orden que no existe (${ordenId})`)
    const proveedorNombre =
      proveedorId === null ? '' : ((await repo.proveedoresDeOrden(ejecutor, ordenId)).get(proveedorId) ?? '')

    const variables: VariablesCorreo = {
      numeroOrden: contexto.numero,
      clienteNombre: contexto.cliente_nombre,
      vendedorNombre: contexto.vendedor_nombre,
      totalPagar: dineroLegible(contexto.total_pagar),
      proveedorNombre,
      bodegaNombre: contexto.bodega_nombre ?? '',
      encargadoNombre: contexto.encargado_nombre ?? '',
    }
    return { variables, contexto }
  }

  /**
   * Genera los PDF de la orden y encola sus correos (PLAN 5.3): uno al cliente y otro al
   * vendedor con el mismo PDF, y uno a CADA proveedor con el suyo (D26). No envía nada.
   * Lo ya encolado no se repite, así que se puede llamar más de una vez.
   */
  async function encolarDeOrden(trx: Db, ordenId: number): Promise<void> {
    const { orden, archivoPdfId, proveedores } = await documentos.generarDeOrden(trx, ordenId)
    const encolados = await repo.listarDeOrden(trx, ordenId)

    const pendientes: Omit<repo.CorreoNuevo, 'asunto' | 'ordenId'>[] = [
      { tipo: 'ORDEN_CLIENTE', proveedorId: null, destinatario: orden.cliente.email, archivoAdjuntoId: archivoPdfId },
      { tipo: 'ORDEN_VENDEDOR', proveedorId: null, destinatario: orden.vendedor.email, archivoAdjuntoId: archivoPdfId },
      ...proveedores.map((documento) => ({
        tipo: 'ORDEN_PROVEEDOR' as const,
        proveedorId: documento.pedido.proveedor.id,
        destinatario: documento.pedido.proveedor.email,
        archivoAdjuntoId: documento.archivoPdfId,
      })),
    ]

    for (const correo of pendientes) {
      if (encolados.some((fila) => fila.tipo === correo.tipo && fila.proveedor_id === correo.proveedorId)) continue
      const { variables } = await variablesDe(trx, ordenId, correo.proveedorId)
      await repo.insertarCorreo(trx, {
        ...correo,
        ordenId,
        asunto: componerAsunto(await plantillaDe(trx, correo.tipo), variables),
      })
    }
  }

  /**
   * Encola el aviso al encargado de la bodega de la orden: Finanzas aprobó el despacho
   * (D13, PLAN 7.4). No lleva adjunto y no envía nada: sale con `enviarPendientes`.
   * Devuelve `false` si la bodega no tiene encargado a quien escribirle.
   */
  async function encolarAvisoBodega(trx: Db, ordenId: number): Promise<boolean> {
    const { variables, contexto } = await variablesDe(trx, ordenId, null)
    if (!contexto.encargado_email) return false
    await repo.insertarCorreo(trx, {
      tipo: 'AVISO_BODEGA',
      ordenId,
      proveedorId: null,
      destinatario: contexto.encargado_email,
      asunto: componerAsunto(await plantillaDe(trx, 'AVISO_BODEGA'), variables),
      archivoAdjuntoId: null,
    })
    return true
  }

  /**
   * Intenta enviar UN correo. Nunca lanza por un fallo de envío: lo deja anotado en la bitácora.
   * `actor` es quien lo reenvía a mano; sin él, es el envío automático de la cola.
   */
  async function enviarUno(id: number, actor?: UsuarioSesion): Promise<'ENVIADO' | 'ERROR' | 'OMITIDO'> {
    return db.transaction().execute(async (trx) => {
      const correo = await repo.tomarParaEnviar(trx, id)
      if (!correo) return 'OMITIDO'

      // Un reenvío a mano siempre se audita; el automático, solo si cambia el estado del
      // correo (los reintentos que vuelven a fallar ya se cuentan en la bitácora).
      const auditar = async (estado: 'ENVIADO' | 'ERROR', motivo: string | null) => {
        if (!actor && correo.estado === estado) return
        await registrarAuditoria(trx, {
          usuarioId: actor?.id ?? null,
          entidad: 'correos_salientes',
          entidadId: id,
          accion: actor ? 'REENVIAR' : 'ENVIAR',
          antes: { estado: correo.estado, intentos: correo.intentos },
          despues: {
            estado,
            intentos: correo.intentos + 1,
            ordenId: correo.orden_id,
            tipo: correo.tipo,
            destinatario: correo.destinatario,
            motivo,
          },
        })
      }

      const { variables, contexto } = await variablesDe(trx, correo.orden_id, correo.proveedor_id)
      try {
        const adjunto = correo.archivo_adjunto_id === null ? undefined : await almacen.leer(trx, correo.archivo_adjunto_id)
        if (correo.archivo_adjunto_id !== null && !adjunto) throw new Error('No se encontró el archivo adjunto')

        const mensaje: MensajeCorreo = {
          remitente: config.remitente,
          destinatario: correo.destinatario,
          asunto: correo.asunto,
          ...componerCuerpo(await plantillaDe(trx, correo.tipo), variables),
          adjuntos: adjunto ? [{ nombre: adjunto.nombre, mime: adjunto.mime, contenido: adjunto.contenido }] : [],
        }
        await transporte.enviar(mensaje)
      } catch (error) {
        const motivo = motivoDe(error)
        await repo.marcarError(trx, id, motivo)
        await auditar('ERROR', motivo)
        // Se agotaron los intentos automáticos: alguien tiene que mirarlo. Se avisa una sola vez.
        if (correo.intentos + 1 === config.maxIntentos) {
          await notificaciones.notificar(trx, {
            usuarioId: contexto.vendedor_id,
            tipo: 'CORREO_NO_ENVIADO',
            titulo: `No se pudo enviar un correo de la orden ${contexto.numero}`,
            mensaje:
              `El correo para ${A_QUIEN[correo.tipo]} (${correo.destinatario}) falló ${config.maxIntentos} ` +
              `${config.maxIntentos === 1 ? 'vez' : 'veces'}: ${motivo}. Abre la orden para reenviarlo.`,
            entidad: 'ordenes_pedido',
            entidadId: correo.orden_id,
          })
        }
        return 'ERROR'
      }

      await repo.marcarEnviado(trx, id, reloj())
      await auditar('ENVIADO', null)
      return 'ENVIADO'
    })
  }

  /**
   * Envía lo que está en cola: lo PENDIENTE y lo que falló y aún tiene intentos automáticos.
   * La llama quien acaba de encolar (con `ordenId`) y, cada cierto tiempo, el reintento
   * automático (`jobs/cola-correos.ts`). No lanza errores.
   */
  async function enviarPendientes(filtro: { ordenId?: number } = {}): Promise<{ enviados: number; conError: number }> {
    const ids = await repo.idsPorEnviar(db, { ...filtro, maxIntentos: config.maxIntentos })
    const resultado = { enviados: 0, conError: 0 }

    const trabajar = async () => {
      for (let id = ids.shift(); id !== undefined; id = ids.shift()) {
        try {
          const estado = await enviarUno(id)
          if (estado === 'ENVIADO') resultado.enviados += 1
          if (estado === 'ERROR') resultado.conError += 1
        } catch (error) {
          // Un problema con un correo (p. ej. la base no responde) no detiene a los demás.
          resultado.conError += 1
          if (env.NODE_ENV !== 'test') console.error(`No se pudo procesar el correo ${id}:`, error)
        }
      }
    }
    await Promise.all(Array.from({ length: ENVIOS_SIMULTANEOS }, trabajar))
    return resultado
  }

  /** Quién puede reenviar: el vendedor de la orden o un Administrador (los mismos que la generan). */
  const puedeReenviar = (usuario: UsuarioSesion, vendedorId: number) =>
    tienePermiso(usuario, 'cotizacion.aprobar') && (vendedorId === usuario.id || usuario.roles.includes('ADMIN'))

  function aCorreo(usuario: UsuarioSesion, fila: repo.FilaCorreo, proveedores: Map<number, string>) {
    // El PDF del proveedor lleva costos: su enlace solo se da a quien puede verlos.
    const adjunto =
      fila.archivo_adjunto_id === null
        ? null
        : fila.proveedor_id === null
          ? `/ordenes/${fila.orden_id}/pdf`
          : tienePermiso(usuario, 'factura_proveedor.ver')
            ? `/ordenes/${fila.orden_id}/proveedores/${fila.proveedor_id}/pdf`
            : null

    return {
      id: fila.id,
      tipo: fila.tipo,
      proveedor:
        fila.proveedor_id === null ? null : { id: fila.proveedor_id, nombre: proveedores.get(fila.proveedor_id) ?? '' },
      destinatario: fila.destinatario,
      asunto: fila.asunto,
      estado: fila.estado,
      intentos: fila.intentos,
      error: fila.error,
      enviadoEn: fila.enviado_en,
      creadoEn: fila.created_at,
      /** Ruta de la API para descargar el PDF adjunto; `null` si este usuario no puede verlo. */
      adjunto,
    }
  }

  /** Bitácora de correos de la orden (PLAN 5.6). La ve quien puede ver la orden. */
  async function listarDeOrden(usuario: UsuarioSesion, ordenId: number) {
    const orden = await obtenerOrden(db, alcanceDeOrdenes(usuario), ordenId)
    if (!orden) throw noEncontrado('la orden de pedido')

    const [filas, proveedores] = await Promise.all([repo.listarDeOrden(db, ordenId), repo.proveedoresDeOrden(db, ordenId)])
    return {
      correos: filas.map((fila) => aCorreo(usuario, fila, proveedores)),
      /** Si ESTE usuario puede reenviar los que no salieron; la API lo vuelve a comprobar. */
      puedeReenviar: puedeReenviar(usuario, orden.vendedor_id),
    }
  }

  return {
    encolarDeOrden,
    encolarAvisoBodega,
    enviarPendientes,
    listarDeOrden,

    /**
     * Envía una proforma en el momento (D40). No pasa por la cola: la cola es de las órdenes, y
     * aquí el vendedor está esperando la respuesta. Si falla, lo sabe y puede volver a intentarlo.
     */
    async enviarProforma(destinatario: string, variables: VariablesProforma, adjunto: AdjuntoCorreo): Promise<void> {
      try {
        await transporte.enviar({
          remitente: config.remitente,
          destinatario,
          asunto: componerAsunto(PLANTILLA_PROFORMA, variables),
          ...componerCuerpo(PLANTILLA_PROFORMA, variables),
          adjuntos: [adjunto],
        })
      } catch (error) {
        if (env.NODE_ENV !== 'test') console.error(`No se pudo enviar la proforma ${variables.numeroCotizacion}:`, motivoDe(error))
        throw new ErrorApp(502, 'CORREO_NO_ENVIADO', `No se pudo enviar el correo a ${destinatario}. Intenta de nuevo en unos minutos.`)
      }
    },

    /** Vuelve a intentar, ahora mismo, un correo que no salió. Uno ya enviado no se repite. */
    async reenviar(usuario: UsuarioSesion, ordenId: number, correoId: number) {
      const orden = await obtenerOrden(db, alcanceDeOrdenes(usuario), ordenId)
      if (!orden) throw noEncontrado('la orden de pedido')
      if (!puedeReenviar(usuario, orden.vendedor_id)) {
        throw sinPermiso('Solo el vendedor de la orden o un administrador pueden reenviar sus correos')
      }

      const correo = (await repo.listarDeOrden(db, ordenId)).find((fila) => fila.id === correoId)
      if (!correo) throw noEncontrado('ese correo en la orden')
      if (correo.estado === 'ENVIADO') throw conflicto('Este correo ya fue enviado')

      const resultado = await enviarUno(correoId, usuario)
      if (resultado === 'OMITIDO') throw conflicto('Este correo se está enviando en este momento. Vuelve a mirar en un instante.')

      return listarDeOrden(usuario, ordenId)
    },
  }
}

export type ServicioCorreo = ReturnType<typeof crearServicioCorreo>
