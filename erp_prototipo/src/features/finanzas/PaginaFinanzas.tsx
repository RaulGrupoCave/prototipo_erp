import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { api, mensajeDe } from '../../shared/api.ts'
import { estadoLegible, formatoDinero, formatoFecha } from '../../shared/formato.ts'
import type { OrdenEnFinanzas } from '../../shared/tipos.ts'
import { NOMBRE_CONDICION } from '../contabilidad/contabilidad.ts'
import { CLAVE_BANDEJA_FINANZAS, ESTADO_PAGO, rutaDePagos } from './finanzas.ts'
import './finanzas.css'

/** Las tres partes de la bandeja, en el orden en que Finanzas las atiende. */
const GRUPOS: { grupo: OrdenEnFinanzas['grupo']; titulo: string; nota: string }[] = [
  {
    grupo: 'POR_APROBAR',
    titulo: 'Por aprobar',
    nota: 'Contabilidad ya registró al cliente. Registra los pagos recibidos y decide si se puede despachar.',
  },
  {
    grupo: 'RECHAZADA',
    titulo: 'Despacho rechazado',
    nota: 'Rechazaste su despacho. Puedes aprobarlo cuando corresponda.',
  },
  {
    grupo: 'CON_SALDO',
    titulo: 'Aprobadas con saldo por cobrar',
    nota: 'Su despacho ya está aprobado, pero falta registrar pagos.',
  },
]

/**
 * `/finanzas`: bandeja de Finanzas (PLAN 7.1). Órdenes con el cliente ya registrado, con
 * su condición de pago y su saldo pendiente, de la más antigua a la más nueva.
 */
export function PaginaFinanzas() {
  const consulta = useQuery({
    queryKey: CLAVE_BANDEJA_FINANZAS,
    queryFn: async () => (await api<{ ordenes: OrdenEnFinanzas[] }>('/finanzas/ordenes')).ordenes,
    // Es una bandeja de trabajo: al volver a ella se pregunta de nuevo qué hay pendiente.
    staleTime: 0,
  })
  const ordenes = consulta.data ?? []
  const porAprobar = ordenes.filter((orden) => orden.grupo === 'POR_APROBAR').length

  return (
    <>
      <header className="cabecera">
        <h1>Pagos y despacho</h1>
        <p className="cabecera__nota">
          Registra los pagos de cada orden y aprueba su despacho cuando lo decidas: el saldo pendiente es solo informativo.
          {consulta.isSuccess && porAprobar > 0 && (
            <>
              {' '}
              <strong>{porAprobar === 1 ? 'Hay 1 orden por aprobar.' : `Hay ${porAprobar} órdenes por aprobar.`}</strong>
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
          No hay órdenes por atender. Cuando Contabilidad registre al cliente de una orden, aparecerá aquí.
        </p>
      )}

      {consulta.isSuccess &&
        GRUPOS.map(({ grupo, titulo, nota }) => {
          const delGrupo = ordenes.filter((orden) => orden.grupo === grupo)
          if (delGrupo.length === 0) return null
          return (
            <section key={grupo} className="bandeja-grupo" aria-labelledby={`titulo-${grupo}`}>
              <h2 id={`titulo-${grupo}`}>
                {titulo} <span className="bandeja-grupo__cuenta">({delGrupo.length})</span>
              </h2>
              <p className="campo__ayuda panel__nota">{nota}</p>
              <TablaDeFinanzas titulo={titulo} ordenes={delGrupo} />
            </section>
          )
        })}
    </>
  )
}

function TablaDeFinanzas({ titulo, ordenes }: { titulo: string; ordenes: OrdenEnFinanzas[] }) {
  return (
    <div className="tabla-contenedor">
      <table className="tabla" aria-label={titulo}>
        <thead>
          <tr>
            <th scope="col">Número</th>
            <th scope="col">Cliente</th>
            <th scope="col">Condición de pago</th>
            <th scope="col">Estado</th>
            <th scope="col" className="tabla__numero">
              Total
            </th>
            <th scope="col" className="tabla__numero">
              Pagado
            </th>
            <th scope="col" className="tabla__numero">
              Saldo
            </th>
          </tr>
        </thead>
        <tbody>
          {ordenes.map((orden) => {
            const estado = estadoLegible(orden.estado)
            const pago = ESTADO_PAGO[orden.estadoPago]
            return (
              <tr key={orden.id}>
                <th scope="row" className="rotulo">
                  <Link className="enlace" to={rutaDePagos(orden.id)}>
                    {orden.numero}
                  </Link>
                  <span className="tabla__secundario">{formatoFecha(orden.creadaEn)}</span>
                </th>
                <td className="bandeja__cliente">{orden.cliente.nombre}</td>
                <td>{NOMBRE_CONDICION[orden.condicionPago]}</td>
                <td>
                  <span className={`etiqueta etiqueta--${estado.tono}`}>{estado.texto}</span>
                </td>
                <td className="tabla__numero">{formatoDinero(orden.totalPagar)}</td>
                <td className="tabla__numero">
                  {formatoDinero(orden.totalPagado)}
                  <span className="tabla__secundario">{pago.texto}</span>
                </td>
                <td className="tabla__numero">
                  <strong>{formatoDinero(orden.saldoPendiente)}</strong>
                </td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}
