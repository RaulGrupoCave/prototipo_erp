import { useQuery } from '@tanstack/react-query'
import { Link, useParams, useSearchParams } from 'react-router'
import { NoEncontrada } from '../../app/guardas.tsx'
import { api, ErrorApi, mensajeDe } from '../../shared/api.ts'
import { estadoLegible, formatoDinero, formatoFechaHora } from '../../shared/formato.ts'
import type { EventoHistorial, HistorialDeOrden } from '../../shared/tipos.ts'
import { NOMBRE_TIPO, RUTA_HISTORIAL } from './historial.ts'
import './historial.css'

/** `/historial/ordenes/:id`: todo lo que pasó con una orden, del primer paso al último (PLAN 10.2). */
export function PaginaHistorialOrden() {
  const { id } = useParams()
  // Los filtros con los que se llegó, para volver a la misma búsqueda.
  const [busqueda] = useSearchParams()
  const consulta = useQuery({
    queryKey: ['orden', Number(id), 'historial'],
    queryFn: () => api<HistorialDeOrden>(`/historial/ordenes/${id}`),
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

  const { orden, eventos } = consulta.data
  const estado = estadoLegible(orden.estado)

  return (
    <>
      <p className="miga">
        <Link className="enlace" to={{ pathname: RUTA_HISTORIAL, search: busqueda.toString() }}>
          ← Historial
        </Link>
      </p>
      <header className="cabecera cabecera--con-accion">
        <div>
          <h1>
            Historial de <span className="rotulo">{orden.numero}</span>{' '}
            <span className={`etiqueta etiqueta--${estado.tono}`}>{estado.texto}</span>
          </h1>
          <p className="cabecera__nota">
            {orden.cliente.nombre} · Vendedor: {orden.vendedor.nombre} · {formatoDinero(orden.totalPagar)}
          </p>
        </div>
        <Link className="boton" to={`/ordenes/${orden.id}`}>
          Abrir la orden
        </Link>
      </header>

      {eventos.length === 0 ? (
        <p className="vacio">Esta orden no tiene pasos registrados.</p>
      ) : (
        <ol className="linea-tiempo" aria-label={`Pasos de la orden ${orden.numero}`}>
          {eventos.map((evento) => (
            <Paso key={evento.id} evento={evento} />
          ))}
        </ol>
      )}
    </>
  )
}

function Paso({ evento }: { evento: EventoHistorial }) {
  const estado = evento.estadoOrden === null ? null : estadoLegible(evento.estadoOrden)
  return (
    <li className={estado ? 'hito hito--estado' : 'hito'}>
      <p className="hito__cuando">
        <time dateTime={evento.en}>{formatoFechaHora(evento.en)}</time>
        <span>{evento.por ?? 'Automático'}</span>
      </p>
      <div className="hito__que">
        <p className="hito__tipo">{NOMBRE_TIPO[evento.tipo]}</p>
        <h2 className="hito__titulo">
          {evento.titulo} {estado && <span className={`etiqueta etiqueta--${estado.tono}`}>{estado.texto}</span>}
        </h2>
        {evento.datos.length > 0 && (
          <dl className="hito__datos">
            {evento.datos.map(({ etiqueta, valor }) => (
              <div key={etiqueta}>
                <dt>{etiqueta}:</dt>{' '}
                <dd>{valor}</dd>
              </div>
            ))}
          </dl>
        )}
        {evento.cambios.length > 0 && (
          <dl className="hito__datos">
            {evento.cambios.map(({ campo, antes, despues }) => (
              <div key={campo}>
                <dt>{campo}:</dt>{' '}
                <dd>
                  <span className="solo-lectores">antes </span>
                  <s>{antes ?? 'vacío'}</s> <span aria-hidden="true">→</span>
                  <span className="solo-lectores">, ahora </span> {despues ?? 'vacío'}
                </dd>
              </div>
            ))}
          </dl>
        )}
      </div>
    </li>
  )
}
