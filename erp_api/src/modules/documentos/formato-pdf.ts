import path from 'node:path'
import PDFDocument from 'pdfkit'
import { aCentavos, dineroLegible as dinero, porcentajeLegible as porcentaje } from '../../comun/dinero.ts'
import type { Totales } from '../cotizaciones/calculo.ts'
import { type Condiciones, NOMBRE_FORMA_PAGO, NOMBRE_MEDIO_PAGO } from '../cotizaciones/condiciones.ts'

/**
 * Formato común de los PDF del ERP: la proforma y las órdenes de pedido que salen por
 * correo. Medidas, colores y textos salen del Excel que envió el usuario (2026-12-21).
 * Aquí no se calcula ningún importe: todos llegan ya calculados.
 */

export interface LineaDocumento {
  /** SKU del producto; `null` en una Posi Box. */
  sku: string | null
  nombre: string
  /** Renglones debajo del nombre: la descripción, o lo que lleva una Posi Box. */
  detalle: string[]
  cantidad: number
  precioUnitario: string
  importe: string
  imagen: Buffer | null
}

const RECURSOS = path.join(import.meta.dirname, 'recursos')
const MARGEN_X = 21.6
const MARGEN_Y = 25.2
const ANCHO = 595.28 - 2 * MARGEN_X // A4 vertical
const RELLENO = 5

// Colores del formato original.
const NEGRO = '#171717'
const AMARILLO = '#ffdb00'
const CREMA = '#fff8dc'
const GRIS_CELDA = '#f2f2f2'
const GRIS_IMAGEN = '#ecedea'
const GRIS_FILA = '#f8f8f6'
const GRIS_TEXTO = '#555555'

/** Columnas A–F del Excel (20, 19, 38, 10, 19 y 18 de ancho), llevadas al ancho de la hoja; "Cantidad" gana un poco para no cortarse. */
const COLUMNAS = [20, 19, 36, 12, 19, 18].map((ancho) => (ancho / 124) * ANCHO)
/** Dónde empieza cada columna; la última posición es el borde derecho. */
const X = COLUMNAS.reduce<number[]>((posiciones, ancho) => [...posiciones, (posiciones.at(-1) ?? 0) + ancho], [MARGEN_X])
const x = (columna: number) => X[columna] ?? MARGEN_X
const ancho = (desde: number, hasta: number) => x(hasta) - x(desde)

/** Datos de la derecha (referencia, vendedor…): su valor necesita más ancho que la columna F. */
const X_ETIQUETA = x(3) - 12
const X_VALOR = x(5) - 36
const FIN = x(6)

export const POR_CONFIRMAR = 'Por confirmar'
const fechaCorta = new Intl.DateTimeFormat('es-EC', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  timeZone: 'America/Guayaquil',
})

export const formatoFecha = (fecha: Date): string => fechaCorta.format(fecha)

type Documento = InstanceType<typeof PDFDocument>
type Fuente = 'normal' | 'negrita' | 'cursiva'

interface Estilo {
  fondo?: string
  color?: string
  fuente?: Fuente
  tamano?: number
}

const TAMANO = 8.2

const ARCHIVO_DE_FUENTE: Record<Fuente, string> = {
  normal: 'Montserrat-Regular.ttf',
  negrita: 'Montserrat-Bold.ttf',
  cursiva: 'Montserrat-Italic.ttf',
}

/** Fuentes ya abiertas por `pdfkit`. Abrirlas es lo más lento de un PDF: se hace una sola vez. */
const fuentesAbiertas = new Map<Fuente, unknown>()

function registrarFuentes(doc: Documento): void {
  for (const [fuente, archivo] of Object.entries(ARCHIVO_DE_FUENTE) as [Fuente, string][]) {
    const abierta = fuentesAbiertas.get(fuente)
    if (abierta !== undefined) {
      // `pdfkit` acepta una fuente ya abierta, aunque sus tipos no lo digan.
      doc.registerFont(fuente, abierta as Buffer)
      continue
    }
    doc.registerFont(fuente, path.join(RECURSOS, archivo))
    doc.font(fuente)
    // Propiedad interna: si una versión futura la cambia, solo se pierde la reutilización.
    const interna = (doc as unknown as { _font?: { font?: { layout?: unknown } } })._font?.font
    if (typeof interna?.layout === 'function') fuentesAbiertas.set(fuente, interna)
  }
}

