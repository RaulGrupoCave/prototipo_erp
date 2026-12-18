import { Link } from 'react-router'
import { mensajeDe } from './api.ts'
import { estadoLegible, formatoDinero, formatoFecha } from './formato.ts'
import type { ResumenDocumento } from './tipos.ts'

interface Props {
  /** Nombre accesible de la tabla. */
  titulo: string
  documentos: ResumenDocumento[] | undefined
  cargando: boolean
  error: unknown
  alReintentar: () => void
  /** Qué decir cuando no hay nada que mostrar. */
  vacio: string
  /** Dirección de la pantalla de cada documento; su número enlaza ahí. */
  rutaDe: (documento: ResumenDocumento) => string
}

/** Listado de cotizaciones u órdenes de pedido. */
export function TablaDocumentos({ titulo, documentos, cargando, error, alReintentar, vacio, rutaDe }: Props) {
  if (cargando) return <p role="status">Cargando…</p>

  if (error || !documentos) {
    return (
      <div className="mensaje mensaje--error" role="alert">
        <p>{mensajeDe(error)}</p>
        <button type="button" className="boton" onClick={alReintentar}>
          Reintentar
        </button>
      </div>
    )
  }

  if (documentos.length === 0) return <p className="vacio">{vacio}</p>

  return (
    <div className="tabla-contenedor">
      <table className="tabla" aria-label={titulo}>
        <thead>
          <tr>
            <th scope="col">Número</th>
            <th scope="col">Cliente</th>
            <th scope="col">Vendedor</th>
            <th scope="col">Estado</th>
            <th scope="col">Fecha</th>
            <th scope="col" className="tabla__numero">
              Total
            </th>
          </tr>
        </thead>
        <tbody>
          {documentos.map((documento) => {
            const estado = estadoLegible(documento.estado)
            return (
              <tr key={documento.id}>
                <th scope="row" className="rotulo">
                  <Link className="enlace" to={rutaDe(documento)}>
                    {documento.numero}
                  </Link>
                </th>
                <td>
                  {documento.cliente.nombre}
                  <span className="tabla__secundario">{documento.cliente.identificacion}</span>
                </td>
                <td>{documento.vendedor.nombre}</td>
                <td>
                  <span className={`etiqueta etiqueta--${estado.tono}`}>{estado.texto}</span>
                </td>
                <td>{formatoFecha(documento.creadaEn)}</td>
                <td className="tabla__numero">{formatoDinero(documento.totalPagar)}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
