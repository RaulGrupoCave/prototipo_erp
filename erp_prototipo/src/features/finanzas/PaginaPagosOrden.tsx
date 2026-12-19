import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useParams } from 'react-router'
import { NoEncontrada } from '../../app/guardas.tsx'
import { api, ErrorApi, mensajeDe } from '../../shared/api.ts'
import { BotonDescarga } from '../../shared/BotonDescarga.tsx'
import { estadoLegible, formatoDinero, formatoFechaHora } from '../../shared/formato.ts'
import type { FinanzasOrden } from '../../shared/tipos.ts'
import { NOMBRE_CONDICION } from '../contabilidad/contabilidad.ts'
import { CLAVE_NOTIFICACIONES } from '../notificaciones/notificaciones.ts'
import { DecisionDespacho } from './DecisionDespacho.tsx'
import { claveDeFinanzas, DECISION, ESTADO_PAGO, ESTADO_PARTE } from './finanzas.ts'
import { FormularioPago } from './FormularioPago.tsx'
import './finanzas.css'

/**
 * `/finanzas/ordenes/:id`: Finanzas registra los pagos de una orden y aprueba o rechaza
 * su despacho (Fase 7). Todos los importes (pagado, saldo, pendiente de cada parte)
 * vienen calculados de la API.
 */