function preparar(doc: Documento, { fuente = 'normal', tamano = TAMANO, color = NEGRO }: Estilo): void {
  doc.font(fuente).fontSize(tamano).fillColor(color)
}

function altoDe(doc: Documento, texto: string, anchoCelda: number, estilo: Estilo = {}): number {
  preparar(doc, estilo)
  return doc.heightOfString(texto, { width: anchoCelda - 2 * RELLENO })
}

/** Una celda como las del Excel: fondo de color, sin bordes y con el texto centrado en vertical. */
function celda(doc: Documento, texto: string, cx: number, cy: number, cw: number, ch: number, estilo: Estilo = {}): void {
  if (estilo.fondo) doc.rect(cx, cy, cw, ch).fill(estilo.fondo)
  if (texto === '') return
  const alto = altoDe(doc, texto, cw, estilo)
  doc.text(texto, cx + RELLENO, cy + (ch - alto) / 2, { width: cw - 2 * RELLENO })
}

/** Dos datos por renglón: etiqueta y valor a la izquierda, y (si hay) a la derecha. */
export interface RenglonDeDatos {
  izquierda: [etiqueta: string, valor: string] | null
  derecha: [etiqueta: string, valor: string] | null
  /** Valor calculado por el sistema: se pinta en gris, como en el Excel. */
  derechaCalculada?: boolean
}

/** Renglón de condiciones al final del documento; con `derecha` lleva un segundo dato. */
export interface RenglonDeCierre {
  etiqueta: string
  valor: string
  derecha?: [etiqueta: string, valor: string]
  altoMinimo?: number
}

const ALTO_FILA = 18
const TITULOS_DE_VENTA = ['P. unitario (USD)', 'Importe (USD)'] as const

