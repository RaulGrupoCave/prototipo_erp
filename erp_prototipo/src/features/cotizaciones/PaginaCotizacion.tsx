import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { NoEncontrada } from '../../app/guardas.tsx'
import { api, ErrorApi, mensajeDe } from '../../shared/api.ts'
import { BotonDescarga } from '../../shared/BotonDescarga.tsx'
import { DetalleDocumento } from '../../shared/DetalleDocumento.tsx'
import { estadoLegible, formatoFechaHora } from '../../shared/formato.ts'
import type { DetalleCotizacion } from '../../shared/tipos.ts'
import { useAvisoDeNavegacion } from '../../shared/useAvisoDeNavegacion.ts'
import { CondicionesCotizacion } from './CondicionesCotizacion.tsx'
import { EditorCotizacion } from './EditorCotizacion.tsx'
import { EnviarProforma } from './EnviarProforma.tsx'
import './cotizacion.css'

function Volver() {
  return (
    <p className="miga">
      <Link className="enlace" to="/cotizaciones">
        ← Cotizaciones
      </Link>
    </p>
  )
}

/** `/cotizaciones/nueva`: una cotización que todavía no existe. */
export function PaginaCotizacionNueva() {
  return (
    <>
      <Volver />
      <header className="cabecera">
        <h1>Nueva cotización</h1>
        <p className="cabecera__nota">
          Busca al cliente, agrega productos o Posi Box y guarda el borrador. Podrás seguir editándola hasta aprobarla.
        </p>
      </header>
      <EditorCotizacion inicial={null} />
    </>
  )
}

/** `/cotizaciones/:id`: editor si es un borrador que el usuario puede cambiar; si no, solo lectura. */
export function PaginaCotizacion() {
  const { id } = useParams()
  const aviso = useAvisoDeNavegacion()

  const consulta = useQuery({
    queryKey: ['cotizacion', Number(id)],
    queryFn: async () => (await api<{ cotizacion: DetalleCotizacion }>(`/cotizaciones/${id}`)).cotizacion,
  })

  if (consulta.isPending) return <p role="status">Cargando…</p>
  if (consulta.isError) {
    // No existe o no es de este vendedor: la API responde 404 en ambos casos (D21).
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

  const cotizacion = consulta.data
  const estado = estadoLegible(cotizacion.estado)

  return (
    <>
      <Volver />
      <header className="cabecera">
        <h1>
          Cotización <span className="rotulo">{cotizacion.numero}</span>{' '}
          <span className={`etiqueta etiqueta--${estado.tono}`}>{estado.texto}</span>
        </h1>
        <p className="cabecera__nota">
          Creada el {formatoFechaHora(cotizacion.creadaEn)} · Vendedor: {cotizacion.vendedor.nombre}
          {cotizacion.aprobadaEn && <> · Aprobada el {formatoFechaHora(cotizacion.aprobadaEn)}</>}
        </p>
        {cotizacion.orden && (
          <p className="cabecera__nota">
            Generó la orden de pedido{' '}
            <Link className="enlace rotulo" to={`/ordenes/${cotizacion.orden.id}`}>
              {cotizacion.orden.numero}
            </Link>
            .
          </p>
        )}
      </header>

      {cotizacion.puedeEditar ? (
        // `key`: al pasar de una cotización a otra el editor empieza de cero.
        <EditorCotizacion key={cotizacion.id} inicial={cotizacion} avisoInicial={aviso} />
      ) : (
        <>
          {aviso && (
            <p className="mensaje mensaje--ok" role="status">
              {aviso}
            </p>
          )}
          {cotizacion.estado === 'COT_BORRADOR' && (
            <p className="mensaje mensaje--neutro">Esta cotización está en borrador. Solo su vendedor puede editarla o aprobarla.</p>
          )}
          {cotizacion.estado !== 'COT_ANULADA' && (
            <div className="acciones acciones--proforma">
              <BotonDescarga ruta={`/cotizaciones/${cotizacion.id}/proforma`}>Descargar proforma (PDF)</BotonDescarga>
              {cotizacion.puedeEnviar && <EnviarProforma cotizacion={cotizacion} />}
            </div>
          )}
          <DetalleDocumento documento={cotizacion} />
          <CondicionesCotizacion condiciones={cotizacion.condiciones} />
        </>
      )}
    </>
  )
}
