import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { api, mensajeDe } from '../../shared/api.ts'
import { formatoDinero } from '../../shared/formato.ts'
import type { FacturasDeProveedorEnOrden } from '../../shared/tipos.ts'
import { claveDeFacturasDeOrden, ESTADO_FACTURA, formatoDiferencia, hayDiferencia, rutaDeFactura } from '../facturas/facturas.ts'
import '../facturas/facturas.css'

/**
 * Facturas de proveedor de la orden (Fase 9): cada proveedor factura lo suyo (D26), así
 * que se espera una por proveedor. Solo lo ve quien puede ver los costos acordados.
 */
export function FacturasOrden({ ordenId }: { ordenId: number }) {
  const consulta = useQuery({
    queryKey: claveDeFacturasDeOrden(ordenId),
    queryFn: async () =>
      (await api<{ proveedores: FacturasDeProveedorEnOrden[] }>(`/ordenes/${ordenId}/facturas-proveedor`)).proveedores,
  })

  return (
    <section className="panel" aria-labelledby="titulo-facturas-orden">
      <h2 id="titulo-facturas-orden">Facturas de proveedor</h2>
      {consulta.isPending && <p role="status">Cargando…</p>}
      {consulta.isError && (
        <p className="mensaje mensaje--error" role="alert">
          {mensajeDe(consulta.error)}
        </p>
      )}
      {consulta.isSuccess && (
        <>
          <p className="campo__ayuda panel__nota">Se espera una factura por cada proveedor de la orden, por el costo acordado.</p>
          <div className="tabla-contenedor">
            <table className="tabla" aria-labelledby="titulo-facturas-orden">
              <thead>
                <tr>
                  <th scope="col">Proveedor</th>
                  <th scope="col" className="tabla__numero">
                    Esperado
                  </th>
                  <th scope="col">Facturas recibidas</th>
                </tr>
              </thead>
              <tbody>
                {consulta.data.map(({ proveedor, totalEsperado, facturas }) => (
                  <tr key={proveedor.id}>
                    <th scope="row" className="factura__proveedor">
                      {proveedor.nombre}
                      <span className="tabla__secundario">RUC {proveedor.ruc}</span>
                    </th>
                    <td className="tabla__numero">{formatoDinero(totalEsperado)}</td>
                    <td>
                      {facturas.length === 0 ? (
                        <span className="etiqueta etiqueta--neutro">Sin factura todavía</span>
                      ) : (
                        <ul className="lista-simple">
                          {facturas.map((factura) => (
                            <li key={factura.id}>
                              <Link className="enlace rotulo" to={rutaDeFactura(factura.id)}>
                                {factura.numeroFactura}
                              </Link>{' '}
                              · {formatoDinero(factura.total)}
                              {hayDiferencia(factura.diferencia) && factura.diferencia !== null && (
                                <span className="diferencia--hay"> ({formatoDiferencia(factura.diferencia)})</span>
                              )}{' '}
                              <span className={`etiqueta etiqueta--${ESTADO_FACTURA[factura.estado].tono}`}>
                                {ESTADO_FACTURA[factura.estado].texto}
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
