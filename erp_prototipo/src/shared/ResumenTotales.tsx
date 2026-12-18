import { formatoDinero, formatoPorcentaje } from './formato.ts'
import type { Totales } from './tipos.ts'

interface Props {
  totales: Totales
  descuentoPorcentaje: string
  ivaPorcentaje: string
}

/** Desglose de una cotización u orden. Los importes llegan calculados por la API. */
export function ResumenTotales({ totales, descuentoPorcentaje, ivaPorcentaje }: Props) {
  return (
    <dl className="totales">
      <div>
        <dt>Total de productos</dt>
        <dd>{formatoDinero(totales.totalProductos)}</dd>
      </div>
      <div>
        <dt>Descuento ({formatoPorcentaje(descuentoPorcentaje)})</dt>
        <dd>− {formatoDinero(totales.descuentoTotal)}</dd>
      </div>
      <div>
        <dt>Base imponible</dt>
        <dd>{formatoDinero(totales.baseImponible)}</dd>
      </div>
      <div>
        <dt>IVA {formatoPorcentaje(ivaPorcentaje)}</dt>
        <dd>{formatoDinero(totales.ivaTotal)}</dd>
      </div>
      <div className="totales__pagar">
        <dt>Total a pagar</dt>
        <dd>{formatoDinero(totales.totalPagar)}</dd>
      </div>
    </dl>
  )
}
