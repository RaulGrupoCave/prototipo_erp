import { NOMBRE_MEDIO_PAGO, pagoPropuestoLegible } from '../../shared/formato.ts'
import type { Condiciones } from '../../shared/tipos.ts'

/** Condiciones comerciales de una cotización que ya no se edita. */
export function CondicionesCotizacion({ condiciones }: { condiciones: Condiciones }) {
  const porConfirmar = 'Por confirmar'
  return (
    <section className="panel condiciones" aria-labelledby="titulo-condiciones">
      <h2 id="titulo-condiciones">Condiciones comerciales</h2>
      <dl className="ficha">
        <div>
          <dt>Forma de pago</dt>
          <dd>{condiciones.formaPago ? pagoPropuestoLegible(condiciones.formaPago, condiciones.creditoMeses) : porConfirmar}</dd>
        </div>
        <div>
          <dt>Medio de pago</dt>
          <dd>{condiciones.medioPago ? NOMBRE_MEDIO_PAGO[condiciones.medioPago] : porConfirmar}</dd>
        </div>
        <div>
          <dt>Vigencia</dt>
          <dd>{condiciones.vigenciaDias ? `${condiciones.vigenciaDias} ${condiciones.vigenciaDias === 1 ? 'día' : 'días'}` : porConfirmar}</dd>
        </div>
        <div>
          <dt>Plazo de entrega</dt>
          <dd>{condiciones.plazoEntrega ?? porConfirmar}</dd>
        </div>
      </dl>
    </section>
  )
}
