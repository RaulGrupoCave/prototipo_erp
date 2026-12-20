import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { NoEncontrada } from '../../app/guardas.tsx'
import { api, ErrorApi, mensajeDe } from '../../shared/api.ts'
import { BotonDescarga } from '../../shared/BotonDescarga.tsx'
import { estadoLegible, formatoFechaHora } from '../../shared/formato.ts'
import type { OrdenDeEmpaque } from '../../shared/tipos.ts'
import { claveDeEmpaque, enUnidades } from './bodega.ts'
import { FormularioDespacho } from './FormularioDespacho.tsx'
import './bodega.css'

/** Casilla vacía para ir marcando a mano lo que ya se sacó o se empacó (sirve al imprimir). */
const Casilla = () => <span className="empaque__casilla" aria-hidden="true" />

/**
 * `/bodega/ordenes/:id`: orden de empaque (PLAN 8.2) y registro del despacho (8.4). Muestra
 * qué va suelto, qué lleva cada Posi Box y cuántas hay que armar; no lleva precios. Se
 * puede imprimir (8.3). Todas las cantidades vienen contadas de la API.
 */
export function PaginaDespacho() {
  const { id } = useParams()
  const ordenId = Number(id)
  const consultas = useQueryClient()
  const [aviso, setAviso] = useState<string | null>(null)

  const consulta = useQuery({
    queryKey: claveDeEmpaque(ordenId),
    queryFn: async () => (await api<{ empaque: OrdenDeEmpaque }>(`/ordenes/${id}/empaque`)).empaque,
    staleTime: 0,
    // Mientras se llena el formulario del despacho no se vuelve a pedir la orden sola.
    refetchOnWindowFocus: false,
  })

  if (consulta.isPending) return <p role="status">Cargando…</p>
  if (consulta.isError) {
    // No existe o Bodega todavía no puede verla: la API responde 404 en ambos casos.
    if (consulta.error instanceof ErrorApi && consulta.error.estado === 404) return <NoEncontrada />
    // 409: Finanzas no ha aprobado el despacho de la orden.
    const sinAprobar = consulta.error instanceof ErrorApi && consulta.error.estado === 409
    return (
      <div className={`mensaje mensaje--${sinAprobar ? 'neutro' : 'error'}`} role="alert">
        <p>{mensajeDe(consulta.error)}</p>
        {sinAprobar ? (
          <Link className="boton" to={`/ordenes/${id}`}>
            Ver la orden
          </Link>
        ) : (
          <button type="button" className="boton" onClick={() => void consulta.refetch()}>
            Reintentar
          </button>
        )}
      </div>
    )
  }

  const empaque = consulta.data
  const { orden, cliente, bodega, aprobacion, despacho, totales } = empaque
  const estado = estadoLegible(orden.estado)
  const hayBoxes = empaque.boxes.length > 0

  /** La API devuelve la pantalla ya actualizada: se muestra y se avisa a los listados. */
  function alDespachar(actualizada: OrdenDeEmpaque) {
    consultas.setQueryData(claveDeEmpaque(ordenId), actualizada)
    void consultas.invalidateQueries({ queryKey: ['ordenes'] })
    void consultas.invalidateQueries({ queryKey: ['orden', ordenId], exact: true })
    void consultas.invalidateQueries({ queryKey: ['orden', ordenId, 'finanzas'] })
    setAviso(
      actualizada.despacho
        ? `La orden ${orden.numero} quedó despachada con ${actualizada.despacho.transportista}, guía ${actualizada.despacho.numeroGuia}.`
        : `La orden ${orden.numero} quedó despachada.`,
    )
  }

  return (
    <div className="empaque">
      <p className="miga">
        <Link className="enlace" to="/bodega">
          ← Despachos
        </Link>
      </p>
      <header className="cabecera cabecera--con-accion">
        <div>
          <h1>
            Orden de empaque <span className="rotulo">{orden.numero}</span>{' '}
            <span className={`etiqueta etiqueta--${estado.tono}`}>{estado.texto}</span>
          </h1>
          <p className="cabecera__nota">
            {enUnidades(totales.unidades)}
            {hayBoxes && ` · ${totales.boxes} Posi Box`} · Vendedor: {empaque.vendedor.nombre}
            <span className="empaque__solo-pantalla">
              {' · '}
              <Link className="enlace" to={`/ordenes/${orden.id}`}>
                Ver la orden
              </Link>
            </span>
          </p>
        </div>
        <div className="acciones">
          <button type="button" className="boton" onClick={() => window.print()}>
            Imprimir
          </button>
          <BotonDescarga ruta={`/ordenes/${orden.id}/pdf`}>Descargar PDF de la orden</BotonDescarga>
        </div>
      </header>

      {aviso && (
        <p className="mensaje mensaje--ok" role="status">
          {aviso}
        </p>
      )}

      <div className="documento documento--empaque">
        <div className="documento__principal">
          {/* ── A quién va y de dónde sale ── */}
          <section className="panel" aria-labelledby="titulo-entrega">
            <h2 id="titulo-entrega">Entregar a</h2>
            <dl className="ficha">
              <div>
                <dt>Cliente</dt>
                <dd>
                  {cliente.nombre}
                  <span className="tabla__secundario">
                    {cliente.tipoIdentificacion === 'RUC' ? 'RUC' : 'Cédula'} <span className="rotulo">{cliente.identificacion}</span>
                  </span>
                </dd>
              </div>
              <div>
                <dt>Dirección</dt>
                <dd>{[cliente.direccion, cliente.ciudad].filter(Boolean).join(', ') || '—'}</dd>
              </div>
              <div>
                <dt>Teléfono</dt>
                <dd>{cliente.telefono ?? '—'}</dd>
              </div>
              <div>
                <dt>Sale de</dt>
                <dd>
                  {bodega ? (
                    <>
                      <span className="rotulo">{bodega.codigo}</span> · {bodega.nombre}
                      {bodega.direccion && <span className="tabla__secundario">{bodega.direccion}</span>}
                    </>
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
            </dl>
            {aprobacion?.comentario && (
              <p className="documento__observacion empaque__comentario">
                <strong>Comentario de Finanzas:</strong> {aprobacion.comentario}
              </p>
            )}
          </section>

          {/* ── Productos que van sueltos ── */}
          {empaque.sueltos.length > 0 && (
            <section className="panel" aria-labelledby="titulo-sueltos">
              <h2 id="titulo-sueltos">Productos sueltos</h2>
              {hayBoxes && <p className="campo__ayuda panel__nota">Van fuera de las Posi Box.</p>}
              <div className="tabla-contenedor">
                <table className="tabla" aria-labelledby="titulo-sueltos">
                  <thead>
                    <tr>
                      <th scope="col" className="empaque__marca">
                        <span className="solo-lectores">Listo</span>
                      </th>
                      <th scope="col">Producto</th>
                      <th scope="col" className="tabla__numero">
                        Cantidad
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {empaque.sueltos.map((item) => (
                      <tr key={item.productoId}>
                        <td className="empaque__marca">
                          <Casilla />
                        </td>
                        <th scope="row" className="tabla__texto">
                          {item.nombre}
                          <span className="tabla__secundario rotulo">{item.sku}</span>
                        </th>
                        <td className="tabla__numero empaque__cantidad">{item.cantidad}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* ── Cada Posi Box con lo que lleva dentro ── */}
          {hayBoxes && (
            <section className="panel" aria-labelledby="titulo-boxes">
              <h2 id="titulo-boxes">Posi Box</h2>
              <p className="campo__ayuda panel__nota">Arma cada Posi Box con su contenido; todas las del mismo nombre son iguales.</p>
              <ul className="empaque__boxes">
                {empaque.boxes.map((box, indice) => (
                  <li key={indice} className="empaque__box">
                    <h3>
                      <span className="empaque__veces">{box.cantidad} ×</span> {box.nombre}
                    </h3>
                    <p className="campo__ayuda">
                      Posi Box {box.tipo === 'PREESTABLECIDA' ? 'preestablecida' : 'personalizada'} ·{' '}
                      {box.cantidad === 1 ? 'arma 1 box' : `arma ${box.cantidad} boxes iguales`} · {enUnidades(box.unidadesPorBox)} en cada
                      una
                    </p>
                    <div className="tabla-contenedor">
                      <table className="tabla tabla--compacta" aria-label={`Contenido de ${box.nombre}`}>
                        <thead>
                          <tr>
                            <th scope="col" className="empaque__marca">
                              <span className="solo-lectores">Listo</span>
                            </th>
                            <th scope="col">Producto</th>
                            <th scope="col" className="tabla__numero">
                              En cada box
                            </th>
                            <th scope="col" className="tabla__numero">
                              {box.cantidad === 1 ? 'En total' : `Para las ${box.cantidad}`}
                            </th>
                          </tr>
                        </thead>
                        <tbody>
                          {box.items.map((item) => (
                            <tr key={item.productoId}>
                              <td className="empaque__marca">
                                <Casilla />
                              </td>
                              <th scope="row">
                                {item.nombre}
                                <span className="tabla__secundario rotulo">{item.sku}</span>
                              </th>
                              <td className="tabla__numero empaque__cantidad">{item.cantidad}</td>
                              <td className="tabla__numero">{item.cantidadTotal}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </li>
                ))}
              </ul>
            </section>
          )}

          {/* ── Todo lo que hay que sacar de las perchas (solo aporta si hay Posi Box) ── */}
          {hayBoxes && (
            <section className="panel" aria-labelledby="titulo-total">
              <h2 id="titulo-total">Total por producto</h2>
              <p className="campo__ayuda panel__nota">
                Lo que hay que sacar de la bodega, sumando lo suelto y lo que va dentro de las Posi Box.
              </p>
              <div className="tabla-contenedor">
                <table className="tabla tabla--compacta" aria-labelledby="titulo-total">
                  <thead>
                    <tr>
                      <th scope="col">Producto</th>
                      <th scope="col" className="tabla__numero">
                        Sueltas
                      </th>
                      <th scope="col" className="tabla__numero">
                        En Posi Box
                      </th>
                      <th scope="col" className="tabla__numero">
                        Total
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {empaque.productos.map((producto) => (
                      <tr key={producto.productoId}>
                        <th scope="row">
                          {producto.nombre}
                          <span className="tabla__secundario rotulo">{producto.sku}</span>
                        </th>
                        <td className="tabla__numero">{producto.sueltas}</td>
                        <td className="tabla__numero">{producto.enBoxes}</td>
                        <td className="tabla__numero empaque__cantidad">{producto.total}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </div>

        {/* ── Resumen y despacho ── */}
        <aside className="documento__lateral" aria-label="Despacho">
          <section className="panel panel--fijo">
            <h2>Despacho</h2>
            <dl className="totales">
              <div>
                <dt>Productos distintos</dt>
                <dd>{totales.productosDistintos}</dd>
              </div>
              {hayBoxes && (
                <div>
                  <dt>Posi Box por armar</dt>
                  <dd>{totales.boxes}</dd>
                </div>
              )}
              <div className="totales__pagar">
                <dt>Unidades</dt>
                <dd>{totales.unidades}</dd>
              </div>
            </dl>
            {aprobacion && (
              <p className="campo__ayuda">
                Finanzas aprobó el despacho: {aprobacion.por} · {formatoFechaHora(aprobacion.en)}
              </p>
            )}

            {despacho ? (
              <dl className="ficha empaque__despachado">
                <div>
                  <dt>Transportista</dt>
                  <dd>{despacho.transportista}</dd>
                </div>
                <div>
                  <dt>Número de guía</dt>
                  <dd className="rotulo">{despacho.numeroGuia}</dd>
                </div>
                <div>
                  <dt>Despachado por</dt>
                  <dd>
                    {despacho.por}
                    <span className="tabla__secundario">{formatoFechaHora(despacho.en)}</span>
                  </dd>
                </div>
                {despacho.observacion && (
                  <div>
                    <dt>Observación</dt>
                    <dd>{despacho.observacion}</dd>
                  </div>
                )}
              </dl>
            ) : empaque.puedeDespachar ? (
              <FormularioDespacho
                empaque={empaque}
                alDespachar={alDespachar}
                alQuedarDesfasada={() => void consultas.invalidateQueries({ queryKey: claveDeEmpaque(ordenId) })}
              />
            ) : (
              <p className="campo__ayuda" role="status">
                Tu usuario no puede registrar el despacho.
              </p>
            )}
          </section>
        </aside>
      </div>
    </div>
  )
}
