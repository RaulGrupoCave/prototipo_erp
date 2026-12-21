import { describe, expect, it } from 'vitest'
import { baseSinIva, conciliar } from '../src/modules/facturas-proveedor/conciliacion.ts'
import { cantidadLegible, centavosConSigno, conSigno, dineroDeXml, seisDecimales } from '../src/modules/facturas-proveedor/decimales.ts'
import { digitoVerificador, facturaDeEjemplo } from '../src/modules/facturas-proveedor/ejemplo.ts'
import { ErrorDeFactura, leerFacturaXml } from '../src/modules/facturas-proveedor/factura-xml.ts'
import { buscarNumeroDeOrden, numerosDeOrdenEn } from '../src/modules/facturas-proveedor/numero-orden.ts'
import { textoDePdf } from '../src/modules/facturas-proveedor/pdf-texto.ts'

const ANDINA = { ruc: '1799900013001', nombre: 'Importadora Andina de Tecnología S.A. (ejemplo)' }
const FECHA = new Date('2026-12-20T15:00:00Z')

const ejemplo = (cambios: Partial<Parameters<typeof facturaDeEjemplo>[0]> = {}) =>
  facturaDeEjemplo({
    proveedor: ANDINA,
    lineas: [
      { sku: 'AUD-001', nombre: 'Audífonos inalámbricos Bluetooth', cantidad: 3, precioConIva: '24.00' },
      { sku: 'AUD-002', nombre: 'Audífonos con cable USB-C', cantidad: 3, precioConIva: '6.80' },
    ],
    secuencial: 123,
    fecha: FECHA,
    ordenEnInfoAdicional: 'OP-2026-000007',
    ...cambios,
  })

