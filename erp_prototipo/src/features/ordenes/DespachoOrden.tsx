import { formatoFechaHora } from '../../shared/formato.ts'
import type { DespachoRegistrado } from '../../shared/tipos.ts'

/**
 * Despacho de la orden (Fase 8), para quien puede verla: con qué transportista salió, su
 * número de guía, de qué bodega y quién la despachó.
 */
export function DespachoOrden({ despacho }: { despacho: DespachoRegistrado }) {
  return (
    <section className="panel" aria-labelledby="titulo-despacho-orden">
      <h2 id="titulo-despacho-orden">Despacho</h2>
      <dl className="ficha">
        <div>
          <dt>Transportista</dt>
          <dd>{despacho.transportista}</dd>
        </div>
        <div>
          <dt>Número de guía</dt>
          <dd className="rotulo">{despacho.numeroGuia}</dd>
        </div>
        <div>
          <dt>Salió de</dt>
          <dd>
            <span className="rotulo">{despacho.bodega.codigo}</span> · {despacho.bodega.nombre}
          </dd>
        </div>
        <div>
          <dt>Despachado por</dt>
          <dd>
            {despacho.por}
            <span className="tabla__secundario">{formatoFechaHora(despacho.en)}</span>
          </dd>
        </div>
      </dl>
      {despacho.observacion && (
        <p className="documento__observacion">
          <strong>Observación de Bodega:</strong> {despacho.observacion}
        </p>
      )}
    </section>
  )
}