/** Abre un documento con su franja negra (logo y título). Lo demás se agrega en orden, de arriba hacia abajo. */
export function crearHoja({ titulo, nombre, fecha }: { titulo: string; nombre: string; fecha: Date }) {
  const doc = new PDFDocument({
    size: 'A4',
    margins: { top: MARGEN_Y, bottom: MARGEN_Y, left: MARGEN_X, right: MARGEN_X },
    // Con la fecha del documento (no la de hoy), volver a generarlo da el mismo archivo.
    info: { Title: nombre, Author: 'Posi', CreationDate: fecha },
  })
  const partes: Buffer[] = []
  const terminado = new Promise<Buffer>((resolver, rechazar) => {
    doc.on('data', (parte: Buffer) => partes.push(parte))
    doc.on('end', () => resolver(Buffer.concat(partes)))
    doc.on('error', rechazar)
  })
  registrarFuentes(doc)

  const limite = doc.page.height - MARGEN_Y
  let y = MARGEN_Y
  /** Pasa a otra hoja si lo siguiente no cabe. Devuelve si cambió de hoja. */
  const asegurar = (alto: number): boolean => {
    if (y + alto <= limite) return false
    doc.addPage()
    y = MARGEN_Y
    return true
  }

  doc.rect(MARGEN_X, y, ANCHO, 45).fill(NEGRO)
  doc.image(path.join(RECURSOS, 'logo-posi.png'), MARGEN_X + 9, y + 11.5, { height: 21.8 })
  celda(doc, titulo, x(2), y, ancho(2, 6), 45, { fuente: 'negrita', tamano: 19, color: '#ffffff' })
  y += 45
  doc.rect(MARGEN_X, y, ANCHO, 3.5).fill(AMARILLO)
  y += 3.5

  return {
    datos(renglones: readonly RenglonDeDatos[]): void {
      for (const { izquierda, derecha, derechaCalculada } of renglones) {
        const alto = Math.max(
          19,
          izquierda ? altoDe(doc, izquierda[1], X_ETIQUETA - x(1)) + 9 : 0,
          derecha ? altoDe(doc, derecha[1], FIN - X_VALOR) + 9 : 0,
        )
        celda(doc, izquierda?.[0] ?? '', x(0), y, ancho(0, 1), alto)
        celda(doc, izquierda?.[1] ?? '', x(1), y, X_ETIQUETA - x(1), alto, { fondo: CREMA })
        celda(doc, derecha?.[0] ?? '', X_ETIQUETA, y, X_VALOR - X_ETIQUETA, alto)
        celda(doc, derecha?.[1] ?? '', X_VALOR, y, FIN - X_VALOR, alto, { fondo: derechaCalculada ? GRIS_CELDA : CREMA })
        y += alto
      }
      y += 7.5
    },

    /** Recuadro para algo que el destinatario debe hacer. */
    aviso(texto: string): void {
      const alto = altoDe(doc, texto, ANCHO - 10, { fuente: 'negrita' }) + 14
      asegurar(alto)
      doc.rect(MARGEN_X, y, ANCHO, alto).fill(CREMA)
      doc.rect(MARGEN_X, y, 4, alto).fill(AMARILLO)
      celda(doc, texto, MARGEN_X + 6, y, ANCHO - 10, alto, { fuente: 'negrita' })
      y += alto + 7.5
    },

    productos(lineas: readonly LineaDocumento[], [precio, importe]: readonly [string, string] = TITULOS_DE_VENTA): void {
      const titulos = (): void => {
        doc.rect(MARGEN_X, y, ANCHO, 21.5).fill(AMARILLO)
        ;['Imagen', 'Código / SKU', 'Producto y descripción', 'Cantidad', precio, importe].forEach((texto, columna) =>
          celda(doc, texto, x(columna), y, ancho(columna, columna + 1), 21.5, {
            fuente: 'negrita',
            // "Cantidad" ocupa la columna más angosta.
            tamano: columna === 3 ? 7.4 : TAMANO,
          }),
        )
        y += 21.5
      }
      titulos()

      const ladoImagen = ancho(0, 1) - 2 * RELLENO
      lineas.forEach((linea, indice) => {
        const detalle = linea.detalle.join('\n')
        const altoNombre = altoDe(doc, linea.nombre, ancho(2, 3), { fuente: 'negrita' })
        const altoDetalle = detalle === '' ? 0 : altoDe(doc, detalle, ancho(2, 3)) + 2
        const alto = Math.max(34, altoNombre + altoDetalle + 14, linea.imagen ? ladoImagen + 2 * RELLENO : 0)
        if (asegurar(alto)) titulos()

        doc.rect(x(0), y, ancho(0, 1), alto).fill(GRIS_IMAGEN)
        if (indice % 2 === 0) doc.rect(x(1), y, ancho(1, 6), alto).fill(GRIS_FILA)
        if (linea.imagen) {
          try {
            doc.image(linea.imagen, x(0) + RELLENO, y + (alto - ladoImagen) / 2, {
              fit: [ladoImagen, ladoImagen],
              align: 'center',
              valign: 'center',
            })
          } catch {
            // Imagen dañada: la celda queda vacía, como cuando el producto no tiene imagen.
          }
        }
        celda(doc, linea.sku ?? 'Posi Box', x(1), y, ancho(1, 2), alto, { tamano: 7.4 })
        const yTexto = y + (alto - altoNombre - altoDetalle) / 2
        preparar(doc, { fuente: 'negrita' })
        doc.text(linea.nombre, x(2) + RELLENO, yTexto, { width: ancho(2, 3) - 2 * RELLENO })
        if (detalle !== '') {
          preparar(doc, {})
          doc.text(detalle, x(2) + RELLENO, yTexto + altoNombre + 2, { width: ancho(2, 3) - 2 * RELLENO })
        }
        celda(doc, String(linea.cantidad), x(3), y, ancho(3, 4), alto)
        celda(doc, dinero(linea.precioUnitario), x(4), y, ancho(4, 5), alto)
        celda(doc, dinero(linea.importe), x(5), y, ancho(5, 6), alto)
        y += alto
      })
      if (lineas.length === 0) {
        celda(doc, 'Todavía no tiene productos.', x(0), y, ANCHO, 34, { fondo: GRIS_FILA })
        y += 34
      }
    },

    /** Desglose, franja del total, condiciones y nota final. Va junto, sin partirse entre dos hojas. */
    cierre({
      desglose,
      titulo: tituloDeFranja,
      total: [conceptoTotal, importeTotal],
      renglones,
      nota,
    }: {
      desglose: readonly (readonly [string, string])[]
      titulo: string
      total: readonly [string, string]
      renglones: readonly RenglonDeCierre[]
      nota: string
    }): void {
      const altos = renglones.map(({ valor, altoMinimo = ALTO_FILA }) => Math.max(altoMinimo, altoDe(doc, valor, ancho(1, 6)) + 8))
      const altoDesglose = desglose.length > 0 ? desglose.length * 15 + 6 : 0
      asegurar(8 + altoDesglose + 24 + altos.reduce((suma, alto) => suma + alto, 0) + 34)

      y += 8
      for (const [concepto, importe] of desglose) {
        celda(doc, concepto, x(4), y, ancho(4, 5), 15)
        celda(doc, importe, x(5), y, ancho(5, 6), 15)
        y += 15
      }
      if (desglose.length > 0) y += 6

      const franja: Estilo = { fuente: 'negrita', tamano: 9.8, color: '#ffffff' }
      doc.rect(MARGEN_X, y, ANCHO, 24).fill(NEGRO)
      celda(doc, tituloDeFranja, x(0), y, ancho(0, 3), 24, franja)
      // Alineado con el desglose; si el concepto no cabe en su columna, empieza un poco antes.
      const estiloTotal: Estilo = { ...franja, tamano: 9 }
      preparar(doc, estiloTotal)
      const sobra = Math.max(0, Math.ceil(doc.widthOfString(conceptoTotal) + 2 * RELLENO - ancho(4, 5)) + 1)
      celda(doc, conceptoTotal, x(4) - sobra, y, ancho(4, 5) + sobra, 24, estiloTotal)
      celda(doc, importeTotal, x(5), y, ancho(5, 6), 24, franja)
      y += 24

      renglones.forEach(({ etiqueta, valor, derecha }, indice) => {
        const alto = altos[indice] ?? ALTO_FILA
        celda(doc, etiqueta, x(0), y, ancho(0, 1), alto)
        celda(doc, valor, x(1), y, derecha ? X_ETIQUETA - x(1) : ancho(1, 6), alto, { fondo: CREMA })
        if (derecha) {
          celda(doc, derecha[0], X_ETIQUETA, y, X_VALOR - X_ETIQUETA, alto)
          celda(doc, derecha[1], X_VALOR, y, FIN - X_VALOR, alto, { fondo: CREMA })
        }
        y += alto
      })

      y += 8
      celda(doc, nota, x(0), y, ANCHO, 23, { fuente: 'cursiva', tamano: 7.4, color: GRIS_TEXTO })
    },

    terminar(): Promise<Buffer> {
      doc.end()
      return terminado
    },
  }
}

