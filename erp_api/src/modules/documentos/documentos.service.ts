import { conflicto, noEncontrado } from '../../comun/errores.ts'
import type { Db } from '../../db/conexion.ts'
import type { Almacen } from '../archivos/almacen.ts'
import type { UsuarioSesion } from '../auth/permisos.ts'
import { alcanceDeOrdenes } from '../auth/visibilidad.ts'
import { aCondiciones } from '../cotizaciones/condiciones.ts'
import * as cotizaciones from '../cotizaciones/cotizaciones.repository.ts'
import { obtenerOrden } from '../ordenes/ordenes.repository.ts'
import * as repo from './documentos.repository.ts'
import type { LineaDocumento } from './formato-pdf.ts'
import { type CargadorDeImagenes, conMemoria, descargarImagen } from './imagenes.ts'
import { pdfOrdenCliente, pdfOrdenProveedor } from './orden-pdf.ts'
import { type PedidoDeProveedor, pedidosPorProveedor } from './pedidos-proveedor.ts'
import { pdfProforma } from './proforma-pdf.ts'

const MIME_PDF = 'application/pdf'

/** Los PDF de una orden, ya guardados. */
export interface DocumentosDeOrden {
  orden: repo.DatosOrden
  /** PDF del cliente y del vendedor. */
  archivoPdfId: number
  /** Un PDF por proveedor de la orden (D26). */
  proveedores: { pedido: PedidoDeProveedor; archivoPdfId: number }[]
}

