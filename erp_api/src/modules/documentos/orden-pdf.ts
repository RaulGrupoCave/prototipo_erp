import PDFDocument from 'pdfkit'
import { dineroLegible as dinero, porcentajeLegible as porcentaje } from '../../comun/dinero.ts'
import type { DatosOrden } from './documentos.repository.ts'
import type { PedidoDeProveedor } from './pedidos-proveedor.ts'

/**
 * PDF de la orden de pedido (D12). Formato PROVISIONAL: se reemplaza cuando lleguen
 * los formatos definitivos. Hay dos documentos distintos:
 *
 * - `pdfOrdenCliente`: para el cliente y el vendedor, con precios de venta, descuento e IVA.
 * - `pdfOrdenProveedor`: uno por proveedor, solo con sus productos y el precio acordado
 *   (D26, D27). No recibe los precios de venta, así que no puede mostrarlos.
 *
 * Aquí no se calcula nada: todos los importes llegan ya calculados.
 */

type Documento = InstanceType<typeof PDFDocument>

const MARGEN = 50
const ANCHO = 595.28 - 2 * MARGEN // A4 vertical
const RELLENO = 6

const NORMAL = 'Helvetica'
const NEGRITA = 'Helvetica-Bold'

// Los mismos colores de la aplicación (erp_prototipo/src/index.css).
const TINTA = '#16213a'
const SUAVE = '#56627a'
const LINEA = '#d3d9e3'
const ETIQUETA = '#f2b705'
const ETIQUETA_SUAVE = '#fdf3cf'

const formatoFecha = new Intl.DateTimeFormat('es-EC', { dateStyle: 'long', timeZone: 'America/Guayaquil' })

function nuevoDocumento(titulo: string, fecha: Date): { doc: Documento; terminado: Promise<Buffer> } {
  const doc = new PDFDocument({
    size: 'A4',
    margin: MARGEN,
    // Con la fecha de la orden (no la de hoy), volver a generar el PDF da el mismo archivo.
    info: { Title: titulo, Author: 'Positronics ERP', CreationDate: fecha },
  })
  const partes: Buffer[] = []
  const terminado = new Promise<Buffer>((resolver, rechazar) => {
    doc.on('data', (parte: Buffer) => partes.push(parte))
    doc.on('end', () => resolver(Buffer.concat(partes)))
    doc.on('error', rechazar)
  })
  return { doc, terminado }
}

function encabezado(doc: Documento, rotulo: string, numero: string): void {
  doc.font(NEGRITA).fontSize(20).fillColor(TINTA).text('Positronics', MARGEN, MARGEN)
  doc.font(NEGRITA).fontSize(9).fillColor(SUAVE).text(rotulo.toUpperCase(), MARGEN, MARGEN, { width: ANCHO, align: 'right' })
  doc.font(NEGRITA).fontSize(16).fillColor(TINTA).text(numero, MARGEN, MARGEN + 12, { width: ANCHO, align: 'right' })

  const y = MARGEN + 38
  doc.moveTo(MARGEN, y).lineTo(MARGEN + ANCHO, y).lineWidth(2).strokeColor(TINTA).stroke()
  doc.moveTo(MARGEN, y + 3).lineTo(MARGEN + 70, y + 3).lineWidth(3).strokeColor(ETIQUETA).stroke()
  doc.y = y + 18
}

/** Bloque de datos "Etiqueta: valor". Devuelve dónde termina. Las filas sin valor no se pintan. */
function bloque(doc: Documento, x: number, y: number, ancho: number, titulo: string, filas: [string, string | null][]): number {
  doc.font(NEGRITA).fontSize(8).fillColor(SUAVE).text(titulo.toUpperCase(), x, y, { width: ancho })
  doc.y += 3
  for (const [etiqueta, valor] of filas) {
    if (!valor) continue
    doc.font(NEGRITA).fontSize(9.5).fillColor(TINTA).text(`${etiqueta}: `, x, doc.y, { width: ancho, continued: true })
    doc.font(NORMAL).text(valor)
    doc.y += 1.5
  }
  return doc.y
}

interface Columna {
  titulo: string
  ancho: number
  alinear?: 'left' | 'right'
}

interface Celda {
  texto: string
  /** Renglones secundarios debajo del texto (p. ej. lo que lleva una Posi Box). */
  detalle?: string[]
}

