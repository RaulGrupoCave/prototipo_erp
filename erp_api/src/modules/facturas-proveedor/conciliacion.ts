import { aCentavos, aTexto, dividirRedondeando } from '../../comun/dinero.ts'
import type { PedidoDeProveedor } from '../documentos/pedidos-proveedor.ts'
import { aMillonesimas, cantidadLegible, conSigno } from './decimales.ts'

/**
 * Conciliación de una factura de proveedor contra la orden (PLAN §1.8, D17, D31).
 *
 * - En total: el costo acordado INCLUYE IVA, así que lo esperado (Σ costo × cantidad) se
 *   compara con el importe total de la factura.
 * - Por producto: el costo se lleva a base sin IVA (costo / 1.15, redondeo por línea) y se
 *   compara con el total sin impuestos de la factura para ese código.
 *
 * Aquí solo se calcula y se muestran las diferencias: quien decide si la factura está
 * CONFORME u OBSERVADA es Contabilidad.
 */

/** Línea de la factura, tal como se leyó del XML. */
export interface LineaDeFactura {
  codigo: string | null
  descripcion: string
  cantidad: string
  subtotal: string
}

export type EstadoDeProducto =
  /** Misma cantidad y mismo valor que lo acordado. */
  | 'COINCIDE'
  /** Misma cantidad, pero el valor sin IVA no es el acordado. */
  | 'DIFERENCIA_VALOR'
  /** Se facturó una cantidad distinta de la pedida. */
  | 'DIFERENCIA_CANTIDAD'
  /** Está en la factura, pero ese producto no se le pidió a este proveedor en la orden. */
  | 'NO_PEDIDO'
  /** Se pidió en la orden, pero no aparece en la factura. */
  | 'NO_FACTURADO'

export interface ProductoConciliado {
  productoId: number | null
  /** SKU de la orden o, si no se pidió, el código que trae la factura. */
  codigo: string | null
  nombre: string
  cantidadPedida: number | null
  cantidadFacturada: string | null
  /** Costo acordado por unidad, con IVA. */
  costoUnitario: string | null
  /** Costo acordado de lo pedido, llevado a base sin IVA. */
  esperado: string
  /** Total sin impuestos de la factura para ese producto. */
  facturado: string
  /** facturado − esperado (puede ser negativa). */
  diferencia: string
  estado: EstadoDeProducto
}

export interface Conciliacion {
  /** Σ costo acordado × cantidad, con IVA. */
  totalEsperado: string
  /** Importe total de la factura, con IVA. */
  totalFacturado: string
  /** totalFacturado − totalEsperado (puede ser negativa). */
  diferencia: string
  totalCoincide: boolean
  productos: ProductoConciliado[]
  /** Productos cuyo estado no es COINCIDE. */
  productosConDiferencia: number
  /** El total y todos los productos coinciden. */
  coincide: boolean
  /**
   * Hay algo más que centavos de redondeo por línea: el total no cuadra, o hay cantidades
   * distintas, productos no pedidos o productos sin facturar. Marcarla CONFORME así exige
   * una observación.
   */
  requiereObservacion: boolean
  /** Lo que se guarda junto a cada línea del XML, en el mismo orden en que llegaron. */
  porLinea: { productoId: number | null; costoEsperado: string | null; diferencia: string | null }[]
}

const codigoNormal = (codigo: string | null) => (codigo ?? '').trim().toUpperCase()

/** Costo con IVA × cantidad (en millonésimas), llevado a base sin IVA y redondeado a centavos. */
export function baseSinIva(costoConIva: string, cantidadMillonesimas: bigint, ivaPorcentaje: string): bigint {
  return dividirRedondeando(
    aCentavos(costoConIva) * cantidadMillonesimas * 10_000n,
    (10_000n + aCentavos(ivaPorcentaje)) * 1_000_000n,
  )
}

