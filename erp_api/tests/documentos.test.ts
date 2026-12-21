import { readFileSync } from 'node:fs'
import path from 'node:path'
import { describe, expect, it } from 'vitest'
import { dineroLegible, porcentajeLegible } from '../src/comun/dinero.ts'
import { componerAsunto, componerCuerpo, PLANTILLAS_PROVISIONALES, type VariablesCorreo } from '../src/modules/correo/plantillas.ts'
import type { DatosOrden, ProductoDeOrden } from '../src/modules/documentos/documentos.repository.ts'
import { pdfOrdenCliente, pdfOrdenProveedor } from '../src/modules/documentos/orden-pdf.ts'
import { pedidosPorProveedor } from '../src/modules/documentos/pedidos-proveedor.ts'
import { leerPdf } from './ayudas-pdf.ts'

const textoDe = async (pdf: Buffer) => (await leerPdf(pdf)).texto

// ── Una orden de ejemplo, armada a mano (no toca la base de datos) ───────────
const ANDINA = { id: 1, ruc: '1799900013001', nombre: 'Importadora Andina (ejemplo)', email: 'pedidos@andina.proveedor.test' }
const PACIFICO = { id: 3, ruc: '0999900038001', nombre: 'Accesorios del Pacifico (ejemplo)', email: 'pedidos@pacifico.proveedor.test' }

const producto = (
  productoId: number,
  sku: string,
  nombre: string,
  cantidad: number,
  precioUnitario: string,
  costoUnitario: string,
  proveedor: ProductoDeOrden['proveedor'],
): ProductoDeOrden => ({ productoId, sku, nombre, descripcion: `Detalle de ${sku}`, imagenUrl: null, cantidad, precioUnitario, costoUnitario, proveedor })

const AUDIFONOS = (cantidad: number) => producto(1, 'AUD-001', 'Audifonos inalambricos Bluetooth', cantidad, '39.90', '24.00', ANDINA)
const CABLE = (cantidad: number) => producto(11, 'CAB-001', 'Cable USB-C a USB-C 1 m', cantidad, '6.90', '3.10', PACIFICO)
const HUB = (cantidad: number) => producto(15, 'HUB-001', 'Hub USB-C 6 en 1', cantidad, '39.90', '25.50', PACIFICO)

/**
 * 2 audífonos sueltos + 1 cable suelto + 3 Posi Box iguales (cada una: 1 audífono, 2 cables, 1 hub)
 * con 10 % de descuento. Los importes son los que calcularía la API.
 */
const ORDEN: DatosOrden = {
  id: 7,
  numero: 'OP-2026-000007',
  fecha: new Date('2026-12-18T15:30:00Z'),
  cotizacionNumero: 'COT-2026-000012',
  observacion: 'Entregar en horario de oficina',
  condiciones: { vigenciaDias: 15, formaPago: 'CREDITO', creditoMeses: 24, medioPago: 'TRANSFERENCIA', plazoEntrega: '5 días laborables' },
  descuentoPorcentaje: '10.00',
  ivaPorcentaje: '15.00',
  totales: { totalProductos: '356.70', descuentoTotal: '35.67', baseImponible: '279.15', ivaTotal: '41.88', totalPagar: '321.03' },
  cliente: {
    tipoIdentificacion: 'RUC',
    identificacion: '1799900056001',
    nombre: 'Comercial Los Andes S.A. (ejemplo)',
    contacto: 'Andrade Luna Carla',
    direccion: 'Av. Inventada 100 y Calle Uno',
    ciudad: 'Quito',
    email: 'compras@losandes.cliente.test',
    telefono: '0220000101',
  },
  vendedor: { id: 2, nombre: 'Vendedor Uno de ejemplo', email: 'vendedor1@positronics.test', telefono: '0990000001' },
  items: [
    { ...AUDIFONOS(2), totalLinea: '79.80', descuentoLinea: '7.98' },
    { ...CABLE(1), totalLinea: '6.90', descuentoLinea: '0.69' },
  ],
  boxes: [
    {
      tipo: 'PERSONALIZADA',
      nombre: 'Posi Box Viajero',
      cantidad: 3,
      precioUnitario: '90.00',
      totalLinea: '270.00',
      descuentoLinea: '27.00',
      items: [AUDIFONOS(1), CABLE(2), HUB(1)],
    },
  ],
  archivoPdfId: null,
  documentosDeProveedor: [],
}

