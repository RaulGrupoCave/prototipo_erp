import PDFDocument from 'pdfkit'
import { aCentavos, aTexto, dineroLegible, dividirRedondeando } from '../../comun/dinero.ts'
import { baseSinIva } from './conciliacion.ts'

/**
 * Facturas electrónicas de EJEMPLO (PLAN 9.10): el XML con la forma que usa el SRI y un
 * PDF que hace de RIDE. Son FICTICIAS —ambiente de pruebas, sin firma ni autorización
 * reales— y sirven para las pruebas y para la demostración del prototipo.
 */

export interface LineaDeEjemplo {
  sku: string
  nombre: string
  cantidad: number
  /** Precio por unidad CON IVA (el costo acordado, o uno distinto para simular una diferencia). */
  precioConIva: string
}

export interface OpcionesDeEjemplo {
  proveedor: { ruc: string; nombre: string }
  lineas: readonly LineaDeEjemplo[]
  /** Secuencial de la factura (1–999999999); con el RUC y la fecha forma la clave de acceso. */
  secuencial: number
  fecha: Date
  ivaPorcentaje?: string
  /** N.º de orden que el proveedor escribe en "Información adicional" del XML (D16). */
  ordenEnInfoAdicional?: string | null
  /** N.º de orden que solo aparece impreso en el PDF. */
  ordenEnPdf?: string | null
  /** `true` = el XML llega como comprobante autorizado (`<autorizacion>`), como lo entrega el SRI. */
  autorizada?: boolean
}

export interface FacturaDeEjemplo {
  xml: Buffer
  pdf: Buffer
  /** `001-001-000000123`. */
  numeroFactura: string
  claveAcceso: string
  /** Importes del documento, con 2 decimales. */
  subtotal: string
  iva: string
  total: string
  /** Nombre de archivo sin extensión, igual para el XML y el PDF. */
  nombreBase: string
}

const ESTABLECIMIENTO = '001'
const PUNTO_EMISION = '001'

const escapar = (texto: string) =>
  texto.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')

/** Dígito verificador (módulo 11) de la clave de acceso del SRI. */
export function digitoVerificador(cuarentaYOcho: string): string {
  let peso = 2
  let suma = 0
  for (let i = cuarentaYOcho.length - 1; i >= 0; i--) {
    suma += Number(cuarentaYOcho[i]) * peso
    peso = peso === 7 ? 2 : peso + 1
  }
  const digito = 11 - (suma % 11)
  return digito === 11 ? '0' : digito === 10 ? '1' : String(digito)
}

function partesDeFecha(fecha: Date): { dia: string; mes: string; anio: string } {
  const partes = new Intl.DateTimeFormat('en-GB', { timeZone: 'America/Guayaquil', day: '2-digit', month: '2-digit', year: 'numeric' })
    .formatToParts(fecha)
    .reduce<Record<string, string>>((todas, parte) => ({ ...todas, [parte.type]: parte.value }), {})
  return { dia: partes.day ?? '01', mes: partes.month ?? '01', anio: partes.year ?? '2026' }
}

/** Precio unitario sin IVA con 6 decimales, como lo escribe un sistema de facturación. */
function unitarioSinIva(precioConIva: string, ivaPorcentaje: string): string {
  const millonesimas = dividirRedondeando(aCentavos(precioConIva) * 10_000n * 10_000n, 10_000n + aCentavos(ivaPorcentaje))
  const texto = millonesimas.toString().padStart(7, '0')
  return `${texto.slice(0, -6)}.${texto.slice(-6)}`
}