/** Desglose de una venta: el descuento solo aparece si lo hay. */
export function desgloseDeVenta(totales: Totales, descuentoPorcentaje: string, ivaPorcentaje: string): [string, string][] {
  return [
    ...(aCentavos(totales.descuentoTotal) > 0n
      ? ([
          ['Total productos', dinero(totales.totalProductos)],
          [`Descuento (${porcentaje(descuentoPorcentaje)})`, `- ${dinero(totales.descuentoTotal)}`],
        ] satisfies [string, string][])
      : []),
    ['Base imponible', dinero(totales.baseImponible)],
    [`IVA ${porcentaje(ivaPorcentaje)}`, dinero(totales.ivaTotal)],
  ]
}

/** Condiciones comerciales, iguales en la proforma y en la orden del cliente. */
export function renglonesDeCondiciones(condiciones: Condiciones, observacion: string | null, ivaPorcentaje: string): RenglonDeCierre[] {
  const { formaPago, creditoMeses, medioPago, plazoEntrega } = condiciones
  return [
    {
      etiqueta: 'Forma de pago',
      valor: formaPago ? NOMBRE_FORMA_PAGO[formaPago] : POR_CONFIRMAR,
      derecha: ['Crédito (meses)', creditoMeses?.toString() ?? (formaPago === 'CONTADO' ? 'No aplica' : '')],
    },
    { etiqueta: 'Medio de pago', valor: medioPago ? NOMBRE_MEDIO_PAGO[medioPago] : POR_CONFIRMAR },
    { etiqueta: 'Plazo de entrega', valor: plazoEntrega ?? POR_CONFIRMAR },
    {
      etiqueta: 'Observaciones',
      valor: observacion ?? `Precios unitarios y total en USD con IVA incluido (${porcentaje(ivaPorcentaje)}).`,
      altoMinimo: 34,
    },
  ]
}
