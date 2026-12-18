import { describe, expect, it } from 'vitest'
import { aCentavos, aTexto, dividirRedondeando, esDecimalValido, normalizarDecimal } from '../src/comun/dinero.ts'
import { calcularLinea, sumarImportes, sumarLineas } from '../src/modules/cotizaciones/calculo.ts'

describe('Dinero sin float', () => {
  it('convierte entre texto y centavos sin perder precisión', () => {
    expect(aCentavos('12.5')).toBe(1250n)
    expect(aCentavos('0.07')).toBe(7n)
    expect(aCentavos('9999999999.99')).toBe(999999999999n)
    expect(aTexto(1250n)).toBe('12.50')
    expect(aTexto(7n)).toBe('0.07')
    expect(aTexto(0n)).toBe('0.00')
    expect(normalizarDecimal('15')).toBe('15.00')
  })

  it('solo acepta importes sin signo y con hasta 2 decimales', () => {
    for (const valido of ['0', '15', '12.5', '12.50', '0.01']) expect(esDecimalValido(valido), valido).toBe(true)
    for (const invalido of ['', '-1', '1.234', '1,50', '1e3', 'abc', ' 1', '.5', '12345678901']) {
      expect(esDecimalValido(invalido), invalido).toBe(false)
    }
    expect(() => aCentavos('1.234')).toThrow()
  })

  it('redondea la mitad hacia arriba, como round() de PostgreSQL', () => {
    expect(dividirRedondeando(5n, 10n)).toBe(1n) // 0.5 → 1
    expect(dividirRedondeando(4n, 10n)).toBe(0n) // 0.4 → 0
    expect(dividirRedondeando(15n, 10n)).toBe(2n) // 1.5 → 2
    expect(dividirRedondeando(149n, 100n)).toBe(1n) // 1.49 → 1
  })
})

describe('Cálculo por línea (PLAN §1.5: D4, D5, D24)', () => {
  it('precio con IVA incluido: 100.00 al 15 % → base 86.96 + IVA 13.04', () => {
    expect(calcularLinea('100.00', 1, '0.00', '15.00')).toEqual({
      totalLinea: '100.00',
      descuentoLinea: '0.00',
      baseLinea: '86.96',
      ivaLinea: '13.04',
    })
  })

  it('multiplica por la cantidad y aplica el descuento en % antes de separar el IVA', () => {
    // 39.90 × 2 = 79.80 · 10 % = 7.98 · neto 71.82 · base 71.82 / 1.15 = 62.452… → 62.45 · IVA 9.37
    expect(calcularLinea('39.90', 2, '10.00', '15.00')).toEqual({
      totalLinea: '79.80',
      descuentoLinea: '7.98',
      baseLinea: '62.45',
      ivaLinea: '9.37',
    })
  })

  it('redondea el descuento a 2 decimales (la mitad sube)', () => {
    // 0.25 × 10 % = 0.025 → 0.03
    expect(calcularLinea('0.25', 1, '10.00', '15.00').descuentoLinea).toBe('0.03')
    // 33.33 × 12.5 % = 4.16625 → 4.17
    expect(calcularLinea('33.33', 1, '12.50', '15.00').descuentoLinea).toBe('4.17')
  })

  it('descuento sin límite: 100 % deja la línea en cero; 0 % no descuenta', () => {
    expect(calcularLinea('49.90', 3, '100.00', '15.00')).toEqual({
      totalLinea: '149.70',
      descuentoLinea: '149.70',
      baseLinea: '0.00',
      ivaLinea: '0.00',
    })
    expect(calcularLinea('49.90', 3, '0', '15').descuentoLinea).toBe('0.00')
  })

  it('en toda línea base + IVA = total − descuento (lo que exige la base de datos)', () => {
    for (const precio of ['0.01', '0.99', '6.90', '14.90', '39.90', '485.99', '9999.99']) {
      for (const cantidad of [1, 2, 3, 7, 250]) {
        for (const descuento of ['0', '5', '7.5', '10', '33.33', '99.99', '100']) {
          const linea = calcularLinea(precio, cantidad, descuento, '15')
          const neto = aCentavos(linea.totalLinea) - aCentavos(linea.descuentoLinea)
          expect(aCentavos(linea.baseLinea) + aCentavos(linea.ivaLinea), `${precio} × ${cantidad} − ${descuento} %`).toBe(neto)
          expect(aCentavos(linea.totalLinea)).toBe(aCentavos(precio) * BigInt(cantidad))
        }
      }
    }
  })

  it('usa el IVA que se le indique (es un parámetro)', () => {
    expect(calcularLinea('112.00', 1, '0', '12')).toMatchObject({ baseLinea: '100.00', ivaLinea: '12.00' })
    expect(calcularLinea('100.00', 1, '0', '0')).toMatchObject({ baseLinea: '100.00', ivaLinea: '0.00' })
  })

  it('rechaza cantidades que no sean enteros positivos', () => {
    expect(() => calcularLinea('10.00', 0, '0', '15')).toThrow()
    expect(() => calcularLinea('10.00', 1.5, '0', '15')).toThrow()
  })
})

describe('Totales del documento = suma de las líneas (D24)', () => {
  it('suma línea a línea en vez de recalcular sobre el total', () => {
    // Tres líneas de 0.10: cada una tiene base 0.09 e IVA 0.01. Sobre el total (0.30) la
    // base sería 0.26; con redondeo por línea es 0.27.
    const lineas = [1, 2, 3].map(() => calcularLinea('0.10', 1, '0', '15'))
    expect(sumarLineas(lineas)).toEqual({
      totalProductos: '0.30',
      descuentoTotal: '0.00',
      baseImponible: '0.27',
      ivaTotal: '0.03',
      totalPagar: '0.30',
    })
  })

  it('el mismo % en todas las líneas: total a pagar = productos − descuento = base + IVA', () => {
    const totales = sumarLineas([calcularLinea('39.90', 2, '10', '15'), calcularLinea('6.90', 3, '10', '15')])
    expect(totales).toEqual({
      totalProductos: '100.50',
      descuentoTotal: '10.05',
      baseImponible: '78.65',
      ivaTotal: '11.80',
      totalPagar: '90.45',
    })
  })

  it('una cotización sin líneas suma cero', () => {
    expect(sumarLineas([]).totalPagar).toBe('0.00')
  })

  it('sumarImportes: Σ importe × cantidad (referencia de una box, costo de un proveedor)', () => {
    expect(
      sumarImportes([
        { importe: '14.90', cantidad: 1 },
        { importe: '6.90', cantidad: 2 },
        { importe: '27.50', cantidad: 1 },
      ]),
    ).toBe('56.20')
    expect(sumarImportes([])).toBe('0.00')
  })
})