describe('Lector del XML de la factura electrónica (PLAN 9.3, D18)', () => {
  it('lee emisor, número, clave de acceso, fecha, totales, líneas e información adicional', async () => {
    const creada = await ejemplo()
    const leida = leerFacturaXml(creada.xml)

    expect(leida.emisor).toEqual({ ruc: ANDINA.ruc, razonSocial: ANDINA.nombre })
    expect(leida.numeroFactura).toBe('001-001-000000123')
    expect(leida.claveAcceso).toMatch(/^\d{49}$/)
    expect(leida.claveAcceso).toBe(creada.claveAcceso)
    expect(leida.fechaEmision).toBe('2026-12-20')
    // 3 × 24.00 + 3 × 6.80 = 92.40 con IVA; base por línea: 62.61 + 17.74 = 80.35.
    expect(leida.total).toBe('92.40')
    expect(leida.subtotal).toBe('80.35')
    expect(leida.iva).toBe('12.05')
    expect(leida.detalles).toEqual([
      { codigo: 'AUD-001', descripcion: 'Audífonos inalámbricos Bluetooth', cantidad: '3.000000', precioUnitario: '20.869565', descuento: '0.00', subtotal: '62.61' },
      { codigo: 'AUD-002', descripcion: 'Audífonos con cable USB-C', cantidad: '3.000000', precioUnitario: '5.913043', descuento: '0.00', subtotal: '17.74' },
    ])
    expect(leida.infoAdicional).toContainEqual({ nombre: 'Orden de pedido', valor: 'OP-2026-000007' })
  })

  it('lee igual el comprobante autorizado (la factura viene dentro de <autorizacion>)', async () => {
    const suelta = leerFacturaXml((await ejemplo()).xml)
    const autorizada = await ejemplo({ autorizada: true })
    expect(autorizada.xml.toString('utf8')).toContain('<autorizacion>')
    expect(leerFacturaXml(autorizada.xml)).toEqual(suelta)
  })

  it('conserva los ceros a la izquierda y acepta la marca de orden de bytes', async () => {
    const creada = await ejemplo({ proveedor: { ruc: '0999900038001', nombre: 'Accesorios del Pacífico S.A. (ejemplo)' }, secuencial: 7 })
    const leida = leerFacturaXml(Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), creada.xml]))
    expect(leida.emisor.ruc).toBe('0999900038001')
    expect(leida.numeroFactura).toBe('001-001-000000007')
  })

  it('una factura sin información adicional se lee con la lista vacía', async () => {
    const xml = (await ejemplo()).xml.toString('utf8').replace(/<infoAdicional>[\s\S]*<\/infoAdicional>/, '')
    expect(leerFacturaXml(Buffer.from(xml)).infoAdicional).toEqual([])
  })

  it.each([
    ['un archivo que no es XML', Buffer.from('%PDF-1.7 esto no es XML'), /no es un XML válido|no es una factura/],
    ['un XML que no es del SRI', Buffer.from('<pedido><numero>1</numero></pedido>'), /no es una factura electrónica/],
  ])('rechaza %s', (_caso, archivo, mensaje) => {
    expect(() => leerFacturaXml(archivo)).toThrow(ErrorDeFactura)
    expect(() => leerFacturaXml(archivo)).toThrow(mensaje)
  })

  it('rechaza otro tipo de comprobante (p. ej. una nota de crédito) y una factura sin líneas', async () => {
    const xml = (await ejemplo()).xml.toString('utf8')
    expect(() => leerFacturaXml(Buffer.from(xml.replace('<codDoc>01</codDoc>', '<codDoc>04</codDoc>')))).toThrow(/no una factura/)
    expect(() => leerFacturaXml(Buffer.from(xml.replace(/<detalle>[\s\S]*<\/detalle>/, '')))).toThrow(/no tiene líneas/)
    expect(() => leerFacturaXml(Buffer.from(xml.replace(/<claveAcceso>\d+/, '<claveAcceso>123')))).toThrow(/clave de acceso/)
    expect(() => leerFacturaXml(Buffer.from(xml.replace(/<importeTotal>[^<]+/, '<importeTotal>abc')))).toThrow(/importe total/)
  })

  it('la clave de acceso de ejemplo lleva su dígito verificador (módulo 11)', async () => {
    const { claveAcceso } = await ejemplo()
    expect(digitoVerificador(claveAcceso.slice(0, 48))).toBe(claveAcceso.slice(48))
    expect(claveAcceso.slice(0, 8)).toBe('20122026')
    expect(claveAcceso.slice(10, 23)).toBe(ANDINA.ruc)
  })
})

describe('Números del XML sin float', () => {
  it('redondea a centavos, completa a 6 decimales y muestra cantidades sin relleno', () => {
    expect(dineroDeXml('12.5')).toBe('12.50')
    expect(dineroDeXml('62.608695')).toBe('62.61')
    expect(dineroDeXml('0.005')).toBe('0.01')
    expect(seisDecimales('2.5')).toBe('2.500000')
    expect(cantidadLegible(3_000_000n)).toBe('3')
    expect(cantidadLegible(2_500_000n)).toBe('2.5')
    expect(cantidadLegible(250_000n)).toBe('0.25')
  })

  it('las diferencias llevan signo', () => {
    expect(conSigno(-4n)).toBe('-0.04')
    expect(conSigno(1250n)).toBe('12.50')
    expect(centavosConSigno('-0.04')).toBe(-4n)
    expect(centavosConSigno('12.50')).toBe(1250n)
  })
})

