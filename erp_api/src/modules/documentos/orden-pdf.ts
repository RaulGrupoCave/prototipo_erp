import { dineroLegible as dinero, porcentajeLegible as porcentaje } from '../../comun/dinero.ts'
import type { DatosOrden } from './documentos.repository.ts'
import { crearHoja, desgloseDeVenta, formatoFecha, type LineaDocumento, POR_CONFIRMAR, renglonesDeCondiciones } from './formato-pdf.ts'
import type { PedidoDeProveedor } from './pedidos-proveedor.ts'

/**
 * PDF de la orden de pedido que se envían por correo (D12), con el mismo formato que la
 * proforma (`formato-pdf.ts`). Son dos documentos distintos:
 *
 * - `pdfOrdenCliente`: para el cliente y el vendedor, con precios de venta, descuento e IVA.
 * - `pdfOrdenProveedor`: uno por proveedor, solo con sus productos y el precio acordado
 *   (D26, D27). No recibe los precios de venta, así que no puede mostrarlos.
 *
 * Aquí no se calcula nada: todos los importes llegan ya calculados.
 */

/** Imágenes ya descargadas, por su dirección. */
export type Imagenes = ReadonlyMap<string, Buffer | null>
const SIN_IMAGENES: Imagenes = new Map()

const imagenDe = (imagenes: Imagenes, url: string | null) => (url === null ? null : (imagenes.get(url) ?? null))

/** PDF para el cliente y el vendedor: lo mismo que la proforma, ya como orden de pedido (PLAN 5.1). */
export async function pdfOrdenCliente(orden: DatosOrden, imagenes: Imagenes = SIN_IMAGENES): Promise<Buffer> {
  const { cliente, vendedor, totales } = orden

  const hoja = crearHoja({ titulo: 'ORDEN DE PEDIDO', nombre: `Orden de pedido ${orden.numero}`, fecha: orden.fecha })
  hoja.datos([
    { izquierda: ['Cliente / Empresa', cliente.nombre], derecha: ['Referencia', orden.numero] },
    { izquierda: ['RUC / Cédula', cliente.identificacion], derecha: ['Fecha de emisión', formatoFecha(orden.fecha)] },
    { izquierda: ['Contacto', cliente.contacto ?? '—'], derecha: ['Cotización', orden.cotizacionNumero] },
    { izquierda: ['Correo electrónico', cliente.email], derecha: ['Nombre del vendedor', vendedor.nombre] },
    { izquierda: ['Teléfono', cliente.telefono ?? '—'], derecha: ['Correo del vendedor', vendedor.email] },
    { izquierda: ['Dirección', cliente.direccion ?? '—'], derecha: ['Teléfono del vendedor', vendedor.telefono ?? POR_CONFIRMAR] },
    { izquierda: ['Ciudad', cliente.ciudad ?? '—'], derecha: null },
  ])
  hoja.productos([
    ...orden.items.map(
      (item): LineaDocumento => ({
        sku: item.sku,
        nombre: item.nombre,
        detalle: item.descripcion ? [item.descripcion] : [],
        cantidad: item.cantidad,
        precioUnitario: item.precioUnitario,
        importe: item.totalLinea,
        imagen: imagenDe(imagenes, item.imagenUrl),
      }),
    ),
    ...orden.boxes.map(
      (box): LineaDocumento => ({
        sku: null,
        nombre: box.nombre,
        detalle: ['Cada una lleva:', ...box.items.map((item) => `${item.cantidad} × ${item.nombre} (${item.sku})`)],
        cantidad: box.cantidad,
        precioUnitario: box.precioUnitario,
        importe: box.totalLinea,
        imagen: null,
      }),
    ),
  ])
  hoja.cierre({
    desglose: desgloseDeVenta(totales, orden.descuentoPorcentaje, orden.ivaPorcentaje),
    titulo: 'Condiciones comerciales',
    total: ['TOTAL CON IVA', dinero(totales.totalPagar)],
    renglones: renglonesDeCondiciones(orden.condiciones, orden.observacion, orden.ivaPorcentaje),
    nota: 'Valores en USD con IVA incluido. Imágenes de referencia. Orden de pedido, no válida como factura.',
  })
  return hoja.terminar()
}

/**
 * PDF para UN proveedor: solo sus productos (los sueltos y los que van dentro de Posi Box,
 * con la cantidad total) y el precio acordado. Sin precios de venta, sin descuento y sin
 * datos del cliente (D26, D27).
 */
export async function pdfOrdenProveedor(
  orden: Pick<DatosOrden, 'numero' | 'fecha' | 'ivaPorcentaje'>,
  pedido: PedidoDeProveedor,
  imagenes: Imagenes = SIN_IMAGENES,
): Promise<Buffer> {
  const { proveedor } = pedido
  const hoja = crearHoja({
    titulo: 'ORDEN DE PEDIDO',
    nombre: `Orden de pedido ${orden.numero} - ${proveedor.nombre}`,
    fecha: orden.fecha,
  })
  hoja.datos([
    { izquierda: ['Proveedor', proveedor.nombre], derecha: ['Referencia', orden.numero] },
    { izquierda: ['RUC', proveedor.ruc], derecha: ['Fecha de emisión', formatoFecha(orden.fecha)] },
    { izquierda: ['Correo electrónico', proveedor.email], derecha: ['Solicita', 'Posi'] },
  ])
  // El proveedor debe citar este número en su factura: de ahí lo lee el ERP (D16).
  hoja.aviso(`Al emitir su factura, escriba el número de orden ${orden.numero} en el campo «Información adicional».`)
  hoja.productos(
    pedido.lineas.map((linea) => ({
      sku: linea.sku,
      nombre: linea.nombre,
      detalle: linea.descripcion ? [linea.descripcion] : [],
      cantidad: linea.cantidad,
      precioUnitario: linea.costoUnitario,
      importe: linea.total,
      imagen: imagenDe(imagenes, linea.imagenUrl),
    })),
    ['Precio acordado', 'Total (USD)'],
  )
  hoja.cierre({
    desglose: [],
    titulo: 'Valores acordados',
    total: ['TOTAL ACORDADO', dinero(pedido.total)],
    renglones: [],
    nota: `Los precios acordados están en USD e incluyen IVA (${porcentaje(orden.ivaPorcentaje)}). Imágenes de referencia.`,
  })
  return hoja.terminar()
}
