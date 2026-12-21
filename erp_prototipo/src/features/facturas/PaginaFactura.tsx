import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { NoEncontrada } from '../../app/guardas.tsx'
import { api, ErrorApi, mensajeDe } from '../../shared/api.ts'
import { BotonDescarga } from '../../shared/BotonDescarga.tsx'
import { estadoLegible, formatoDinero, formatoFechaHora } from '../../shared/formato.ts'
import type { DetalleFactura } from '../../shared/tipos.ts'
import { AsignarOrden } from './AsignarOrden.tsx'
import {
  CLAVE_FACTURAS,
  claveDeFactura,
  claveDeFacturasDeOrden,
  ESTADO_FACTURA,
  ESTADO_PRODUCTO,
  formatoDia,
  formatoDiferencia,
  FUENTE_NUMERO,
  hayDiferencia,
  ORIGEN,
  RUTA_FACTURAS,
  rutaDeFactura,
} from './facturas.ts'
import { RevisionFactura } from './RevisionFactura.tsx'
import { VisorPdf } from './VisorPdf.tsx'
import '../finanzas/finanzas.css'
import './facturas.css'

/**
 * `/facturas/:id`: revisión de una factura de proveedor (PLAN 9.8). A un lado el PDF; al
 * otro, la orden y los costos esperados contra lo facturado. Todo lo calcula la API.
 */
