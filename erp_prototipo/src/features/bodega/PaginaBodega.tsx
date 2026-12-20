import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { api, mensajeDe } from '../../shared/api.ts'
import { formatoFechaHora } from '../../shared/formato.ts'
import type { OrdenPorDespachar } from '../../shared/tipos.ts'
import { CLAVE_BANDEJA_BODEGA, enUnidades, rutaDeEmpaque } from './bodega.ts'
import './bodega.css'

/**
 * `/bodega`: bandeja de Bodega (PLAN 8.1). Órdenes cuyo despacho ya aprobó Finanzas, de la
 * que más lleva esperando a la más reciente.
 */
export function PaginaBodega() {
  const consulta = useQuery({
    queryKey: CLAVE_BANDEJA_BODEGA,
    queryFn: async () => (await api<{ ordenes: OrdenPorDespachar[] }>('/bodega/ordenes')).ordenes,
    // Es una bandeja de trabajo: al volver a ella se pregunta de nuevo qué hay pendiente.
    staleTime: 0,
  })
  const ordenes = consulta.data ?? []

  return (
    <>
      <header className="cabecera">
        <h1>Despachos</h1>
        <p className="cabecera__nota">
          Órdenes con el despacho aprobado por Finanzas. Abre una para ver qué empacar y registrar la guía y el transportista.
          {consulta.isSuccess && ordenes.length > 0 && (
            <>
              {' '}
              <strong>{ordenes.length === 1 ? 'Hay 1 orden por despachar.' : `Hay ${ordenes.length} órdenes por despachar.`}</strong>
            </>
          )}
        </p>
      </header>

      {consulta.isPending && <p role="status">Cargando…</p>}

      {consulta.isError && (
        <div className="mensaje mensaje--error" role="alert">
          <p>{mensajeDe(consulta.error)}</p>
          <button type="button" className="boton" onClick={() => void consulta.refetch()}>
            Reintentar
          </button>
        </div>
      )}

      {consulta.isSuccess && ordenes.length === 0 && (
        <p className="vacio">
          No hay órdenes por despachar. Cuando Finanzas apruebe el despacho de una orden, aparecerá aquí. Las que ya despachaste
          están en <Link className="enlace" to="/ordenes">Órdenes de pedido</Link>.
        </p>
      )}

      {consulta.isSuccess && ordenes.length > 0 && (
        <div className="tabla-contenedor">
          <table className="tabla" aria-label="Órdenes por despachar">
            <thead>
              <tr>
                <th scope="col">Número</th>
                <th scope="col">Cliente</th>
                <th scope="col">Bodega</th>
                <th scope="col">Aprobado por Finanzas</th>
                <th scope="col" className="tabla__numero">
                  Para empacar
                </th>
              </tr>
            </thead>
            <tbody>
              {ordenes.map((orden) => (
                <tr key={orden.id}>
                  <th scope="row" className="rotulo">
                    <Link className="enlace" to={rutaDeEmpaque(orden.id)}>
                      {orden.numero}
                    </Link>
                  </th>
                  <td className="bodega__cliente">
                    {orden.cliente.nombre}
                    <span className="tabla__secundario">{orden.cliente.ciudad ?? 'Sin ciudad'}</span>
                  </td>
                  <td>
                    {orden.bodega ? (
                      <>
                        <span className="rotulo">{orden.bodega.codigo}</span>
                        <span className="tabla__secundario">{orden.bodega.nombre}</span>
                      </>
                    ) : (
                      '—'
                    )}
                  </td>
                  <td className="bodega__aprobacion">
                    {formatoFechaHora(orden.aprobacion.en)}
                    <span className="tabla__secundario">{orden.aprobacion.por}</span>
                    {orden.aprobacion.comentario && <span className="bodega__comentario">{orden.aprobacion.comentario}</span>}
                  </td>
                  <td className="tabla__numero">
                    {enUnidades(orden.unidades)}
                    {orden.boxes > 0 && <span className="tabla__secundario">{orden.boxes} Posi Box</span>}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  )
}