describe('Productos de la orden por proveedor (D26, PLAN §1.8)', () => {
  const pedidos = pedidosPorProveedor(ORDEN)

  it('cada proveedor recibe solo sus productos', () => {
    expect(pedidos.map((p) => p.proveedor.ruc)).toEqual([ANDINA.ruc, PACIFICO.ruc])
    expect(pedidos[0]?.lineas.map((l) => l.sku)).toEqual(['AUD-001'])
    expect(pedidos[1]?.lineas.map((l) => l.sku)).toEqual(['CAB-001', 'HUB-001'])
  })

  it('la cantidad suma lo suelto y lo que va dentro de las Posi Box × N.º de boxes', () => {
    // Audífonos: 2 sueltos + 1 por box × 3 boxes.
    expect(pedidos[0]?.lineas[0]).toMatchObject({ cantidad: 5, costoUnitario: '24.00', total: '120.00' })
    // Cables: 1 suelto + 2 por box × 3 boxes. Hub: 1 por box × 3 boxes.
    expect(pedidos[1]?.lineas).toMatchObject([
      { sku: 'CAB-001', cantidad: 7, costoUnitario: '3.10', total: '21.70' },
      { sku: 'HUB-001', cantidad: 3, costoUnitario: '25.50', total: '76.50' },
    ])
  })

  it('el total de cada proveedor es Σ costo acordado × cantidad, con IVA', () => {
    expect(pedidos.map((p) => p.total)).toEqual(['120.00', '98.20'])
  })

  it('en el pedido del proveedor no viaja ningún precio de venta', () => {
    expect(JSON.stringify(pedidos)).not.toContain('39.90')
    expect(JSON.stringify(pedidos)).not.toContain('precioUnitario')
  })

  it('una orden sin productos no tiene pedidos', () => {
    expect(pedidosPorProveedor({ items: [], boxes: [] })).toEqual([])
  })
})