export function PaginaFactura() {
  const { id } = useParams()
  const facturaId = Number(id)
  const consultas = useQueryClient()
  const [aviso, setAviso] = useState<string | null>(null)

  const consulta = useQuery({
    queryKey: claveDeFactura(facturaId),
    queryFn: async () => (await api<{ factura: DetalleFactura }>(`/facturas-proveedor/${id}`)).factura,
    staleTime: 0,
  })

  if (consulta.isPending) return <p role="status">Cargando…</p>
  if (consulta.isError) {
    if (consulta.error instanceof ErrorApi && consulta.error.estado === 404) return <NoEncontrada />
    return (
      <div className="mensaje mensaje--error" role="alert">
        <p>{mensajeDe(consulta.error)}</p>
        <button type="button" className="boton" onClick={() => void consulta.refetch()}>
          Reintentar
        </button>
      </div>
    )
  }

  const factura = consulta.data
  const { orden, conciliacion, proveedor } = factura
  const estado = ESTADO_FACTURA[factura.estado]

  /** La API devuelve la factura ya actualizada: se muestra y se avisa a los listados. */
  function alCambiar(actualizada: DetalleFactura, mensaje: string) {
    consultas.setQueryData(claveDeFactura(facturaId), actualizada)
    void consultas.invalidateQueries({ queryKey: CLAVE_FACTURAS })
    if (actualizada.orden) void consultas.invalidateQueries({ queryKey: claveDeFacturasDeOrden(actualizada.orden.id) })
    setAviso(mensaje)
  }

  return (
    <>
      <p className="miga">
        <Link className="enlace" to={RUTA_FACTURAS}>
          ← Facturas de proveedor
        </Link>
      </p>
      <header className="cabecera">
        <h1>
          Factura <span className="rotulo">{factura.numeroFactura}</span>{' '}
          <span className={`etiqueta etiqueta--${estado.tono}`}>{estado.texto}</span>
        </h1>
        <p className="cabecera__nota">
          {proveedor.nombre} · RUC {proveedor.ruc}
          {orden && (
            <>
              {' '}
              · Orden{' '}
              <Link className="enlace rotulo" to={`/ordenes/${orden.id}`}>
                {orden.numero}
              </Link>
            </>
          )}
        </p>
      </header>

      {aviso && (
        <p className="mensaje mensaje--ok" role="status">
          {aviso}
        </p>
      )}

      <div className="revision">
        {/* ── El documento del proveedor ── */}
        <section className="panel revision__pdf" aria-labelledby="titulo-pdf">
          <h2 id="titulo-pdf">PDF de la factura</h2>
          {factura.archivos.pdf ? (
            <VisorPdf ruta={factura.archivos.pdf} titulo={`PDF de la factura ${factura.numeroFactura}`} />
          ) : (
            <p className="vacio">Esta factura llegó sin PDF. Los valores de la derecha salen de su XML.</p>
          )}
          <div className="acciones visor-acciones">
            {factura.archivos.pdf && <BotonDescarga ruta={factura.archivos.pdf}>Descargar PDF</BotonDescarga>}
            <BotonDescarga ruta={factura.archivos.xml}>Descargar XML</BotonDescarga>
          </div>
        </section>

        <div className="revision__datos">
          {/* ── Lo que dice el XML ── */}
          <section className="panel" aria-labelledby="titulo-factura">
            <h2 id="titulo-factura">Datos de la factura</h2>
            {!proveedor.enCatalogo && <p className="mensaje mensaje--error">El RUC del emisor no es de ningún proveedor del catálogo.</p>}
            <dl className="ficha">
              <div>
                <dt>Proveedor</dt>
                <dd>
                  {proveedor.nombre}
                  <span className="tabla__secundario">RUC {proveedor.ruc}</span>
                </dd>
              </div>
              <div>
                <dt>Fecha de emisión</dt>
                <dd>{formatoDia(factura.fechaEmision)}</dd>
              </div>
              <div>
                <dt>Recibida</dt>
                <dd>
                  {formatoFechaHora(factura.recibidaEn)}
                  <span className="tabla__secundario">
                    {ORIGEN[factura.origen]}
                    {factura.correo ? ` · de ${factura.correo.remitente}` : ''}
                  </span>
                </dd>
              </div>
              <div>
                <dt>Subtotal sin impuestos</dt>
                <dd>{formatoDinero(factura.importes.subtotal)}</dd>
              </div>
              <div>
                <dt>IVA</dt>
                <dd>{formatoDinero(factura.importes.iva)}</dd>
              </div>
              <div>
                <dt>Total</dt>
                <dd>
                  <strong>{formatoDinero(factura.importes.total)}</strong>
                </dd>
              </div>
            </dl>
            <dl className="info-adicional">
              <dt>Clave de acceso</dt>
              <dd className="clave-acceso">{factura.claveAcceso}</dd>
              {factura.correo?.asunto && (
                <>
                  <dt>Asunto del correo</dt>
                  <dd>{factura.correo.asunto}</dd>
                </>
              )}
              {factura.infoAdicional.map((campo, indice) => (
                <div key={indice}>
                  <dt>Información adicional · {campo.nombre || '(sin nombre)'}</dt>
                  <dd>{campo.valor || '—'}</dd>
                </div>
              ))}
            </dl>
          </section>

          <AsignarOrden factura={factura} alAsignar={alCambiar} />

          {/* ── La orden y lo que se le pidió a este proveedor ── */}
          {orden && (
            <section className="panel" aria-labelledby="titulo-orden">
              <h2 id="titulo-orden">
                Orden de pedido{' '}
                <Link className="enlace rotulo" to={`/ordenes/${orden.id}`}>
                  {orden.numero}
                </Link>
              </h2>
              <dl className="ficha">
                <div>
                  <dt>Cliente</dt>
                  <dd>{orden.cliente}</dd>
                </div>
                <div>
                  <dt>Vendedor</dt>
                  <dd>{orden.vendedor}</dd>
                </div>
                <div>
                  <dt>Estado de la orden</dt>
                  <dd>
                    {estadoLegible(orden.estado).texto}
                    <span className="tabla__secundario">Generada el {formatoFechaHora(orden.creadaEn)}</span>
                  </dd>
                </div>
                <div>
                  <dt>N.º de orden tomado de</dt>
                  <dd>{orden.fuenteNumero ? FUENTE_NUMERO[orden.fuenteNumero] : '—'}</dd>
                </div>
              </dl>

              <h3 id="titulo-pedido">Lo que se le pidió a este proveedor</h3>
              <div className="tabla-contenedor">
                <table className="tabla tabla--compacta" aria-labelledby="titulo-pedido">
                  <thead>
                    <tr>
                      <th scope="col">Producto</th>
                      <th scope="col" className="tabla__numero">
                        Cantidad
                      </th>
                      <th scope="col" className="tabla__numero">
                        Costo acordado
                      </th>
                      <th scope="col" className="tabla__numero">
                        Total
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {orden.pedido.map((linea) => (
                      <tr key={linea.productoId}>
                        <th scope="row">
                          <span className="rotulo">{linea.sku}</span> {linea.nombre}
                          {linea.enBoxes.length > 0 && (
                            <span className="tabla__secundario">
                              {linea.sueltas > 0 ? `${linea.sueltas} sueltas · ` : ''}
                              {linea.enBoxes.map((enBox) => `${enBox.cantidad} en ${enBox.box}`).join(' · ')}
                            </span>
                          )}
                        </th>
                        <td className="tabla__numero">{linea.cantidad}</td>
                        <td className="tabla__numero">{formatoDinero(linea.costoUnitario)}</td>
                        <td className="tabla__numero">{formatoDinero(linea.total)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
              <p className="campo__ayuda">Costos acordados con IVA incluido.</p>
            </section>
          )}

          {/* ── Costos esperados contra lo facturado ── */}
          {conciliacion && (
            <section className="panel" aria-labelledby="titulo-comparacion">
              <h2 id="titulo-comparacion">Esperado contra facturado</h2>
              <p className={`mensaje mensaje--${conciliacion.coincide ? 'ok' : conciliacion.totalCoincide ? 'neutro' : 'error'} comparacion__nota`}>
                {conciliacion.coincide
                  ? 'La factura coincide con los costos acordados, en el total y en cada producto.'
                  : conciliacion.totalCoincide
                    ? 'El total coincide con lo acordado, pero hay diferencias por producto. Revísalas abajo.'
                    : 'El total de la factura no coincide con lo acordado.'}
              </p>
              <dl className="totales comparacion__resumen">
                <div>
                  <dt>Total esperado (con IVA)</dt>
                  <dd>{formatoDinero(conciliacion.totalEsperado)}</dd>
                </div>
                <div>
                  <dt>Total facturado (con IVA)</dt>
                  <dd>{formatoDinero(conciliacion.totalFacturado)}</dd>
                </div>
                <div className="totales__pagar">
                  <dt>Diferencia</dt>
                  <dd className={hayDiferencia(conciliacion.diferencia) ? 'diferencia--hay' : undefined}>
                    {formatoDiferencia(conciliacion.diferencia)}
                  </dd>
                </div>
              </dl>

              <div className="tabla-contenedor">
                <table className="tabla tabla--compacta" aria-labelledby="titulo-comparacion">
                  <thead>
                    <tr>
                      <th scope="col">Producto</th>
                      <th scope="col" className="tabla__numero">
                        Pedido
                      </th>
                      <th scope="col" className="tabla__numero">
                        Facturado
                      </th>
                      <th scope="col" className="tabla__numero">
                        Esperado sin IVA
                      </th>
                      <th scope="col" className="tabla__numero">
                        Facturado sin IVA
                      </th>
                      <th scope="col" className="tabla__numero">
                        Diferencia
                      </th>
                      <th scope="col">Resultado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {conciliacion.productos.map((producto, indice) => {
                      const resultado = ESTADO_PRODUCTO[producto.estado]
                      return (
                        <tr key={indice}>
                          <th scope="row">
                            {producto.codigo && <span className="rotulo">{producto.codigo}</span>} {producto.nombre}
                          </th>
                          <td className="tabla__numero">{producto.cantidadPedida ?? '—'}</td>
                          <td className="tabla__numero">{producto.cantidadFacturada ?? '—'}</td>
                          <td className="tabla__numero">{formatoDinero(producto.esperado)}</td>
                          <td className="tabla__numero">{formatoDinero(producto.facturado)}</td>
                          <td className={`tabla__numero${hayDiferencia(producto.diferencia) ? ' diferencia--hay' : ''}`}>
                            {formatoDiferencia(producto.diferencia)}
                          </td>
                          <td>
                            <span className={`etiqueta etiqueta--${resultado.tono}`}>{resultado.texto}</span>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
              <p className="campo__ayuda">
                Por producto se compara sin IVA: el costo acordado (que incluye IVA) se lleva a su base, con redondeo por línea.
              </p>
            </section>
          )}

          {/* ── Las líneas tal como vienen en el XML ── */}
          <section className="panel">
            <details className="revision__lineas">
              <summary>Líneas de la factura, como vienen en el XML ({factura.lineas.length})</summary>
              <div className="tabla-contenedor">
                <table className="tabla tabla--compacta" aria-label="Líneas de la factura">
                  <thead>
                    <tr>
                      <th scope="col">Código</th>
                      <th scope="col">Descripción</th>
                      <th scope="col" className="tabla__numero">
                        Cantidad
                      </th>
                      <th scope="col" className="tabla__numero">
                        P. unitario sin IVA
                      </th>
                      <th scope="col" className="tabla__numero">
                        Descuento
                      </th>
                      <th scope="col" className="tabla__numero">
                        Total sin IVA
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {factura.lineas.map((linea) => (
                      <tr key={linea.id}>
                        <th scope="row" className="rotulo">
                          {linea.codigo ?? '—'}
                        </th>
                        <td>{linea.descripcion}</td>
                        <td className="tabla__numero">{linea.cantidad}</td>
                        <td className="tabla__numero">{linea.precioUnitario}</td>
                        <td className="tabla__numero">{formatoDinero(linea.descuento)}</td>
                        <td className="tabla__numero">{formatoDinero(linea.subtotal)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>

          {factura.otrasFacturas.length > 0 && (
            <section className="panel" aria-labelledby="titulo-otras">
              <h2 id="titulo-otras">Otras facturas de este proveedor para la misma orden</h2>
              <ul className="lista-simple">
                {factura.otrasFacturas.map((otra) => (
                  <li key={otra.id}>
                    <Link className="enlace rotulo" to={rutaDeFactura(otra.id)}>
                      {otra.numeroFactura}
                    </Link>{' '}
                    · {formatoDinero(otra.total)} · emitida el {formatoDia(otra.fechaEmision)}{' '}
                    <span className={`etiqueta etiqueta--${ESTADO_FACTURA[otra.estado].tono}`}>{ESTADO_FACTURA[otra.estado].texto}</span>
                  </li>
                ))}
              </ul>
            </section>
          )}

          <RevisionFactura
            factura={factura}
            alRevisar={alCambiar}
            alQuedarDesfasada={() => void consultas.invalidateQueries({ queryKey: claveDeFactura(facturaId) })}
          />
        </div>
      </div>
    </>
  )
}
