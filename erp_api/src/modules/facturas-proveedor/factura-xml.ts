import { XMLParser } from 'fast-xml-parser'
import { aCentavos, aTexto } from '../../comun/dinero.ts'
import { dineroDeXml, esDecimalDeXml, seisDecimales } from './decimales.ts'

/**
 * Lector del XML de una factura electrónica del SRI (PLAN §1.8 y 9.3, D18). De aquí salen
 * todos los valores de la factura; el PDF (RIDE) es solo el respaldo visual.
 *
 * Acepta las dos formas en que llega el archivo: la factura sola (`<factura>`) o el
 * comprobante autorizado (`<autorizacion>` con la factura dentro de `<comprobante>`).
 */

/** El archivo no es una factura electrónica que se pueda leer. El mensaje es para el usuario. */
export class ErrorDeFactura extends Error {
  constructor(mensaje: string) {
    super(mensaje)
    this.name = 'ErrorDeFactura'
  }
}

export interface CampoAdicional {
  nombre: string
  valor: string
}

export interface DetalleLeido {
  /** `codigoPrincipal` del XML; se compara con el SKU. */
  codigo: string | null
  descripcion: string
  /** Hasta 6 decimales, como texto. */
  cantidad: string
  /** Precio unitario SIN impuestos (hasta 6 decimales). */
  precioUnitario: string
  descuento: string
  /** `precioTotalSinImpuesto`: lo que suma la línea, sin impuestos y ya con su descuento. */
  subtotal: string
}

export interface FacturaLeida {
  emisor: { ruc: string; razonSocial: string }
  /** establecimiento-punto de emisión-secuencial: `001-001-000000123`. */
  numeroFactura: string
  /** 49 dígitos. */
  claveAcceso: string
  /** `AAAA-MM-DD`. */
  fechaEmision: string
  /** `totalSinImpuestos`. */
  subtotal: string
  /** Suma del IVA de `totalConImpuestos`. */
  iva: string
  /** `importeTotal`, con impuestos. */
  total: string
  detalles: DetalleLeido[]
  /** Campos de "Información adicional", tal como vinieron: ahí se busca el N.º de orden (D16). */
  infoAdicional: CampoAdicional[]
}

/** Código de documento del SRI para una factura. */
const COD_FACTURA = '01'
/** Código del IVA dentro de los impuestos del comprobante. */
const COD_IVA = '2'

type Nodo = Record<string, unknown>

const lector = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  // Todo se lee como texto: un RUC o un secuencial no deben perder sus ceros a la izquierda.
  parseTagValue: false,
  parseAttributeValue: false,
  trimValues: true,
  isArray: (nombre) => ['detalle', 'campoAdicional', 'totalImpuesto'].includes(nombre),
})

const esNodo = (valor: unknown): valor is Nodo => typeof valor === 'object' && valor !== null && !Array.isArray(valor)

/** Texto de un elemento hijo; `''` si no existe. Un elemento con atributos trae su texto en `#text`. */
function texto(nodo: Nodo | undefined, clave: string): string {
  const valor = nodo?.[clave]
  if (typeof valor === 'string') return valor.trim()
  if (esNodo(valor) && typeof valor['#text'] === 'string') return valor['#text'].trim()
  return ''
}

function hijo(nodo: Nodo | undefined, clave: string): Nodo | undefined {
  const valor = nodo?.[clave]
  return esNodo(valor) ? valor : undefined
}

function lista(nodo: Nodo | undefined, clave: string): Nodo[] {
  const valor = nodo?.[clave]
  return Array.isArray(valor) ? valor.filter(esNodo) : []
}

/** Busca un elemento por nombre en cualquier nivel (la autorización puede venir envuelta en otros). */
function buscar(nodo: unknown, clave: string, nivel = 0): unknown {
  if (!esNodo(nodo) || nivel > 6) return undefined
  if (clave in nodo) return nodo[clave]
  for (const valor of Object.values(nodo)) {
    const encontrado = buscar(Array.isArray(valor) ? valor[0] : valor, clave, nivel + 1)
    if (encontrado !== undefined) return encontrado
  }
  return undefined
}

function analizar(contenido: string): Nodo {
  try {
    const resultado: unknown = lector.parse(contenido)
    if (esNodo(resultado)) return resultado
  } catch {
    // Se informa abajo con un mensaje para el usuario.
  }
  throw new ErrorDeFactura('El archivo no es un XML válido')
}

/** El elemento `<factura>`, venga solo o dentro de una autorización del SRI. */
function nodoFactura(xml: string): Nodo {
  const raiz = analizar(xml)
  const directa = buscar(raiz, 'factura')
  if (esNodo(directa)) return directa

  const comprobante = buscar(raiz, 'comprobante')
  const interno = typeof comprobante === 'string' ? comprobante : esNodo(comprobante) ? texto({ c: comprobante }, 'c') : ''
  if (interno !== '') {
    const factura = buscar(analizar(interno), 'factura')
    if (esNodo(factura)) return factura
    throw new ErrorDeFactura('El XML es un comprobante electrónico, pero no una factura')
  }
  throw new ErrorDeFactura('El XML no es una factura electrónica del SRI')
}

