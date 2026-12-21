import { formatoDinero, formatoFechaHora } from '../../shared/formato.ts'
import type { RegistroOrden as Registro } from '../../shared/tipos.ts'

/**
 * Lo que definió Contabilidad al registrar al cliente de la orden (Fase 6): tipo de
 * cliente, bodega que despacha y condición de pago. Lo ve quien puede ver la orden.
 */
export function RegistroOrden({ registro }: { registro: Registro }) {
  return (
    <section className="panel" aria-labelledby="titulo-registro">
      <h2 id="titulo-registro">Registro en Contabilidad</h2>
      <dl className="ficha">
        <div>
          <dt>Tipo de cliente</dt>
          <dd>{registro.tipoCliente ?? '—'}</dd>
        </div>
        <div>
          <dt>Bodega que despacha</dt>
          <dd>
            <span className="rotulo">{registro.bodega.codigo}</span> · {registro.bodega.nombre}
          </dd>
        </div>
        <div>
          <dt>Condición de pago</dt>
          <dd>
            {registro.condicionPago === 'COMPLETO' ? (
              'Pago completo'
            ) : (
              <>
                Por partes ({registro.partes.length})
                <ul className="contenido-box">
                  {registro.partes.map((parte) => (
                    <li key={parte.numero}>
                      Parte {parte.numero}: {formatoDinero(parte.monto)}
                    </li>
                  ))}
                </ul>
              </>
            )}
            {registro.pagoSegunVendedor !== null && (
              <span className="tabla__secundario">
                {registro.pagoSegunVendedor ? 'Contabilidad aprobó lo que registró el vendedor' : 'Contabilidad cambió lo que registró el vendedor'}
              </span>
            )}
          </dd>
        </div>
        <div>
          <dt>Registrado por</dt>
          <dd>
            {registro.registradoPor ?? '—'}
            {registro.registradoEn && <span className="tabla__secundario">{formatoFechaHora(registro.registradoEn)}</span>}
          </dd>
        </div>
        {registro.vendedorAnterior && (
          <div>
            <dt>Vendedor anterior</dt>
            <dd>
              {registro.vendedorAnterior}
              <span className="tabla__secundario">Contabilidad cambió el vendedor de la orden</span>
            </dd>
          </div>
        )}
      </dl>
      {registro.observacion && (
        <p className="documento__observacion">
          <strong>Observación de Contabilidad:</strong> {registro.observacion}
        </p>
      )}
    </section>
  )
}