describe('N.º de orden de la factura (PLAN 9.4, D16)', () => {
  it('reconoce OP-AAAA-NNNNNN aunque venga con espacios, minúsculas o sin guiones', () => {
    expect(numerosDeOrdenEn('Pedido OP-2026-000012 entregado')).toEqual(['OP-2026-000012'])
    expect(numerosDeOrdenEn('ref: op 2026 000012.')).toEqual(['OP-2026-000012'])
    expect(numerosDeOrdenEn('OP2026000012')).toEqual(['OP-2026-000012'])
    expect(numerosDeOrdenEn('OP-2026-000012 y otra vez OP-2026-000012')).toEqual(['OP-2026-000012'])
    expect(numerosDeOrdenEn('OP-2026-000012, OP-2026-000013')).toEqual(['OP-2026-000012', 'OP-2026-000013'])
  })

  it('no confunde otros códigos con un número de orden', () => {
    expect(numerosDeOrdenEn('COT-2026-000012')).toEqual([])
    expect(numerosDeOrdenEn('TOP-2026-000012')).toEqual([])
    expect(numerosDeOrdenEn('OP-2026-0000123')).toEqual([])
    expect(numerosDeOrdenEn('OP-26-000012')).toEqual([])
    expect(numerosDeOrdenEn(null)).toEqual([])
  })

  it('busca primero en Información adicional, después en el PDF y al final en el asunto', async () => {
    const pdf = async () => 'Orden de pedido: OP-2026-000002'
    expect(
      await buscarNumeroDeOrden({ infoAdicional: [{ nombre: 'Orden', valor: 'OP-2026-000001' }], textoPdf: pdf, asunto: 'OP-2026-000003' }),
    ).toEqual({ numeros: ['OP-2026-000001'], fuente: 'INFO_ADICIONAL' })
    expect(await buscarNumeroDeOrden({ infoAdicional: [{ nombre: 'Nota', valor: 'gracias' }], textoPdf: pdf, asunto: 'OP-2026-000003' })).toEqual({
      numeros: ['OP-2026-000002'],
      fuente: 'PDF',
    })
    expect(await buscarNumeroDeOrden({ infoAdicional: [], textoPdf: async () => null, asunto: 'Factura OP-2026-000003' })).toEqual({
      numeros: ['OP-2026-000003'],
      fuente: 'ASUNTO',
    })
    expect(await buscarNumeroDeOrden({ infoAdicional: [], asunto: 'Factura del mes' })).toBeNull()
  })

  it('si el XML ya trae el número, el PDF ni se abre', async () => {
    let abierto = false
    await buscarNumeroDeOrden({
      infoAdicional: [{ nombre: 'OP', valor: 'OP-2026-000001' }],
      textoPdf: async () => {
        abierto = true
        return null
      },
    })
    expect(abierto).toBe(false)
  })

  it('el texto del PDF de ejemplo se puede leer y trae el número impreso', async () => {
    const { pdf } = await ejemplo({ ordenEnInfoAdicional: null, ordenEnPdf: 'OP-2026-000044' })
    const texto = await textoDePdf(pdf)
    expect(numerosDeOrdenEn(texto)).toEqual(['OP-2026-000044'])
    expect(texto).toContain('SIN VALIDEZ TRIBUTARIA')
    expect(await textoDePdf(Buffer.from('esto no es un PDF'))).toBeNull()
  })
})