function digitos(valor: string, cuantos: number, que: string): string {
  if (!new RegExp(`^\\d{${cuantos}}$`).test(valor)) throw new ErrorDeFactura(`El XML no trae ${que} válido`)
  return valor
}

function importe(valor: string, que: string): string {
  if (!esDecimalDeXml(valor)) throw new ErrorDeFactura(`El XML no trae ${que} válido`)
  return dineroDeXml(valor)
}

/** `dd/mm/aaaa` → `aaaa-mm-dd`. */
function fecha(valor: string): string {
  const partes = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(valor)
  if (partes) {
    const [, dia = '', mes = '', anio = ''] = partes
    const real = new Date(Date.UTC(Number(anio), Number(mes) - 1, Number(dia)))
    if (real.getUTCMonth() === Number(mes) - 1 && real.getUTCDate() === Number(dia)) return `${anio}-${mes}-${dia}`
  }
  throw new ErrorDeFactura('El XML no trae una fecha de emisión válida')
}

/** Lee la factura. Lanza `ErrorDeFactura` con el motivo si el archivo no sirve. */
export function leerFacturaXml(archivo: Buffer): FacturaLeida {
  // Sin la marca de orden de bytes que algunos sistemas ponen al inicio.
  const factura = nodoFactura(archivo.toString('utf8').replace(/^\uFEFF/, ''))
  const tributaria = hijo(factura, 'infoTributaria')
  const info = hijo(factura, 'infoFactura')
  if (!tributaria || !info) throw new ErrorDeFactura('El XML no es una factura electrónica del SRI')

  const codDoc = texto(tributaria, 'codDoc')
  if (codDoc !== '' && codDoc !== COD_FACTURA) {
    throw new ErrorDeFactura('El XML es un comprobante electrónico, pero no una factura')
  }

  const ruc = digitos(texto(tributaria, 'ruc'), 13, 'el RUC del emisor')
  const claveAcceso = digitos(texto(tributaria, 'claveAcceso'), 49, 'una clave de acceso')
  const numeroFactura = [
    digitos(texto(tributaria, 'estab'), 3, 'un número de factura'),
    digitos(texto(tributaria, 'ptoEmi'), 3, 'un número de factura'),
    digitos(texto(tributaria, 'secuencial'), 9, 'un número de factura'),
  ].join('-')

  const detalles = lista(hijo(factura, 'detalles'), 'detalle').map((detalle, indice): DetalleLeido => {
    const linea = `la línea ${indice + 1}`
    const cantidad = texto(detalle, 'cantidad')
    const precio = texto(detalle, 'precioUnitario')
    if (!esDecimalDeXml(cantidad) || !esDecimalDeXml(precio)) {
      throw new ErrorDeFactura(`El XML no trae cantidad y precio válidos en ${linea}`)
    }
    return {
      codigo: texto(detalle, 'codigoPrincipal') || null,
      descripcion: texto(detalle, 'descripcion') || '(sin descripción)',
      cantidad: seisDecimales(cantidad),
      precioUnitario: seisDecimales(precio),
      descuento: importe(texto(detalle, 'descuento') || '0', `un descuento en ${linea}`),
      subtotal: importe(texto(detalle, 'precioTotalSinImpuesto'), `un total en ${linea}`),
    }
  })
  if (detalles.length === 0) throw new ErrorDeFactura('La factura del XML no tiene líneas de detalle')

  const iva = lista(hijo(info, 'totalConImpuestos'), 'totalImpuesto')
    .filter((impuesto) => texto(impuesto, 'codigo') === COD_IVA)
    .reduce((suma, impuesto) => suma + aCentavos(importe(texto(impuesto, 'valor'), 'un IVA')), 0n)

  return {
    emisor: { ruc, razonSocial: texto(tributaria, 'razonSocial') || ruc },
    numeroFactura,
    claveAcceso,
    fechaEmision: fecha(texto(info, 'fechaEmision')),
    subtotal: importe(texto(info, 'totalSinImpuestos'), 'un total sin impuestos'),
    iva: aTexto(iva),
    total: importe(texto(info, 'importeTotal'), 'un importe total'),
    detalles,
    infoAdicional: lista(hijo(factura, 'infoAdicional'), 'campoAdicional')
      .map((campo) => ({ nombre: texto(campo, '@_nombre'), valor: texto({ campo }, 'campo') }))
      .filter((campo) => campo.nombre !== '' || campo.valor !== ''),
  }
}