function tabla(doc: Documento, columnas: Columna[], filas: Celda[][]): void {
  const limite = doc.page.height - MARGEN - 30

  const textoDe = (celda: Celda, columna: Columna, x: number, y: number, pintar: boolean): number => {
    const ancho = columna.ancho - 2 * RELLENO
    let alto = 0
    doc.font(NORMAL).fontSize(9.5).fillColor(TINTA)
    if (pintar) doc.text(celda.texto, x + RELLENO, y + RELLENO, { width: ancho, align: columna.alinear ?? 'left' })
    alto += doc.heightOfString(celda.texto, { width: ancho })

    doc.font(NORMAL).fontSize(8.5).fillColor(SUAVE)
    for (const renglon of celda.detalle ?? []) {
      if (pintar) doc.text(renglon, x + RELLENO, y + RELLENO + alto + 1.5, { width: ancho })
      alto += doc.heightOfString(renglon, { width: ancho }) + 1.5
    }
    return alto
  }

  const recorrer = (fila: Celda[], y: number, pintar: boolean): number => {
    let x = MARGEN
    let alto = 0
    columnas.forEach((columna, indice) => {
      alto = Math.max(alto, textoDe(fila[indice] ?? { texto: '' }, columna, x, y, pintar))
      x += columna.ancho
    })
    return alto + 2 * RELLENO
  }

  const titulos = (): void => {
    const y = doc.y
    let x = MARGEN
    doc.font(NEGRITA).fontSize(8.5).fillColor(SUAVE)
    for (const columna of columnas) {
      doc.text(columna.titulo, x + RELLENO, y + RELLENO, { width: columna.ancho - 2 * RELLENO, align: columna.alinear ?? 'left' })
      x += columna.ancho
    }
    const fin = y + 2 * RELLENO + 10
    doc.moveTo(MARGEN, fin).lineTo(MARGEN + ANCHO, fin).lineWidth(1.2).strokeColor(TINTA).stroke()
    doc.y = fin
  }

  titulos()
  for (const fila of filas) {
    const alto = recorrer(fila, 0, false)
    if (doc.y + alto > limite) {
      doc.addPage()
      doc.y = MARGEN
      titulos()
    }
    const y = doc.y
    recorrer(fila, y, true)
    doc.moveTo(MARGEN, y + alto).lineTo(MARGEN + ANCHO, y + alto).lineWidth(0.5).strokeColor(LINEA).stroke()
    doc.y = y + alto
  }
}

/** Desglose a la derecha: una fila por concepto y la última resaltada. */
function totales(doc: Documento, filas: [string, string][]): void {
  const ancho = 240
  const x = MARGEN + ANCHO - ancho
  const altoFila = 17
  if (doc.y + filas.length * altoFila + 30 > doc.page.height - MARGEN) {
    doc.addPage()
    doc.y = MARGEN
  }
  doc.y += 10

  filas.forEach(([concepto, importe], indice) => {
    const ultima = indice === filas.length - 1
    if (ultima) {
      doc.moveTo(x, doc.y + 2).lineTo(x + ancho, doc.y + 2).lineWidth(1.2).strokeColor(TINTA).stroke()
      doc.y += 8
    }
    const y = doc.y
    doc.font(ultima ? NEGRITA : NORMAL).fontSize(ultima ? 12 : 9.5).fillColor(ultima ? TINTA : SUAVE)
    doc.text(concepto, x, y, { width: ancho - 90 })
    doc.fillColor(TINTA).text(importe, x + ancho - 90, y, { width: 90, align: 'right' })
    doc.y = y + altoFila
  })
}

function nota(doc: Documento, texto: string): void {
  doc.font(NORMAL).fontSize(8.5).fillColor(SUAVE).text(texto, MARGEN, doc.y + 14, { width: ANCHO })
}

