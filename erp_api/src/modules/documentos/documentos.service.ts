import { noEncontrado } from '../../comun/errores.ts'
import type { Db } from '../../db/conexion.ts'
import type { Almacen } from '../archivos/almacen.ts'
import type { UsuarioSesion } from '../auth/permisos.ts'
import { alcanceDeOrdenes } from '../auth/visibilidad.ts'
import { obtenerOrden } from '../ordenes/ordenes.repository.ts'
import * as repo from './documentos.repository.ts'
import { pdfOrdenCliente, pdfOrdenProveedor } from './orden-pdf.ts'
import { type PedidoDeProveedor, pedidosPorProveedor } from './pedidos-proveedor.ts'

const MIME_PDF = 'application/pdf'

/** Los PDF de una orden, ya guardados. */
export interface DocumentosDeOrden {
  orden: repo.DatosOrden
  /** PDF del cliente y del vendedor. */
  archivoPdfId: number
  /** Un PDF por proveedor de la orden (D26). */
  proveedores: { pedido: PedidoDeProveedor; archivoPdfId: number }[]
}

export function crearServicioDocumentos({ db, almacen }: { db: Db; almacen: Almacen }) {
  /**
   * Deja generados y guardados los PDF de la orden: el del cliente / vendedor y uno por
   * proveedor. Lo que ya existe no se vuelve a generar, así que se puede llamar más de
   * una vez. Se usa dentro de la transacción que aprueba la cotización (PLAN 4.12).
   */
  async function generarDeOrden(trx: Db, ordenId: number): Promise<DocumentosDeOrden> {
    const orden = await repo.leerOrden(trx, ordenId)
    if (!orden) throw noEncontrado('la orden de pedido')

    let archivoPdfId = orden.archivoPdfId
    if (archivoPdfId === null) {
      archivoPdfId = await almacen.guardar(trx, {
        nombre: `${orden.numero}.pdf`,
        mime: MIME_PDF,
        contenido: await pdfOrdenCliente(orden),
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
          contenido: await pdfOrdenProveedor(orden, pedido),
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
