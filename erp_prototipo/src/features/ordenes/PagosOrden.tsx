import { formatoDinero, formatoFechaHora } from '../../shared/formato.ts'
import type { ResumenFinanzas } from '../../shared/tipos.ts'
import { DECISION, ESTADO_PAGO } from '../finanzas/finanzas.ts'

/**
 * Pagos y despacho de la orden (Fase 7), para quien puede verla: cuánto se ha pagado,
 * cuánto falta y qué decidió Finanzas sobre el despacho. El saldo es informativo; el
 * detalle de cada pago y su comprobante están en la pantalla de Finanzas.
 */
export function PagosOrden({ finanzas, totalPagar }: { finanzas: ResumenFinanzas; totalPagar: string }) {
  const pago = ESTADO_PAGO[finanzas.estadoPago]
  const { despacho } = finanzas
  const decision = despacho ? DECISION[despacho.decision] : null

  return (
    <section className="panel" aria-labelledby="titulo-pagos-orden">
      <h2 id="titulo-pagos-orden">Pagos y despacho</h2>
      <dl className="ficha">
        <div>
          <dt>Pagado</dt>
          <dd>
            {formatoDinero(finanzas.totalPagado)} de {formatoDinero(totalPagar)}
            <span className="tabla__secundario">
              <span className={`etiqueta etiqueta--${pago.tono}`}>{pago.texto}</span>
            </span>
          </dd>
        </div>
        <div>
          <dt>Saldo pendiente</dt>
          <dd>{formatoDinero(finanzas.saldoPendiente)}</dd>
        </div>
        <div>
          <dt>Despacho</dt>
          <dd>
            {despacho && decision ? (
              <>
                <span className={`etiqueta etiqueta--${decision.tono}`}>{decision.texto}</span>
                <span className="tabla__secundario">
                  {despacho.por} · {formatoFechaHora(despacho.en)}
                </span>
              </>
            ) : (
              <>
                <span className="etiqueta etiqueta--neutro">Sin decisión</span>
                <span className="tabla__secundario">Finanzas todavía no aprueba el despacho</span>
              </>
            )}
          </dd>
        </div>
      </dl>
      {despacho?.comentario && (
        <p className="documento__observacion">
          <strong>Comentario de Finanzas:</strong> {despacho.comentario}
        </p>
      )}
    </section>
  )
}