function pdfDeEjemplo(datos: {
  proveedor: OpcionesDeEjemplo['proveedor']
  numeroFactura: string
  claveAcceso: string
  fechaTexto: string
  lineas: { sku: string; nombre: string; cantidad: number; unitario: string; subtotal: string }[]
  subtotal: string
  iva: string
  total: string
  ivaPorcentaje: string
  adicional: [string, string][]
}): Promise<Buffer> {
  const doc = new PDFDocument({ size: 'A4', margin: 50, info: { Title: `Factura ${datos.numeroFactura}`, Author: datos.proveedor.nombre } })
  const partes: Buffer[] = []
  const terminado = new Promise<Buffer>((resolver, rechazar) => {
    doc.on('data', (parte: Buffer) => partes.push(parte))
    doc.on('end', () => resolver(Buffer.concat(partes)))
    doc.on('error', rechazar)
  })

  const ancho = 495
  doc.font('Helvetica-Bold').fontSize(9).fillColor('#a12020').text('DOCUMENTO DE EJEMPLO — SIN VALIDEZ TRIBUTARIA', { width: ancho, align: 'center' })
  doc.moveDown(0.8)
  doc.font('Helvetica-Bold').fontSize(14).fillColor('#16213a').text(datos.proveedor.nombre)
  doc.font('Helvetica').fontSize(10).text(`RUC: ${datos.proveedor.ruc}`)
  doc.moveDown(0.6)
  doc.font('Helvetica-Bold').fontSize(12).text(`FACTURA No. ${datos.numeroFactura}`)
  doc.font('Helvetica').fontSize(10).text(`Fecha de emisión: ${datos.fechaTexto}`)
  doc.text('Ambiente: PRUEBAS')
  doc.text('Clave de acceso:')
  doc.font('Courier').fontSize(9).text(datos.claveAcceso)
  doc.moveDown(0.6)
  doc.font('Helvetica').fontSize(10).text('Cliente: Positronics (ejemplo)')
  doc.moveDown(0.8)

  const columnas = [50, 120, 330, 380, 460]
  const fila = (celdas: string[], negrita = false) => {
    const y = doc.y
    doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(9)
    doc.text(celdas[0] ?? '', columnas[0], y, { width: 65 })
    doc.text(celdas[1] ?? '', columnas[1], y, { width: 205 })
    doc.text(celdas[2] ?? '', columnas[2], y, { width: 45, align: 'right' })
    doc.text(celdas[3] ?? '', columnas[3], y, { width: 75, align: 'right' })
    doc.text(celdas[4] ?? '', columnas[4], y, { width: 85, align: 'right' })
    doc.y = Math.max(doc.y, y + 14)
  }
  fila(['Código', 'Descripción', 'Cant.', 'P. unitario', 'Total sin imp.'], true)
  doc.moveTo(50, doc.y).lineTo(545, doc.y).lineWidth(0.5).strokeColor('#56627a').stroke()
  doc.y += 4
  for (const linea of datos.lineas) fila([linea.sku, linea.nombre, String(linea.cantidad), linea.unitario, dineroLegible(linea.subtotal)])
  doc.y += 6

  const total = (etiqueta: string, valor: string, negrita = false) => {
    const y = doc.y
    doc.font(negrita ? 'Helvetica-Bold' : 'Helvetica').fontSize(10)
    doc.text(etiqueta, 330, y, { width: 125, align: 'right' })
    doc.text(dineroLegible(valor), 460, y, { width: 85, align: 'right' })
    doc.y = y + 15
  }
  total('Subtotal sin impuestos', datos.subtotal)
  total(`IVA ${datos.ivaPorcentaje.replace(/\.00$/, '')} %`, datos.iva)
  total('VALOR TOTAL', datos.total, true)

  if (datos.adicional.length > 0) {
    doc.y += 10
    doc.font('Helvetica-Bold').fontSize(10).text('Información adicional', 50, doc.y)
    doc.font('Helvetica').fontSize(10)
    for (const [nombre, valor] of datos.adicional) doc.text(`${nombre}: ${valor}`, 50, doc.y)
  }

  doc.end()
  return terminado
}

