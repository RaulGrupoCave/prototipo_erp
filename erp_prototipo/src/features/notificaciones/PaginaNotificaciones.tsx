import { Link } from 'react-router'
import { mensajeDe } from '../../shared/api.ts'
import { formatoFechaHora } from '../../shared/formato.ts'
import { useUsuario } from '../auth/sesion.ts'
import { destinoDe, useMarcarLeida, useMarcarTodasLeidas, useNotificaciones } from './notificaciones.ts'
import './notificaciones.css'

/** `/notificaciones`: los avisos del usuario, del más reciente al más antiguo (PLAN 5.5). */
export function PaginaNotificaciones() {
  const usuario = useUsuario()
  const consulta = useNotificaciones()
  const marcarLeida = useMarcarLeida()
  const marcarTodas = useMarcarTodasLeidas()

  const noLeidas = consulta.data?.noLeidas ?? 0
  const errorDeAccion = marcarLeida.error ?? marcarTodas.error

  return (
    <>
      <header className="cabecera cabecera--con-accion">
        <div>
          <h1>Notificaciones</h1>
          <p className="cabecera__nota">
            {consulta.data
              ? noLeidas === 0
                ? 'No tienes notificaciones sin leer.'
                : noLeidas === 1
                  ? 'Tienes 1 notificación sin leer.'
                  : `Tienes ${noLeidas} notificaciones sin leer.`
              : 'Avisos del ERP para tu usuario.'}
          </p>
        </div>
        {noLeidas > 0 && (
          <button type="button" className="boton" disabled={marcarTodas.isPending} onClick={() => marcarTodas.mutate()}>
            Marcar todas como leídas
          </button>
        )}
      </header>

      {errorDeAccion && (
        <p className="mensaje mensaje--error" role="alert">
          {mensajeDe(errorDeAccion)}
        </p>
      )}

      {consulta.isPending && <p role="status">Cargando…</p>}

      {consulta.isError && (
        <div className="mensaje mensaje--error" role="alert">
          <p>{mensajeDe(consulta.error)}</p>
          <button type="button" className="boton" onClick={() => void consulta.refetch()}>
            Reintentar
          </button>
        </div>
      )}

      {consulta.data && consulta.data.notificaciones.length === 0 && (
        <p className="vacio">Todavía no tienes notificaciones. Aquí aparecerán los avisos que necesiten tu atención.</p>
      )}

      {consulta.data && consulta.data.notificaciones.length > 0 && (
        <ul className="avisos">
          {consulta.data.notificaciones.map((notificacion) => {
            const destino = destinoDe(notificacion, usuario)
            return (
              <li key={notificacion.id} className={notificacion.leida ? 'aviso' : 'aviso aviso--nuevo'}>
                <div className="aviso__texto">
                  <h2 className="aviso__titulo">
                    {!notificacion.leida && <span className="etiqueta etiqueta--aviso">Sin leer</span>} {notificacion.titulo}
                  </h2>
                  <p>{notificacion.mensaje}</p>
                  <p className="aviso__fecha">{formatoFechaHora(notificacion.creadaEn)}</p>
                </div>
                <div className="acciones aviso__acciones">
                  {destino && (
                    <Link
                      className="boton boton--chico boton--principal"
                      to={destino.ruta}
                      // Abrir el documento cuenta como haber leído el aviso.
                      onClick={() => {
                        if (!notificacion.leida) marcarLeida.mutate(notificacion.id)
                      }}
                    >
                      {destino.texto}
                    </Link>
                  )}
                  {!notificacion.leida && (
                    <button
                      type="button"
                      className="boton boton--chico"
                      disabled={marcarLeida.isPending}
                      onClick={() => marcarLeida.mutate(notificacion.id)}
                    >
                      Marcar como leída
                    </button>
                  )}
                </div>
              </li>
            )
          })}
        </ul>
      )}
    </>
  )
}