describe('Conciliación contra los costos acordados (PLAN §1.8, D17, D31)', () => {
  const pedido = {
    total: '92.40',
    lineas: [
      { productoId: 1, sku: 'AUD-001', nombre: 'Audífonos inalámbricos', descripcion: null, imagenUrl: null, cantidad: 3, costoUnitario: '24.00', total: '72.00' },
      { productoId: 2, sku: 'AUD-002', nombre: 'Audífonos con cable', descripcion: null, imagenUrl: null, cantidad: 3, costoUnitario: '6.80', total: '20.40' },
    ],
  }
  const linea = (codigo: string | null, cantidad: string, subtotal: string, descripcion = 'x') => ({ codigo, descripcion, cantidad, subtotal })

  it('el costo con IVA se lleva a base sin IVA con redondeo por línea', () => {
    expect(baseSinIva('24.00', 3_000_000n, '15.00')).toBe(6261n) // 72.00 / 1.15 = 62.6087
    expect(baseSinIva('6.80', 3_000_000n, '15.00')).toBe(1774n) // 20.40 / 1.15 = 17.7391
    expect(baseSinIva('24.00', 500_000n, '15.00')).toBe(1043n) // media unidad
  })

  it('una factura igual a lo acordado coincide en el total y en cada producto', () => {
    const resultado = conciliar(pedido, [linea('AUD-001', '3.000000', '62.61'), linea('aud-002 ', '3', '17.74')], '92.40', '15.00')
    expect(resultado).toMatchObject({
      totalEsperado: '92.40',
      totalFacturado: '92.40',
      diferencia: '0.00',
      totalCoincide: true,
      coincide: true,
      requiereObservacion: false,
      productosConDiferencia: 0,
    })
    expect(resultado.productos.map((p) => p.estado)).toEqual(['COINCIDE', 'COINCIDE'])
    expect(resultado.porLinea).toEqual([
      { productoId: 1, costoEsperado: '62.61', diferencia: '0.00' },
      { productoId: 2, costoEsperado: '17.74', diferencia: '0.00' },
    ])
  })

  it('un precio mayor que el acordado aparece como diferencia de valor y en el total', () => {
    // AUD-001 facturado a 25.00 con IVA: 75.00 → base 65.22.
    const resultado = conciliar(pedido, [linea('AUD-001', '3', '65.22'), linea('AUD-002', '3', '17.74')], '95.40', '15.00')
    expect(resultado).toMatchObject({ diferencia: '3.00', totalCoincide: false, coincide: false, requiereObservacion: true })
    expect(resultado.productos[0]).toMatchObject({ estado: 'DIFERENCIA_VALOR', esperado: '62.61', facturado: '65.22', diferencia: '2.61' })
  })

  it('centavos de redondeo en una línea, con el total igual, no exigen observación', () => {
    const resultado = conciliar(pedido, [linea('AUD-001', '3', '62.61'), linea('AUD-002', '3', '17.73')], '92.40', '15.00')
    expect(resultado).toMatchObject({ totalCoincide: true, coincide: false, requiereObservacion: false, productosConDiferencia: 1 })
    expect(resultado.productos[1]).toMatchObject({ estado: 'DIFERENCIA_VALOR', diferencia: '-0.01' })
  })

  it('cantidad distinta, producto no pedido y producto sin facturar', () => {
    const resultado = conciliar(pedido, [linea('AUD-001', '2', '41.74'), linea('ZZZ-999', '1', '10.00', 'Producto ajeno')], '59.50', '15.00')
    expect(resultado.diferencia).toBe('-32.90')
    expect(resultado.requiereObservacion).toBe(true)
    expect(resultado.productos).toEqual([
      expect.objectContaining({ codigo: 'AUD-001', estado: 'DIFERENCIA_CANTIDAD', cantidadPedida: 3, cantidadFacturada: '2', diferencia: '-20.87' }),
      expect.objectContaining({ codigo: 'AUD-002', estado: 'NO_FACTURADO', cantidadFacturada: null, facturado: '0.00', diferencia: '-17.74' }),
      expect.objectContaining({ codigo: 'ZZZ-999', nombre: 'Producto ajeno', estado: 'NO_PEDIDO', cantidadPedida: null, esperado: '0.00', diferencia: '10.00' }),
    ])
    expect(resultado.porLinea[1]).toEqual({ productoId: null, costoEsperado: null, diferencia: null })
  })

  it('un mismo producto en dos líneas de la factura se suma antes de comparar', () => {
    const resultado = conciliar(pedido, [linea('AUD-001', '1', '20.87'), linea('AUD-001', '2', '41.74'), linea('AUD-002', '3', '17.74')], '92.40', '15.00')
    expect(resultado.productos[0]).toMatchObject({ estado: 'COINCIDE', cantidadFacturada: '3', facturado: '62.61' })
    expect(resultado.coincide).toBe(true)
  })

  it('las líneas sin código no se mezclan entre sí', () => {
    const resultado = conciliar(pedido, [linea(null, '1', '5.00', 'Flete'), linea(null, '1', '2.00', 'Embalaje')], '8.05', '15.00')
    expect(resultado.productos.filter((p) => p.estado === 'NO_PEDIDO').map((p) => p.nombre)).toEqual(['Flete', 'Embalaje'])
  })
})