export function crearServicioDocumentos({
  db,
  almacen,
  cargarImagen = conMemoria(descargarImagen),
}: {
  db: Db
  almacen: Almacen
  cargarImagen?: CargadorDeImagenes
}) {
  /** Imágenes por dirección, sin repetir descargas; las que fallan quedan en `null`. */
  async function traerImagenes(urls: readonly (string | null)[]) {
    const distintas = [...new Set(urls.filter((url) => url !== null))]
    return new Map(await Promise.all(distintas.map(async (url) => [url, await cargarImagen(url)] as const)))
  }

  /**
   * Deja generados y guardados los PDF de la orden: el del cliente / vendedor y uno por
   * proveedor. Lo que ya existe no se vuelve a generar, así que se puede llamar más de
   * una vez. Se usa dentro de la transacción que aprueba la cotización (PLAN 4.12).
   */
  async function generarDeOrden(trx: Db, ordenId: number): Promise<DocumentosDeOrden> {
    const orden = await repo.leerOrden(trx, ordenId)
    if (!orden) throw noEncontrado('la orden de pedido')

    const faltaAlguno = orden.archivoPdfId === null || orden.documentosDeProveedor.some((d) => d.archivoPdfId === null)
    const productos = [...orden.items, ...orden.boxes.flatMap((box) => box.items)]
    const imagenes = await traerImagenes(faltaAlguno ? productos.map((producto) => producto.imagenUrl) : [])

    let archivoPdfId = orden.archivoPdfId
    if (archivoPdfId === null) {
      archivoPdfId = await almacen.guardar(trx, {
        nombre: `${orden.numero}.pdf`,
        mime: MIME_PDF,
        contenido: await pdfOrdenCliente(orden, imagenes),
      })
      await repo.asignarPdfDeOrden(trx, ordenId, archivoPdfId)
    }

    const proveedores: DocumentosDeOrden['proveedores'] = []
    for (const pedido of pedidosPorProveedor(orden)) {
      let archivoId = orden.documentosDeProveedor.find((d) => d.proveedorId === pedido.proveedor.id)?.archivoPdfId ?? null
      if (archivoId === null) {
        archivoId = await almacen.guardar(trx, {
          nombre: `${orden.numero}-proveedor-${pedido.proveedor.ruc}.pdf`,
          mime: MIME_PDF,
          contenido: await pdfOrdenProveedor(orden, pedido, imagenes),
        })
        await repo.asignarPdfDeProveedor(trx, ordenId, pedido.proveedor.id, archivoId)
      }
      proveedores.push({ pedido, archivoPdfId: archivoId })
    }

    return { orden, archivoPdfId, proveedores }
  }

  /** Documentos de una orden que el usuario puede ver; si no puede (o no existe), 404. */
  async function documentosVisibles(usuario: UsuarioSesion, ordenId: number): Promise<DocumentosDeOrden> {
    if (!(await obtenerOrden(db, alcanceDeOrdenes(usuario), ordenId))) throw noEncontrado('la orden de pedido')
    // Una orden creada antes de que existieran los PDF los recibe la primera vez que se piden.
    return db.transaction().execute((trx) => generarDeOrden(trx, ordenId))
  }

  async function archivo(id: number) {
    const guardado = await almacen.leer(db, id)
    if (!guardado) throw noEncontrado('el archivo')
    return guardado
  }

  return {
    generarDeOrden,

    /**
     * Descarga las imágenes ANTES de la transacción que aprueba la cotización: así un servidor
     * de imágenes lento no deja bloqueadas otras aprobaciones.
     */
    async precargarImagenes(urls: readonly (string | null)[]): Promise<void> {
      await traerImagenes(urls)
    },

    /**
     * Proforma de una cotización que el usuario puede ver. Se genera cada vez con lo que está
     * guardado: un borrador puede cambiar, así que no se archiva.
     */
    async proforma(usuario: UsuarioSesion, cotizacionId: number) {
      const fila = await cotizaciones.obtenerCotizacion(db, alcanceDeOrdenes(usuario), cotizacionId)
      if (!fila) throw noEncontrado('la cotización')
      if (fila.estado === 'COT_ANULADA') throw conflicto('Una cotización anulada no tiene proforma')
      const { boxes, items } = await cotizaciones.leerLineas(db, cotizacionId)

      const sueltos = items.filter((item) => item.box_id === null)
      const imagenes = await traerImagenes(sueltos.map((item) => item.imagen_url))

      const lineas: LineaDocumento[] = [
        ...sueltos.map((item) => ({
          sku: item.sku,
          nombre: item.nombre,
          detalle: item.descripcion ? [item.descripcion] : [],
          cantidad: item.cantidad,
          precioUnitario: item.precio_unitario,
          importe: item.total_linea ?? '0.00',
          imagen: item.imagen_url ? (imagenes.get(item.imagen_url) ?? null) : null,
        })),
        ...boxes.map((box) => ({
          sku: null,
          nombre: box.nombre,
          detalle: [
            'Cada una lleva:',
            ...items.filter((item) => item.box_id === box.id).map((item) => `${item.cantidad} × ${item.nombre} (${item.sku})`),
          ],
          cantidad: box.cantidad,
          precioUnitario: box.precio_unitario,
          importe: box.total_linea,
          imagen: null,
        })),
      ]

      const contenido = await pdfProforma({
        numero: fila.numero,
        fecha: fila.created_at,
        cliente: {
          nombre: fila.cliente_nombre,
          identificacion: fila.cliente_identificacion,
          contacto: fila.cliente_contacto,
          email: fila.cliente_email,
          telefono: fila.cliente_telefono,
          direccion: fila.cliente_direccion,
          ciudad: fila.cliente_ciudad,
        },
        vendedor: { nombre: fila.vendedor_nombre, email: fila.vendedor_email, telefono: fila.vendedor_telefono },
        condiciones: aCondiciones(fila),
        observacion: fila.observacion,
        descuentoPorcentaje: fila.descuento_porcentaje,
        ivaPorcentaje: fila.iva_porcentaje,
        totales: {
          totalProductos: fila.total_productos,
          descuentoTotal: fila.descuento_total,
          baseImponible: fila.base_imponible,
          ivaTotal: fila.iva_total,
          totalPagar: fila.total_pagar,
        },
        lineas,
      })
      return { nombre: `Proforma-${fila.numero}.pdf`, mime: MIME_PDF, contenido }
    },

    /** PDF de la orden para el cliente y el vendedor (con precios de venta). */
    async pdfDeOrden(usuario: UsuarioSesion, ordenId: number) {
      return archivo((await documentosVisibles(usuario, ordenId)).archivoPdfId)
    },

    /** PDF de un proveedor de la orden (con el costo acordado). La ruta exige el permiso para verlo. */
    async pdfDeProveedor(usuario: UsuarioSesion, ordenId: number, proveedorId: number) {
      const documentos = await documentosVisibles(usuario, ordenId)
      const delProveedor = documentos.proveedores.find((p) => p.pedido.proveedor.id === proveedorId)
      if (!delProveedor) throw noEncontrado('ese proveedor en la orden')
      return archivo(delProveedor.archivoPdfId)
    },
  }
}

export type ServicioDocumentos = ReturnType<typeof crearServicioDocumentos>