describe('PDF de la orden para el cliente y el vendedor (5.1, D12)', () => {
  it('trae número, cliente, vendedor, líneas, cada Posi Box con su contenido, descuento, IVA y totales', async () => {
    const pdf = await pdfOrdenCliente(ORDEN)
    expect(pdf.subarray(0, 5).toString('latin1')).toBe('%PDF-')
    const texto = await textoDe(pdf)

    for (const esperado of [
      'OP-2026-000007',
      'COT-2026-000012',
      'Comercial Los Andes S.A. (ejemplo)',
      '1799900056001',
      'compras@losandes.cliente.test',
      'Vendedor Uno de ejemplo',
      '18/12/2026',
      // Lo mismo que la proforma: contacto, descripción y condiciones comerciales.
      'ORDEN DE PEDIDO',
      'Andrade Luna Carla',
      '0990000001',
      'Detalle de AUD-001',
      'Condiciones comerciales',
      'Crédito (meses) 24',
      'Transferencia',
      '5 días laborables',
      'Audifonos inalambricos Bluetooth',
      'Posi Box Viajero',
      '2 × Cable USB-C a USB-C 1 m (CAB-001)',
      '1 × Hub USB-C 6 en 1 (HUB-001)',
      '$39,90', // precio de venta
      '$90,00', // precio de la box completa
      '$270,00',
      'Descuento (10 %)',
      '- $35,67',
      'Base imponible',
      '$279,15',
      'IVA 15 %',
      '$41,88',
      'TOTAL CON IVA',
      '$321,03',
      'Entregar en horario de oficina',
    ]) {
      expect(texto, esperado).toContain(esperado)
    }
  })

  it('no muestra el costo acordado con el proveedor ni quién es el proveedor', async () => {
    const texto = await textoDe(await pdfOrdenCliente(ORDEN))
    for (const prohibido of ['$24,00', '$3,10', '$25,50', 'Precio acordado', ANDINA.nombre, PACIFICO.ruc]) {
      expect(texto, prohibido).not.toContain(prohibido)
    }
  })

  it('lleva la imagen del producto si se pudo descargar', async () => {
    const url = 'https://catalogo.invalid/aud.png'
    const conUrl: DatosOrden = { ...ORDEN, items: ORDEN.items.map((item) => ({ ...item, imagenUrl: url })) }
    const imagenes = (pdf: Buffer) => pdf.toString('latin1').match(/\/Subtype \/Image/g)?.length ?? 0
    const logo = readFileSync(path.join(import.meta.dirname, '../src/modules/documentos/recursos/logo-posi.png'))
    const sin = imagenes(await pdfOrdenCliente(conUrl, new Map([[url, null]])))
    expect(imagenes(await pdfOrdenCliente(conUrl, new Map([[url, logo]])))).toBeGreaterThan(sin)
  })

  it('volver a generarlo da exactamente el mismo archivo', async () => {
    expect((await pdfOrdenCliente(ORDEN)).equals(await pdfOrdenCliente(ORDEN))).toBe(true)
  })

  it('una orden larga continúa en otra página sin perder líneas', async () => {
    const muchas: DatosOrden = {
      ...ORDEN,
      boxes: [],
      items: Array.from({ length: 70 }, (_, i) => ({
        ...producto(100 + i, `PRD-${String(i).padStart(3, '0')}`, `Producto de prueba ${i}`, 1, '10.00', '5.00', ANDINA),
        totalLinea: '10.00',
        descuentoLinea: '1.00',
      })),
    }
    const pdf = await pdfOrdenCliente(muchas)
    const { texto, paginas } = await leerPdf(pdf)
    expect(paginas).toBeGreaterThan(1)
    for (const item of muchas.items) expect(texto, item.sku).toContain(item.sku)
    expect(texto).toContain('TOTAL CON IVA')
  })
})

describe('PDF de la orden para un proveedor (5.1, D26, D27)', () => {
  const [andina, pacifico] = pedidosPorProveedor(ORDEN)
  if (!andina || !pacifico) throw new Error('La orden de ejemplo debe tener dos proveedores')

  it('trae el número de orden, sus productos con la cantidad total y el precio acordado', async () => {
    const texto = await textoDe(await pdfOrdenProveedor(ORDEN, pacifico))
    for (const esperado of [
      'OP-2026-000007',
      PACIFICO.nombre,
      PACIFICO.ruc,
      'CAB-001',
      'Cable USB-C a USB-C 1 m',
      '7 $3,10 $21,70', // 1 suelto + 2 × 3 boxes
      'HUB-001',
      '$25,50',
      '$76,50',
      'TOTAL ACORDADO',
      '$98,20',
      'Precio acordado',
    ]) {
      expect(texto, esperado).toContain(esperado)
    }
    // Le pide citar el número de orden en su factura: de ahí lo leerá el ERP (D16).
    expect(texto).toMatch(/número de orden OP-2026-000007 en el campo .Información adicional/)
  })

  it('no trae precios de venta, descuento del cliente, datos del cliente ni productos de otro proveedor', async () => {
    const texto = await textoDe(await pdfOrdenProveedor(ORDEN, pacifico))
    for (const prohibido of [
      '$39,90', // precio de venta del hub
      '$6,90', // precio de venta del cable
      '$90,00', // precio de la Posi Box
      'Descuento',
      '$321,03', // total de la orden
      'Comercial Los Andes',
      'compras@losandes.cliente.test',
      'Posi Box',
      'Crédito', // ni las condiciones acordadas con el cliente
      'AUD-001',
      ANDINA.nombre,
    ]) {
      expect(texto, prohibido).not.toContain(prohibido)
    }
  })

  it('cada proveedor recibe un PDF distinto', async () => {
    const [pdfAndina, pdfPacifico] = await Promise.all([pdfOrdenProveedor(ORDEN, andina), pdfOrdenProveedor(ORDEN, pacifico)])
    expect(pdfAndina.equals(pdfPacifico)).toBe(false)
    expect(await textoDe(pdfAndina)).toContain('$120,00')
    expect(await textoDe(pdfAndina)).not.toContain('CAB-001')
  })
})

