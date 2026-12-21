import { dineroLegible } from '../../comun/dinero.ts'
import { conflicto, ErrorApp, noEncontrado, sinPermiso } from '../../comun/errores.ts'
import type { Db } from '../../db/conexion.ts'
import { registrarAuditoria } from '../auditoria/auditoria.repository.ts'
import { tienePermiso, type UsuarioSesion } from '../auth/permisos.ts'
import { alcanceDeOrdenes } from '../auth/visibilidad.ts'
import type { CatalogoProvider } from '../catalogo/catalogo.provider.ts'
import type { ServicioClientes } from '../clientes/clientes.service.ts'
import type { ServicioCorreo } from '../correo/correo.service.ts'
import type { ServicioDocumentos } from '../documentos/documentos.service.ts'
import * as ordenes from '../ordenes/ordenes.repository.ts'
import { armarCotizacion, costoEsperadoPorProveedor, type CotizacionArmada, mensajeDeFaltantes } from './armado.ts'
import { aCondiciones, columnasDeCondiciones, type Condiciones } from './condiciones.ts'
import type { ContenidoCotizacion, DatosGuardarCotizacion } from './cotizaciones.esquemas.ts'
import * as repo from './cotizaciones.repository.ts'
import { aLineas, aVistaPrevia, type FilaBox, type FilaItem } from './detalle.ts'