export function PaginaPagosOrden() {
  const { id } = useParams()
  const ordenId = Number(id)
  const consultas = useQueryClient()
  const [aviso, setAviso] = useState<string | null>(null)

  const consulta = useQuery({
    queryKey: claveDeFinanzas(ordenId),
    queryFn: async () => (await api<{ finanzas: FinanzasOrden }>(`/ordenes/${id}/finanzas`)).finanzas,
    staleTime: 0,
  })

  if (consulta.isPending) return <p role="status">Cargando…</p>
  if (consulta.isError) {
    if (consulta.error instanceof ErrorApi && consulta.error.estado === 404) return <NoEncontrada />
    // 409: Contabilidad todavía no registra al cliente de la orden.
    const sinRegistrar = consulta.error instanceof ErrorApi && consulta.error.estado === 409
    return (
      <div className={`mensaje mensaje--${sinRegistrar ? 'neutro' : 'error'}`} role="alert">
        <p>{mensajeDe(consulta.error)}</p>
        {sinRegistrar ? (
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

  const finanzas = consulta.data
  const { orden, bodega } = finanzas
  const estado = estadoLegible(orden.estado)
  const pago = ESTADO_PAGO[finanzas.estadoPago]
  const porPartes = finanzas.condicionPago === 'POR_PARTES'

  /** La API devuelve la pantalla ya actualizada: se muestra y se avisa a los listados. */
  function alCambiar(actualizada: FinanzasOrden, mensaje: string) {
    consultas.setQueryData(claveDeFinanzas(ordenId), actualizada)
    void consultas.invalidateQueries({ queryKey: ['ordenes'] })
    void consultas.invalidateQueries({ queryKey: ['orden', ordenId], exact: true })
    void consultas.invalidateQueries({ queryKey: ['orden', ordenId, 'correos'] })
    void consultas.invalidateQueries({ queryKey: CLAVE_NOTIFICACIONES })
    setAviso(mensaje)
  }

  return (
    <>
      <p className="miga">
        <Link className="enlace" to="/finanzas">
          ← Pagos y despacho
        </Link>
      </p>
      <header className="cabecera">
        <h1>
          Pagos de la orden <span className="rotulo">{orden.numero}</span>{' '}
          <span className={`etiqueta etiqueta--${estado.tono}`}>{estado.texto}</span>
        </h1>
        <p className="cabecera__nota">
          Cliente: {finanzas.cliente.nombre} · Vendedor: {finanzas.vendedor.nombre} ·{' '}
          <Link className="enlace" to={`/ordenes/${orden.id}`}>
            Ver la orden
          </Link>
        </p>
      </header>

      {aviso && (
        <p className="mensaje mensaje--ok" role="status">
          {aviso}
        </p>
      )}

      <div className="documento documento--pagos">
        <div className="documento__principal">
          {/* ── Lo que definió Contabilidad ── */}
          <section className="panel" aria-labelledby="titulo-condicion">
            <h2 id="titulo-condicion">Condición de pago</h2>
            {porPartes ? (
              <>
                <p className="campo__ayuda panel__nota">
                  Contabilidad definió un pago por partes ({finanzas.partes.length}). Cada pago se registra contra la parte que
                  cubre.
                </p>
                <div className="tabla-contenedor">
                  <table className="tabla tabla--compacta" aria-labelledby="titulo-condicion">
                    <thead>
                      <tr>
                        <th scope="col">Parte</th>
                        <th scope="col" className="tabla__numero">
                          Monto
                        </th>
                        <th scope="col" className="tabla__numero">
                          Pagado
                        </th>
                        <th scope="col" className="tabla__numero">
                          Pendiente
                        </th>
                        <th scope="col">Estado</th>
                      </tr>
                    </thead>
                    <tbody>
                      {finanzas.partes.map((parte) => {
                        const estadoParte = ESTADO_PARTE[parte.estado]
                        return (
                          <tr key={parte.id}>
                            <th scope="row" className="pagos__parte">
                              Parte {parte.numero}
                            </th>
                            <td className="tabla__numero">{formatoDinero(parte.monto)}</td>
                            <td className="tabla__numero">{formatoDinero(parte.pagado)}</td>
                            <td className="tabla__numero">{formatoDinero(parte.pendiente)}</td>
                            <td>
                              <span className={`etiqueta etiqueta--${estadoParte.tono}`}>{estadoParte.texto}</span>
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              </>
            ) : (
              <p>
                <strong>{NOMBRE_CONDICION.COMPLETO}:</strong> Contabilidad definió un solo pago por el total,{' '}
                {formatoDinero(orden.totalPagar)}.
              </p>
            )}
          </section>

          {/* ── Pagos ya registrados ── */}
          <section className="panel" aria-labelledby="titulo-pagos">
            <h2 id="titulo-pagos">Pagos registrados</h2>
            {finanzas.pagos.length === 0 ? (
              <p className="vacio">Esta orden todavía no tiene pagos registrados.</p>
            ) : (
              <div className="tabla-contenedor">
                <table className="tabla" aria-labelledby="titulo-pagos">
                  <thead>
                    <tr>
                      <th scope="col">N.º</th>
                      <th scope="col">Forma de pago</th>
                      {porPartes && <th scope="col">Parte</th>}
                      <th scope="col" className="tabla__numero">
                        Monto
                      </th>
                      <th scope="col">Registrado</th>
                      <th scope="col">
                        <span className="solo-lectores">Comprobante</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {finanzas.pagos.map((registrado) => (
                      <tr key={registrado.id}>
                        <th scope="row">{registrado.numero}</th>
                        <td>
                          {registrado.formaPago.nombre}
                          <span className="tabla__secundario">Ref. {registrado.referencia}</span>
                        </td>
                        {porPartes && <td className="pagos__parte">{registrado.parte ? `Parte ${registrado.parte.numero}` : '—'}</td>}
                        <td className="tabla__numero">{formatoDinero(registrado.monto)}</td>
                        <td className="tabla__fecha">
                          {formatoFechaHora(registrado.registradoEn)}
                          <span className="tabla__secundario">{registrado.registradoPor}</span>
                        </td>
                        <td className="tabla__acciones">
                          <BotonDescarga ruta={registrado.comprobante.ruta} className="boton boton--chico">
                            {registrado.comprobante.esPdf ? 'Comprobante (PDF)' : 'Comprobante (imagen)'}
                          </BotonDescarga>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </section>

          {/* ── Registrar un pago ── */}
          <section className="panel" aria-labelledby="titulo-nuevo-pago">
            <h2 id="titulo-nuevo-pago">Registrar un pago</h2>
            {finanzas.puedeRegistrarPago ? (
              // Al registrar un pago el formulario empieza de nuevo, con el saldo ya actualizado.
              <FormularioPago
                key={finanzas.pagos.length}
                finanzas={finanzas}
                alRegistrar={(actualizada) => {
                  const nuevo = actualizada.pagos.at(-1)
                  alCambiar(
                    actualizada,
                    nuevo
                      ? `Se registró el pago N.º ${nuevo.numero} por ${formatoDinero(nuevo.monto)}. Saldo pendiente: ${formatoDinero(actualizada.saldoPendiente)}.`
                      : 'Se registró el pago.',
                  )
                }}
              />
            ) : (
              <p className="vacio">
                {finanzas.estadoPago === 'PAGADO'
                  ? 'La orden está pagada por completo: no queda saldo por registrar.'
                  : 'Tu usuario no puede registrar pagos.'}
              </p>
            )}
          </section>

          {/* ── Lo que Finanzas ha decidido sobre el despacho ── */}
          {finanzas.decisiones.length > 0 && (
            <section className="panel" aria-labelledby="titulo-decisiones">
              <h2 id="titulo-decisiones">Decisiones sobre el despacho</h2>
              <ol className="decisiones">
                {finanzas.decisiones.map((decision) => {
                  const tipo = DECISION[decision.decision]
                  return (
                    <li key={decision.id}>
                      <p>
                        <span className={`etiqueta etiqueta--${tipo.tono}`}>{tipo.texto}</span> {decision.por} ·{' '}
                        {formatoFechaHora(decision.en)}
                      </p>
                      <p className="campo__ayuda">Saldo pendiente en ese momento: {formatoDinero(decision.saldoPendiente)}</p>
                      {decision.comentario && <p className="decisiones__comentario">{decision.comentario}</p>}
                    </li>
                  )
                })}
              </ol>
            </section>
          )}
        </div>

        {/* ── Resumen y decisión ── */}
        <aside className="documento__lateral" aria-label="Saldo y despacho">
          <section className="panel panel--fijo">
            <h2>
              Orden <span className="rotulo">{orden.numero}</span>
            </h2>
            <dl className="totales">
              <div>
                <dt>Total de la orden</dt>
                <dd>{formatoDinero(orden.totalPagar)}</dd>
              </div>
              <div>
                <dt>Pagado</dt>
                <dd>{formatoDinero(finanzas.totalPagado)}</dd>
              </div>
              <div className="totales__pagar">
                <dt>Saldo pendiente</dt>
                <dd>{formatoDinero(finanzas.saldoPendiente)}</dd>
              </div>
            </dl>
            <p>
              <span className={`etiqueta etiqueta--${pago.tono}`}>{pago.texto}</span>
            </p>

            <dl className="ficha pagos__bodega">
              <div>
                <dt>Bodega que despacha</dt>
                <dd>
                  {bodega ? (
                    <>
                      <span className="rotulo">{bodega.codigo}</span> · {bodega.nombre}
                      <span className="tabla__secundario">
                        {bodega.encargado ? `Encargado: ${bodega.encargado.nombre}` : 'Sin encargado'}
                      </span>
                    </>
                  ) : (
                    '—'
                  )}
                </dd>
              </div>
            </dl>

            <DecisionDespacho
              finanzas={finanzas}
              alDecidir={alCambiar}
              alQuedarDesfasada={() => void consultas.invalidateQueries({ queryKey: claveDeFinanzas(ordenId) })}
            />
            {!finanzas.puedeAprobar && !finanzas.puedeRechazar && (
              <p className="campo__ayuda" role="status">
                {orden.estado === 'OP_DESPACHADA'
                  ? 'La orden ya fue despachada. Todavía puedes registrar pagos.'
                  : orden.estado === 'OP_DESPACHO_APROBADO'
                    ? 'El despacho ya está aprobado: Bodega puede despachar. Todavía puedes registrar pagos.'
                    : 'Tu usuario no puede aprobar ni rechazar el despacho.'}
              </p>
            )}
          </section>
        </aside>
      </div>
    </>
  )
}
