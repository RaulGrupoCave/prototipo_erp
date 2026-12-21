import { dineroLegible as dinero } from '../../comun/dinero.ts'
import type { Totales } from '../cotizaciones/calculo.ts'
import { type Condiciones, validaHasta } from '../cotizaciones/condiciones.ts'
import { crearHoja, desgloseDeVenta, formatoFecha, type LineaDocumento, POR_CONFIRMAR, renglonesDeCondiciones } from './formato-pdf.ts'

export interface DatosProforma {
  numero: string
  fecha: Date
  cliente: {
    nombre: string
    identificacion: string
    contacto: string | null
    email: string
    telefono: string | null
    direccion: string | null
    ciudad: string | null
  }
  vendedor: { nombre: string; email: string; telefono: string | null }
  condiciones: Condiciones
  observacion: string | null
  descuentoPorcentaje: string
  ivaPorcentaje: string
  totales: Totales
  lineas: LineaDocumento[]
}

/** Proforma: el PDF de una cotización, con el formato común de `formato-pdf.ts`. */
export async function pdfProforma(proforma: DatosProforma): Promise<Buffer> {
  const { cliente, vendedor, condiciones, totales } = proforma
  const hasta = validaHasta(proforma.fecha, condiciones.vigenciaDias)

  const hoja = crearHoja({ titulo: 'PROFORMA', nombre: `Proforma ${proforma.numero}`, fecha: proforma.fecha })
  hoja.datos([
    { izquierda: ['Cliente / Empresa', cliente.nombre], derecha: ['Referencia', proforma.numero] },
    { izquierda: ['RUC / Cédula', cliente.identificacion], derecha: ['Fecha de emisión', formatoFecha(proforma.fecha)] },
    {
      izquierda: ['Contacto', cliente.contacto ?? '—'],
      derecha: ['Vigencia (días)', condiciones.vigenciaDias?.toString() ?? POR_CONFIRMAR],
    },
    {
      izquierda: ['Correo electrónico', cliente.email],
      derecha: ['Válida hasta', hasta ? formatoFecha(hasta) : POR_CONFIRMAR],
      derechaCalculada: true,
    },
    { izquierda: ['Teléfono', cliente.telefono ?? '—'], derecha: ['Nombre del vendedor', vendedor.nombre] },
    { izquierda: ['Dirección', cliente.direccion ?? '—'], derecha: ['Correo del vendedor', vendedor.email] },
    { izquierda: ['Ciudad', cliente.ciudad ?? '—'], derecha: ['Teléfono del vendedor', vendedor.telefono ?? POR_CONFIRMAR] },
  ])
  hoja.productos(proforma.lineas)
  hoja.cierre({
    desglose: desgloseDeVenta(totales, proforma.descuentoPorcentaje, proforma.ivaPorcentaje),
    titulo: 'Condiciones comerciales',
    total: ['TOTAL CON IVA', dinero(totales.totalPagar)],
    renglones: renglonesDeCondiciones(condiciones, proforma.observacion, proforma.ivaPorcentaje),
    nota: 'Valores en USD con IVA incluido. Imágenes de referencia. Proforma, no válida como factura.',
  })
  return hoja.terminar()
}