function aResumen(fila: repo.FilaCotizacion) {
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

export type ResumenCotizacion = ReturnType<typeof aResumen>

const stockInsuficiente = (armada: CotizacionArmada) =>
  new ErrorApp(409, 'STOCK_INSUFICIENTE', mensajeDeFaltantes(armada.faltantes))

const soloBorrador = (que: string) => conflicto(`Solo se puede ${que} una cotización en borrador`)

const productoParaAuditoria = ({ sku, nombre, cantidad }: { sku: string; nombre: string; cantidad: number }) => ({ sku, nombre, cantidad })

/** Lo que queda en la auditoría de una cotización al crearla o editarla: con esto el historial dice qué cambió. */
const paraAuditoria = (
  numero: string,
  clienteId: number,
  observacion: string | null,
  condiciones: Condiciones,
  armada: CotizacionArmada,
) => ({
  numero,
  estado: 'COT_BORRADOR',
  clienteId,
  descuentoPorcentaje: armada.descuentoPorcentaje,
  totalPagar: armada.totales.totalPagar,
  observacion,
  condiciones,
  productosIndividuales: armada.items.length,
  posiBox: armada.boxes.length,
  productos: armada.items.map(productoParaAuditoria),
  boxes: armada.boxes.map((box) => ({
    nombre: box.nombre,
    cantidad: box.cantidad,
    precioUnitario: box.precioUnitario,
    productos: box.items.map(productoParaAuditoria),
  })),
})

/** Lo mismo, a partir de lo que estaba guardado antes de una edición. */
const guardadaParaAuditoria = (fila: repo.FilaCotizacion, { boxes, items }: { boxes: FilaBox[]; items: FilaItem[] }) => ({
  clienteId: fila.cliente_id,
  descuentoPorcentaje: fila.descuento_porcentaje,
  totalPagar: fila.total_pagar,
  observacion: fila.observacion,
  condiciones: aCondiciones(fila),
  productos: items.filter((item) => item.box_id === null).map(productoParaAuditoria),
  boxes: boxes.map((box) => ({
    nombre: box.nombre,
    cantidad: box.cantidad,
    precioUnitario: box.precio_unitario,
    productos: items.filter((item) => item.box_id === box.id).map(productoParaAuditoria),
  })),
})

interface Dependencias {
  db: Db
  catalogo: CatalogoProvider
  clientes: ServicioClientes
  correo: Pick<ServicioCorreo, 'encolarDeOrden' | 'enviarPendientes' | 'enviarProforma'>
  documentos: Pick<ServicioDocumentos, 'precargarImagenes' | 'proforma'>
}

export function crearServicioCotizaciones({ db, catalogo, clientes, correo, documentos }: Dependencias) {
  /**
   * Quién puede cambiar una cotización: su vendedor, o un Administrador (PLAN §2).
   * Verla no basta: Contabilidad y Finanzas ven todas, pero no las editan.
   */
  const esSuya = (usuario: UsuarioSesion, vendedorId: number) =>
    vendedorId === usuario.id || usuario.roles.includes('ADMIN')

  async function armar(usuario: UsuarioSesion, contenido: ContenidoCotizacion): Promise<CotizacionArmada> {
    return armarCotizacion(catalogo, contenido, {
      ivaPorcentaje: await repo.leerIvaPorcentaje(db),
      puedePonerPrecioDeBox: tienePermiso(usuario, 'cotizacion.precio_box_personalizada'),
    })
  }

  /** Cabecera visible para el usuario que además puede modificarla; si no, 404 o 403. */
  async function cabeceraModificable(usuario: UsuarioSesion, id: number) {
    const fila = await repo.obtenerCotizacion(db, alcanceDeOrdenes(usuario), id)
    if (!fila) throw noEncontrado('la cotización')
    if (!esSuya(usuario, fila.vendedor_id)) throw sinPermiso('Solo el vendedor de la cotización puede modificarla')
    return fila
  }

  async function obtener(usuario: UsuarioSesion, id: number) {
    const fila = await repo.obtenerCotizacion(db, alcanceDeOrdenes(usuario), id)
    if (!fila) throw noEncontrado('la cotización')
    const { boxes, items } = await repo.leerLineas(db, id)
    const enBorrador = fila.estado === 'COT_BORRADOR' && esSuya(usuario, fila.vendedor_id)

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
      observacion: fila.observacion,
      /** Condiciones comerciales de la proforma. La forma de pago es una propuesta: decide Contabilidad. */
      condiciones: aCondiciones(fila),
      aprobadaEn: fila.aprobada_en,
      /** Orden de pedido que generó, si ya fue aprobada. */
      orden: fila.orden_id !== null && fila.orden_numero !== null ? { id: fila.orden_id, numero: fila.orden_numero } : null,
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
      /** Lo que ESTE usuario puede hacer con ella; la API lo vuelve a comprobar en cada acción. */
      puedeEditar: enBorrador && tienePermiso(usuario, 'cotizacion.editar'),
      puedeAprobar: enBorrador && tienePermiso(usuario, 'cotizacion.aprobar'),
      /** Enviar la proforma al cliente: también ya aprobada, pero no anulada. */
      puedeEnviar:
        fila.estado !== 'COT_ANULADA' && esSuya(usuario, fila.vendedor_id) && tienePermiso(usuario, 'cotizacion.editar'),
    }
  }

  return {
    async listar(usuario: UsuarioSesion): Promise<ResumenCotizacion[]> {
      return (await repo.listarCotizaciones(db, alcanceDeOrdenes(usuario))).map(aResumen)
    },

    /** La cotización con sus líneas. Una cotización ajena responde igual que una inexistente: 404. */
    obtener,

    /**
     * Vista previa: importes por línea, totales y stock, SIN guardar nada (PLAN 4.10).
     * Los totales siempre salen de aquí; el front no calcula.
     */
    async calcular(usuario: UsuarioSesion, contenido: ContenidoCotizacion) {
      return aVistaPrevia(await armar(usuario, contenido))
    },

    /** Crea la cotización en borrador, con el usuario de la sesión como vendedor. */
    async crear(usuario: UsuarioSesion, datos: DatosGuardarCotizacion) {
      const armada = await armar(usuario, datos)
      if (armada.faltantes.length > 0) throw stockInsuficiente(armada)

      const id = await db.transaction().execute(async (trx) => {
        const cliente = await clientes.guardarDesdeCotizacion(trx, datos.cliente, usuario)
        const creada = await repo.insertarCotizacion(
          trx,
          {
            cliente_id: cliente.id,
            vendedor_id: usuario.id,
            descuento_porcentaje: armada.descuentoPorcentaje,
            iva_porcentaje: armada.ivaPorcentaje,
            observacion: datos.observacion,
            ...columnasDeCondiciones(datos.condiciones),
          },
          armada.totales,
        )
        await repo.reemplazarLineas(trx, creada.id, armada)
        await registrarAuditoria(trx, {
          usuarioId: usuario.id,
          entidad: 'cotizaciones',
          entidadId: creada.id,
          accion: 'CREAR',
          despues: paraAuditoria(creada.numero, cliente.id, datos.observacion, datos.condiciones, armada),
        })
        return creada.id
      })
      return obtener(usuario, id)
    },

    /**
     * Guarda el borrador completo: productos, Posi Box, cantidades, descuento y datos del
     * cliente (PLAN 4.11). Precios, costos y proveedor se vuelven a tomar del catálogo.
     */
    async editar(usuario: UsuarioSesion, id: number, datos: DatosGuardarCotizacion) {
      const antes = await cabeceraModificable(usuario, id)
      if (antes.estado !== 'COT_BORRADOR') throw soloBorrador('editar')

      const armada = await armar(usuario, datos)
      if (armada.faltantes.length > 0) throw stockInsuficiente(armada)

      await db.transaction().execute(async (trx) => {
        const actual = await repo.bloquearCotizacion(trx, id)
        if (!actual) throw noEncontrado('la cotización')
        if (actual.estado !== 'COT_BORRADOR') throw soloBorrador('editar')
        // Se lee ya bloqueada: es exactamente lo que esta edición reemplaza.
        const previa = await repo.obtenerCotizacion(trx, alcanceDeOrdenes(usuario), id)
        if (!previa) throw noEncontrado('la cotización')
        const lineasPrevias = await repo.leerLineas(trx, id)

        const cliente = await clientes.guardarDesdeCotizacion(trx, datos.cliente, usuario)
        await repo.actualizarCotizacion(
          trx,
          id,
          {
            cliente_id: cliente.id,
            descuento_porcentaje: armada.descuentoPorcentaje,
            iva_porcentaje: armada.ivaPorcentaje,
            observacion: datos.observacion,
            ...columnasDeCondiciones(datos.condiciones),
          },
          armada.totales,
        )
        await repo.reemplazarLineas(trx, id, armada)
        await registrarAuditoria(trx, {
          usuarioId: usuario.id,
          entidad: 'cotizaciones',
          entidadId: id,
          accion: 'EDITAR',
          antes: guardadaParaAuditoria(previa, lineasPrevias),
          despues: paraAuditoria(actual.numero, cliente.id, datos.observacion, datos.condiciones, armada),
        })
      })
      return obtener(usuario, id)
    },

    /**
     * Aprueba la cotización y crea su orden de pedido (PLAN 4.12), todo en una transacción:
     * revalida el stock, vuelve a copiar precios y costos del catálogo, crea la orden con
     * sus líneas (copia inmutable), calcula lo que se espera que facture cada proveedor y
     * guarda el % de descuento en el cliente (D23), genera los PDF y encola los correos
     * para el cliente, el vendedor y cada proveedor.
     *
     * Los correos se envían DESPUÉS, con la orden ya confirmada: si el correo falla, la
     * orden no se revierte; el correo queda en ERROR y se puede reenviar (PLAN 5.2).
     */
    async aprobar(usuario: UsuarioSesion, id: number) {
      const antes = await cabeceraModificable(usuario, id)
      if (antes.estado !== 'COT_BORRADOR') throw soloBorrador('aprobar')

      const guardadas = await repo.leerLineas(db, id)
      if (guardadas.boxes.length === 0 && guardadas.items.length === 0) {
        throw conflicto('La cotización no tiene productos: agrega al menos uno antes de aprobarla')
      }

      // Se arma de nuevo con el catálogo de HOY, a partir de lo guardado.
      const contenido: ContenidoCotizacion = {
        descuentoPorcentaje: antes.descuento_porcentaje,
        items: guardadas.items
          .filter((item) => item.box_id === null)
          .map((item) => ({ productoId: item.producto_id, cantidad: item.cantidad })),
        boxes: guardadas.boxes.map((box) => ({
          posiBoxOrigenId: box.posi_box_origen_id,
          nombre: box.nombre,
          cantidad: box.cantidad,
          // El precio guardado solo cuenta en una Personalizada; el de una Preestablecida sale del catálogo.
          precioUnitario: box.tipo === 'PERSONALIZADA' ? box.precio_unitario : null,
          items: guardadas.items
            .filter((item) => item.box_id === box.id)
            .map((item) => ({ productoId: item.producto_id, cantidad: item.cantidad })),
        })),
      }

      let armada: CotizacionArmada
      try {
        armada = await armarCotizacion(catalogo, contenido, {
          ivaPorcentaje: await repo.leerIvaPorcentaje(db),
          // El precio ya se validó al guardar; aquí no se está escribiendo uno nuevo.
          puedePonerPrecioDeBox: true,
        })
      } catch (error) {
        // Un producto o una Posi Box dejó de estar en el catálogo desde que se guardó.
        if (error instanceof ErrorApp && error.codigo === 'DATOS_INVALIDOS') {
          throw conflicto(`No se puede aprobar: ${error.message}. Edita la cotización y vuelve a intentarlo.`)
        }
        throw error
      }
      if (armada.faltantes.length > 0) throw stockInsuficiente(armada)

      // Si cambió algo que el cliente ve (precios, IVA o una Posi Box), el vendedor debe revisarlo antes.
      const cambioElCatalogo =
        armada.totales.totalPagar !== antes.total_pagar ||
        armada.boxes.some((box, indice) => box.tipo !== guardadas.boxes[indice]?.tipo)
      if (cambioElCatalogo) {
        throw conflicto(
          'Los precios o el contenido del catálogo cambiaron desde que guardaste esta cotización. ' +
            'Ábrela, revisa los valores y guárdala de nuevo antes de aprobarla.',
        )
      }

      // Van en los PDF que se generan dentro de la transacción: se traen antes de abrirla.
      await documentos.precargarImagenes([...armada.items, ...armada.boxes.flatMap((box) => box.items)].map((item) => item.imagenUrl))

      const orden = await db.transaction().execute(async (trx) => {
        const actual = await repo.bloquearCotizacion(trx, id)
        if (!actual) throw noEncontrado('la cotización')
        if (actual.estado !== 'COT_BORRADOR') throw soloBorrador('aprobar')
        // Alguien la guardó mientras se revisaba: lo revisado ya no es lo que hay.
        if (actual.updated_at.getTime() !== antes.updated_at.getTime()) {
          throw conflicto('La cotización cambió mientras se aprobaba. Vuelve a abrirla e inténtalo de nuevo.')
        }

        // Snapshot definitivo: precios, costos y proveedor tal como están hoy en el catálogo.
        await repo.actualizarCotizacion(trx, id, { iva_porcentaje: armada.ivaPorcentaje }, armada.totales)
        await repo.reemplazarLineas(trx, id, armada)
        await repo.marcarAprobada(trx, id)

        const creada = await ordenes.insertarOrdenDesdeCotizacion(trx, id)
        await ordenes.copiarLineas(trx, creada.id, armada)
        await ordenes.insertarDocumentosDeProveedor(trx, creada.id, costoEsperadoPorProveedor(armada))
        await clientes.recordarDescuento(trx, actual.cliente_id, armada.descuentoPorcentaje, usuario)
        // PDF de la orden (cliente / vendedor), un PDF por proveedor y sus correos en cola.
        await correo.encolarDeOrden(trx, creada.id)

        await registrarAuditoria(trx, {
          usuarioId: usuario.id,
          entidad: 'cotizaciones',
          entidadId: id,
          accion: 'APROBAR',
          antes: { estado: 'COT_BORRADOR' },
          despues: { estado: 'COT_APROBADA', ordenId: creada.id, ordenNumero: creada.numero },
        })
        await registrarAuditoria(trx, {
          usuarioId: usuario.id,
          entidad: 'ordenes_pedido',
          entidadId: creada.id,
          accion: 'CREAR',
          despues: {
            numero: creada.numero,
            estado: 'OP_ENVIADA',
            cotizacionId: id,
            cotizacionNumero: actual.numero,
            clienteId: actual.cliente_id,
            vendedorId: actual.vendedor_id,
            totalPagar: armada.totales.totalPagar,
          },
        })
        return creada
      })

      // Primer intento de envío, ya fuera de la transacción. Lo que no salga lo reintenta la cola.
      const correos = await correo.enviarPendientes({ ordenId: orden.id })

      return { cotizacion: await obtener(usuario, id), orden, correos }
    },

    /** Envía la proforma en PDF al correo del cliente (D40). No cambia el estado de la cotización. */
    async enviarPorCorreo(usuario: UsuarioSesion, id: number) {
      const fila = await repo.obtenerCotizacion(db, alcanceDeOrdenes(usuario), id)
      if (!fila) throw noEncontrado('la cotización')
      if (!esSuya(usuario, fila.vendedor_id)) throw sinPermiso('Solo el vendedor de la cotización puede enviarla')

      // Una cotización anulada no tiene proforma: responde 409.
      const adjunto = await documentos.proforma(usuario, id)
      const destinatario = fila.cliente_email
      await correo.enviarProforma(
        destinatario,
        {
          numeroCotizacion: fila.numero,
          clienteNombre: fila.cliente_nombre,
          vendedorNombre: fila.vendedor_nombre,
          vendedorEmail: fila.vendedor_email,
          totalPagar: dineroLegible(fila.total_pagar),
        },
        adjunto,
      )
      await registrarAuditoria(db, {
        usuarioId: usuario.id,
        entidad: 'cotizaciones',
        entidadId: id,
        accion: 'ENVIAR_CORREO',
        despues: { destinatario },
      })
      return { destinatario }
    },

    /** Anula un borrador (PLAN §1.4). No se borra: queda como COT_ANULADA. */
    async anular(usuario: UsuarioSesion, id: number) {
      await cabeceraModificable(usuario, id)

      await db.transaction().execute(async (trx) => {
        const actual = await repo.bloquearCotizacion(trx, id)
        if (!actual) throw noEncontrado('la cotización')
        if (actual.estado !== 'COT_BORRADOR') throw soloBorrador('anular')

        await repo.marcarAnulada(trx, id)
        await registrarAuditoria(trx, {
          usuarioId: usuario.id,
          entidad: 'cotizaciones',
          entidadId: id,
          accion: 'ANULAR',
          antes: { estado: 'COT_BORRADOR' },
          despues: { estado: 'COT_ANULADA' },
        })
      })
      return obtener(usuario, id)
    },
  }
}

export type ServicioCotizaciones = ReturnType<typeof crearServicioCotizaciones>