/** PDF para el cliente y el vendedor: líneas con precio de venta, descuento, IVA y totales (PLAN 5.1). */
export async function pdfOrdenCliente(orden: DatosOrden): Promise<Buffer> {
  const { doc, terminado } = nuevoDocumento(`Orden de pedido ${orden.numero}`, orden.fecha)
  const { cliente } = orden

  encabezado(doc, 'Orden de pedido', orden.numero)

  const mitad = ANCHO / 2 - 10
  const y = doc.y
  const finCliente = bloque(doc, MARGEN, y, mitad, 'Cliente', [
    ['Nombre', cliente.nombre],
    [cliente.tipoIdentificacion === 'RUC' ? 'RUC' : 'Cédula', cliente.identificacion],
    ['Dirección', [cliente.direccion, cliente.ciudad].filter(Boolean).join(', ') || null],
    ['Correo', cliente.email],
    ['Teléfono', cliente.telefono],
  ])
  const finDatos = bloque(doc, MARGEN + ANCHO / 2 + 10, y, mitad, 'Datos de la orden', [
    ['Fecha', formatoFecha.format(orden.fecha)],
    ['Vendedor', orden.vendedor.nombre],
    ['Cotización', orden.cotizacionNumero],
  ])
  doc.y = Math.max(finCliente, finDatos) + 14

  tabla(
    doc,
    [
      { titulo: 'Descripción', ancho: ANCHO - 270 },
      { titulo: 'Cant.', ancho: 45, alinear: 'right' },
      { titulo: 'Precio unit.', ancho: 75, alinear: 'right' },
      { titulo: 'Importe', ancho: 75, alinear: 'right' },
      { titulo: 'Descuento', ancho: 75, alinear: 'right' },
    ],
    [
      ...orden.items.map((item) => [
        { texto: item.nombre, detalle: [`Código ${item.sku}`] },
        { texto: String(item.cantidad) },
        { texto: dinero(item.precioUnitario) },
        { texto: dinero(item.totalLinea) },
        { texto: dinero(item.descuentoLinea) },
      ]),
      ...orden.boxes.map((box) => [
        {
          texto: box.nombre,
          detalle: ['Posi Box. Cada una lleva:', ...box.items.map((item) => `${item.cantidad} × ${item.nombre} (${item.sku})`)],
        },
        { texto: String(box.cantidad) },
        { texto: dinero(box.precioUnitario) },
        { texto: dinero(box.totalLinea) },
        { texto: dinero(box.descuentoLinea) },
      ]),
    ],
  )

  totales(doc, [
    ['Total productos', dinero(orden.totales.totalProductos)],
    [`Descuento (${porcentaje(orden.descuentoPorcentaje)})`, `- ${dinero(orden.totales.descuentoTotal)}`],
    ['Base imponible', dinero(orden.totales.baseImponible)],
    [`IVA ${porcentaje(orden.ivaPorcentaje)}`, dinero(orden.totales.ivaTotal)],
    ['Total a pagar', dinero(orden.totales.totalPagar)],
  ])

  if (orden.observacion) {
    doc.font(NEGRITA).fontSize(9.5).fillColor(TINTA).text('Observación: ', MARGEN, doc.y + 14, { width: ANCHO, continued: true })
    doc.font(NORMAL).text(orden.observacion)
  }
  nota(doc, 'Los precios incluyen IVA.')

  doc.end()
  return terminado
}

/**
 * PDF para UN proveedor: solo sus productos (los sueltos y los que van dentro de Posi Box,
 * con la cantidad total) y el precio acordado. Sin precios de venta, sin descuento y sin
 * datos del cliente (D26, D27).
 */
export async function pdfOrdenProveedor(
  orden: Pick<DatosOrden, 'numero' | 'fecha' | 'ivaPorcentaje'>,
  pedido: PedidoDeProveedor,
): Promise<Buffer> {
  const { doc, terminado } = nuevoDocumento(`Orden de pedido ${orden.numero} - ${pedido.proveedor.nombre}`, orden.fecha)

  encabezado(doc, 'Orden de pedido a proveedor', orden.numero)

  const mitad = ANCHO / 2 - 10
  const y = doc.y
  const finProveedor = bloque(doc, MARGEN, y, mitad, 'Proveedor', [
    ['Razón social', pedido.proveedor.nombre],
    ['RUC', pedido.proveedor.ruc],
    ['Correo', pedido.proveedor.email],
  ])
  const finDatos = bloque(doc, MARGEN + ANCHO / 2 + 10, y, mitad, 'Datos de la orden', [
    ['Fecha', formatoFecha.format(orden.fecha)],
    ['Solicita', 'Positronics'],
  ])
  doc.y = Math.max(finProveedor, finDatos) + 12

  // El proveedor debe citar este número en su factura: de ahí lo lee el ERP (D16).
  const aviso = `Al emitir su factura, escriba el número de orden ${orden.numero} en el campo «Información adicional».`
  doc.font(NORMAL).fontSize(9.5)
  const altoAviso = doc.heightOfString(aviso, { width: ANCHO - 24 }) + 16
  const yAviso = doc.y
  doc.rect(MARGEN, yAviso, ANCHO, altoAviso).fill(ETIQUETA_SUAVE)
  doc.rect(MARGEN, yAviso, 4, altoAviso).fill(ETIQUETA)
  doc.fillColor(TINTA).text(aviso, MARGEN + 14, yAviso + 8, { width: ANCHO - 24 })
  doc.y = yAviso + altoAviso + 12

  tabla(
    doc,
    [
      { titulo: 'Código', ancho: 80 },
      { titulo: 'Producto', ancho: ANCHO - 310 },
      { titulo: 'Cantidad', ancho: 60, alinear: 'right' },
      { titulo: 'Precio acordado', ancho: 90, alinear: 'right' },
      { titulo: 'Total', ancho: 80, alinear: 'right' },
    ],
    pedido.lineas.map((linea) => [
      { texto: linea.sku },
      { texto: linea.nombre },
      { texto: String(linea.cantidad) },
      { texto: dinero(linea.costoUnitario) },
      { texto: dinero(linea.total) },
    ]),
  )

  totales(doc, [['Total acordado', dinero(pedido.total)]])
  nota(doc, `Los precios acordados incluyen IVA (${porcentaje(orden.ivaPorcentaje)}).`)

  doc.end()
  return terminado
}