/** Arma el XML y el PDF de una factura ficticia de un proveedor. */
export async function facturaDeEjemplo(opciones: OpcionesDeEjemplo): Promise<FacturaDeEjemplo> {
  const iva = opciones.ivaPorcentaje ?? '15.00'
  const { dia, mes, anio } = partesDeFecha(opciones.fecha)
  const secuencial = String(opciones.secuencial).padStart(9, '0').slice(-9)
  const numeroFactura = `${ESTABLECIMIENTO}-${PUNTO_EMISION}-${secuencial}`

  // fecha + tipo (01 factura) + RUC + ambiente (1 pruebas) + serie + secuencial + código numérico + emisión normal.
  const sinVerificador = `${dia}${mes}${anio}01${opciones.proveedor.ruc}1${ESTABLECIMIENTO}${PUNTO_EMISION}${secuencial}${secuencial.slice(-8)}1`
  const claveAcceso = sinVerificador + digitoVerificador(sinVerificador)

  const lineas = opciones.lineas.map((linea) => ({
    ...linea,
    unitario: unitarioSinIva(linea.precioConIva, iva),
    subtotal: aTexto(baseSinIva(linea.precioConIva, BigInt(linea.cantidad) * 1_000_000n, iva)),
    conIva: aCentavos(linea.precioConIva) * BigInt(linea.cantidad),
  }))
  const totalCentavos = lineas.reduce((suma, linea) => suma + linea.conIva, 0n)
  const subtotalCentavos = lineas.reduce((suma, linea) => suma + aCentavos(linea.subtotal), 0n)
  const total = aTexto(totalCentavos)
  const subtotal = aTexto(subtotalCentavos)
  const valorIva = aTexto(totalCentavos - subtotalCentavos)

  const adicional: [string, string][] = [['Nota', 'Factura de ejemplo del prototipo']]
  if (opciones.ordenEnInfoAdicional) adicional.unshift(['Orden de pedido', opciones.ordenEnInfoAdicional])

  const factura = [
    '<factura id="comprobante" version="1.1.0">',
    '  <infoTributaria>',
    '    <ambiente>1</ambiente>',
    '    <tipoEmision>1</tipoEmision>',
    `    <razonSocial>${escapar(opciones.proveedor.nombre)}</razonSocial>`,
    `    <ruc>${opciones.proveedor.ruc}</ruc>`,
    `    <claveAcceso>${claveAcceso}</claveAcceso>`,
    '    <codDoc>01</codDoc>',
    `    <estab>${ESTABLECIMIENTO}</estab>`,
    `    <ptoEmi>${PUNTO_EMISION}</ptoEmi>`,
    `    <secuencial>${secuencial}</secuencial>`,
    '    <dirMatriz>Dirección de ejemplo</dirMatriz>',
    '  </infoTributaria>',
    '  <infoFactura>',
    `    <fechaEmision>${dia}/${mes}/${anio}</fechaEmision>`,
    '    <obligadoContabilidad>SI</obligadoContabilidad>',
    '    <tipoIdentificacionComprador>04</tipoIdentificacionComprador>',
    '    <razonSocialComprador>Positronics (ejemplo)</razonSocialComprador>',
    '    <identificacionComprador>9999999999999</identificacionComprador>',
    `    <totalSinImpuestos>${subtotal}</totalSinImpuestos>`,
    '    <totalDescuento>0.00</totalDescuento>',
    '    <totalConImpuestos>',
    '      <totalImpuesto>',
    '        <codigo>2</codigo>',
    '        <codigoPorcentaje>4</codigoPorcentaje>',
    `        <baseImponible>${subtotal}</baseImponible>`,
    `        <valor>${valorIva}</valor>`,
    '      </totalImpuesto>',
    '    </totalConImpuestos>',
    '    <propina>0.00</propina>',
    `    <importeTotal>${total}</importeTotal>`,
    '    <moneda>DOLAR</moneda>',
    '  </infoFactura>',
    '  <detalles>',
    ...lineas.flatMap((linea) => [
      '    <detalle>',
      `      <codigoPrincipal>${escapar(linea.sku)}</codigoPrincipal>`,
      `      <descripcion>${escapar(linea.nombre)}</descripcion>`,
      `      <cantidad>${linea.cantidad}.000000</cantidad>`,
      `      <precioUnitario>${linea.unitario}</precioUnitario>`,
      '      <descuento>0.00</descuento>',
      `      <precioTotalSinImpuesto>${linea.subtotal}</precioTotalSinImpuesto>`,
      '    </detalle>',
    ]),
    '  </detalles>',
    '  <infoAdicional>',
    ...adicional.map(([nombre, valor]) => `    <campoAdicional nombre="${escapar(nombre)}">${escapar(valor)}</campoAdicional>`),
    '  </infoAdicional>',
    '</factura>',
  ].join('\n')

  const cabecera = '<?xml version="1.0" encoding="UTF-8"?>'
  const xml = opciones.autorizada
    ? [
        cabecera,
        '<autorizacion>',
        '  <estado>AUTORIZADO</estado>',
        `  <numeroAutorizacion>${claveAcceso}</numeroAutorizacion>`,
        `  <fechaAutorizacion>${anio}-${mes}-${dia}T10:00:00-05:00</fechaAutorizacion>`,
        '  <ambiente>PRUEBAS</ambiente>',
        `  <comprobante><![CDATA[${cabecera}\n${factura}]]></comprobante>`,
        '</autorizacion>',
      ].join('\n')
    : `${cabecera}\n${factura}`

  const enPdf = [...adicional]
  if (opciones.ordenEnPdf && !opciones.ordenEnInfoAdicional) enPdf.unshift(['Orden de pedido', opciones.ordenEnPdf])

  return {
    xml: Buffer.from(xml, 'utf8'),
    pdf: await pdfDeEjemplo({
      proveedor: opciones.proveedor,
      numeroFactura,
      claveAcceso,
      fechaTexto: `${dia}/${mes}/${anio}`,
      lineas,
      subtotal,
      iva: valorIva,
      total,
      ivaPorcentaje: iva,
      adicional: enPdf,
    }),
    numeroFactura,
    claveAcceso,
    subtotal,
    iva: valorIva,
    total,
    nombreBase: `Factura-${opciones.proveedor.ruc}-${numeroFactura}`,
  }
}
