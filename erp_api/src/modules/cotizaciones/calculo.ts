import { aCentavos, aTexto, dividirRedondeando } from '../../comun/dinero.ts'

/**
 * Reglas de cálculo de PLAN §1.5: precios con IVA incluido, descuento en % por línea
 * y redondeo del IVA por línea (D4, D5, D24). Una "línea" es un producto individual o
 * una Posi Box completa. Todo en centavos enteros; nada pasa por float.
 */

export interface ImportesLinea {
  /** precio_unitario × cantidad. */
  totalLinea: string
  /** redondear(total_linea × descuento % / 100, 2). */
  descuentoLinea: string
  /** redondear((total_linea − descuento_linea) / (1 + IVA), 2). */
  baseLinea: string
  /** (total_linea − descuento_linea) − base_linea. */
  ivaLinea: string
}

export interface Totales {
  totalProductos: string
  descuentoTotal: string
  baseImponible: string
  ivaTotal: string
  totalPagar: string
}

export function calcularLinea(
  precioUnitario: string,
  cantidad: number,
  descuentoPorcentaje: string,
  ivaPorcentaje: string,
): ImportesLinea {
  if (!Number.isInteger(cantidad) || cantidad <= 0) throw new Error(`Cantidad no válida: ${cantidad}`)

  const total = aCentavos(precioUnitario) * BigInt(cantidad)
  // Los porcentajes están en centésimas: 10.00 % = 1000; 100 % = 10000.
  const descuento = dividirRedondeando(total * aCentavos(descuentoPorcentaje), 10_000n)
  const neto = total - descuento
  const base = dividirRedondeando(neto * 10_000n, 10_000n + aCentavos(ivaPorcentaje))

  return {
    totalLinea: aTexto(total),
    descuentoLinea: aTexto(descuento),
    baseLinea: aTexto(base),
    ivaLinea: aTexto(neto - base),
  }
}

/** Los totales del documento son la SUMA de sus líneas (no se recalculan sobre el total). */
export function sumarLineas(lineas: readonly ImportesLinea[]): Totales {
  let total = 0n
  let descuento = 0n
  let base = 0n
  let iva = 0n
  for (const linea of lineas) {
    total += aCentavos(linea.totalLinea)
    descuento += aCentavos(linea.descuentoLinea)
    base += aCentavos(linea.baseLinea)
    iva += aCentavos(linea.ivaLinea)
  }
  return {
    totalProductos: aTexto(total),
    descuentoTotal: aTexto(descuento),
    baseImponible: aTexto(base),
    ivaTotal: aTexto(iva),
    totalPagar: aTexto(total - descuento),
  }
}

/** Σ importe × cantidad, p. ej. la suma de referencia de una box o el costo esperado de un proveedor. */
export function sumarImportes(partes: readonly { importe: string; cantidad: number }[]): string {
  return aTexto(partes.reduce((total, parte) => total + aCentavos(parte.importe) * BigInt(parte.cantidad), 0n))
}