export function conciliar(
  pedido: Pick<PedidoDeProveedor, 'lineas' | 'total'>,
  lineas: readonly LineaDeFactura[],
  totalFacturado: string,
  ivaPorcentaje: string,
): Conciliacion {
  const pedidos = new Map(pedido.lineas.map((linea) => [codigoNormal(linea.sku), linea]))

  // Lo facturado se suma por código: un mismo producto puede venir en más de una línea.
  const facturados = new Map<string, { codigo: string | null; descripcion: string; cantidad: bigint; subtotal: bigint }>()
  const porLinea: Conciliacion['porLinea'] = []
  lineas.forEach((linea, indice) => {
    const cantidad = aMillonesimas(linea.cantidad)
    const subtotal = aCentavos(linea.subtotal)
    // Sin código no hay con qué compararla: cada línea así cuenta por separado.
    const clave = codigoNormal(linea.codigo) || `#${indice}`
    const acumulado = facturados.get(clave) ?? { codigo: linea.codigo, descripcion: linea.descripcion, cantidad: 0n, subtotal: 0n }
    acumulado.cantidad += cantidad
    acumulado.subtotal += subtotal
    facturados.set(clave, acumulado)

    const pedida = pedidos.get(clave)
    if (!pedida) {
      porLinea.push({ productoId: null, costoEsperado: null, diferencia: null })
      return
    }
    const esperado = baseSinIva(pedida.costoUnitario, cantidad, ivaPorcentaje)
    porLinea.push({ productoId: pedida.productoId, costoEsperado: aTexto(esperado), diferencia: conSigno(subtotal - esperado) })
  })

  const productos: ProductoConciliado[] = []
  for (const [clave, pedida] of pedidos) {
    const facturado = facturados.get(clave)
    const pedidaEnMillonesimas = BigInt(pedida.cantidad) * 1_000_000n
    const esperado = baseSinIva(pedida.costoUnitario, pedidaEnMillonesimas, ivaPorcentaje)
    const subtotal = facturado?.subtotal ?? 0n
    productos.push({
      productoId: pedida.productoId,
      codigo: pedida.sku,
      nombre: pedida.nombre,
      cantidadPedida: pedida.cantidad,
      cantidadFacturada: facturado ? cantidadLegible(facturado.cantidad) : null,
      costoUnitario: pedida.costoUnitario,
      esperado: aTexto(esperado),
      facturado: aTexto(subtotal),
      diferencia: conSigno(subtotal - esperado),
      estado: !facturado
        ? 'NO_FACTURADO'
        : facturado.cantidad !== pedidaEnMillonesimas
          ? 'DIFERENCIA_CANTIDAD'
          : subtotal !== esperado
            ? 'DIFERENCIA_VALOR'
            : 'COINCIDE',
    })
  }
  for (const [clave, facturado] of facturados) {
    if (pedidos.has(clave)) continue
    productos.push({
      productoId: null,
      codigo: facturado.codigo,
      nombre: facturado.descripcion,
      cantidadPedida: null,
      cantidadFacturada: cantidadLegible(facturado.cantidad),
      costoUnitario: null,
      esperado: '0.00',
      facturado: aTexto(facturado.subtotal),
      diferencia: conSigno(facturado.subtotal),
      estado: 'NO_PEDIDO',
    })
  }

  const diferencia = aCentavos(totalFacturado) - aCentavos(pedido.total)
  const totalCoincide = diferencia === 0n
  const productosConDiferencia = productos.filter((producto) => producto.estado !== 'COINCIDE').length
  return {
    totalEsperado: pedido.total,
    totalFacturado,
    diferencia: conSigno(diferencia),
    totalCoincide,
    productos,
    productosConDiferencia,
    coincide: totalCoincide && productosConDiferencia === 0,
    requiereObservacion:
      !totalCoincide || productos.some((producto) => producto.estado !== 'COINCIDE' && producto.estado !== 'DIFERENCIA_VALOR'),
    porLinea,
  }
}
