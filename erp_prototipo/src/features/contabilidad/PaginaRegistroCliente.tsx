import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { NoEncontrada } from '../../app/guardas.tsx'
import { api, ErrorApi, mensajeDe } from '../../shared/api.ts'
import { estadoLegible } from '../../shared/formato.ts'
import type { RegistroCliente } from '../../shared/tipos.ts'
import { claveDeRegistro } from './contabilidad.ts'
import { FormularioRegistro } from './FormularioRegistro.tsx'
import './contabilidad.css'

/** `/contabilidad/ordenes/:id`: Contabilidad registra al cliente de una orden de pedido (Fase 6). */
export function PaginaRegistroCliente() {
  const { id } = useParams()
  const ordenId = Number(id)

  const consulta = useQuery({
    queryKey: claveDeRegistro(ordenId),
    queryFn: async () => (await api<{ registro: RegistroCliente }>(`/ordenes/${id}/registro-cliente`)).registro,
    // El formulario parte de estos datos: no se vuelven a pedir solos mientras se llena.
    staleTime: Infinity,
    gcTime: 0,
    refetchOnWindowFocus: false,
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

  const registro = consulta.data
  const { orden } = registro
  const pendiente = orden.estado === 'OP_ENVIADA'
  const estado = estadoLegible(orden.estado)

  return (
    <>
      <p className="miga">
        <Link className="enlace" to="/contabilidad">
          ← Registro de clientes
        </Link>
      </p>
      <header className="cabecera">
        <h1>
          Registrar cliente <span className="rotulo">{orden.numero}</span>{' '}
          {!pendiente && <span className={`etiqueta etiqueta--${estado.tono}`}>{estado.texto}</span>}
        </h1>
        <p className="cabecera__nota">
          Vendedor: {registro.vendedor.nombre} · Cliente: {registro.cliente.razonSocial}
        </p>
      </header>

      {pendiente ? (
        <FormularioRegistro registro={registro} />
      ) : (
        <div className="mensaje mensaje--neutro" role="status">
          <p>El cliente de esta orden ya fue registrado por Contabilidad.</p>
          <Link className="boton" to={`/ordenes/${orden.id}`}>
            Ver la orden
          </Link>
        </div>
      )}
    </>
  )
}