describe('Formato de importes para PDF y correos', () => {
  it('el dinero se escribe como en pantalla, sin pasar por float', () => {
    expect(dineroLegible('39.90')).toBe('$39,90')
    expect(dineroLegible('0.00')).toBe('$0,00')
    expect(dineroLegible('1234.5')).toBe('$1.234,50')
    expect(dineroLegible('9999999999.99')).toBe('$9.999.999.999,99')
  })

  it('los porcentajes no arrastran ceros de más', () => {
    expect(porcentajeLegible('10.00')).toBe('10 %')
    expect(porcentajeLegible('12.50')).toBe('12,5 %')
    expect(porcentajeLegible('0.00')).toBe('0 %')
    expect(porcentajeLegible('100')).toBe('100 %')
  })
})

describe('Plantillas de correo provisionales (5.4)', () => {
  const variables: VariablesCorreo = {
    numeroOrden: 'OP-2026-000007',
    clienteNombre: 'Ferretería <Hnos.> & Cía.',
    vendedorNombre: 'Vendedor Uno',
    totalPagar: '$321,03',
    proveedorNombre: 'Importadora Andina',
    bodegaNombre: '',
    encargadoNombre: '',
  }

  it('hay una plantilla para cada tipo de correo', () => {
    expect(Object.keys(PLANTILLAS_PROVISIONALES).sort()).toEqual(['AVISO_BODEGA', 'ORDEN_CLIENTE', 'ORDEN_PROVEEDOR', 'ORDEN_VENDEDOR'])
  })

  it('reemplaza las variables y escapa los datos en el HTML', () => {
    const { html, texto } = componerCuerpo(PLANTILLAS_PROVISIONALES.ORDEN_CLIENTE, variables)
    expect(html).toContain('Ferretería &lt;Hnos.&gt; &amp; Cía.')
    expect(html).toContain('<strong>OP-2026-000007</strong>')
    expect(html).not.toContain('{{')
    // La versión en texto plano lleva los datos tal cual y ninguna etiqueta.
    expect(texto).toContain('Estimado/a Ferretería <Hnos.> & Cía.:')
    expect(texto).toContain('$321,03')
    expect(texto).not.toMatch(/<\/?(p|strong|br)>/)
  })

  it('el asunto es un solo renglón, aunque un dato traiga saltos de línea', () => {
    const asunto = componerAsunto(PLANTILLAS_PROVISIONALES.ORDEN_VENDEDOR, { ...variables, clienteNombre: 'Cliente\r\nBcc: otro@prueba.test' })
    expect(asunto).toBe('Respaldo de la orden de pedido OP-2026-000007 - Cliente Bcc: otro@prueba.test')
  })

  it('una variable desconocida queda vacía en vez de romper el correo', () => {
    const { html } = componerCuerpo({ asunto: '', cuerpoHtml: '<p>Hola {{ noExiste }}{{numeroOrden}}</p>' }, variables)
    expect(html).toBe('<p>Hola OP-2026-000007</p>')
  })

  it('al proveedor se le pide citar el número de orden en su factura (D16)', () => {
    const { texto } = componerCuerpo(PLANTILLAS_PROVISIONALES.ORDEN_PROVEEDOR, variables)
    expect(texto).toContain('Estimados Importadora Andina:')
    expect(texto).toContain('número de orden OP-2026-000007 en el campo «Información adicional»')
  })
})
