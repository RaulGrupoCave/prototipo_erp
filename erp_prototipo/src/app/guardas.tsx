import type { ReactNode } from 'react'
import { Link, Navigate, Outlet, useLocation } from 'react-router'
import { puede, useSesion, useUsuario } from '../features/auth/sesion.ts'
import { mensajeDe } from '../shared/api.ts'
import type { CodigoPermiso } from '../shared/tipos.ts'

export function PantallaDeEspera() {
  return (
    <div className="pantalla-centrada" role="status">
      <p>Cargando…</p>
    </div>
  )
}

/** Deja pasar solo con sesión; si no la hay, lleva al login y recuerda a dónde se quería ir. */
export function RequiereSesion() {
  const sesion = useSesion()
  const ubicacion = useLocation()

  if (sesion.isPending) return <PantallaDeEspera />
  if (sesion.isError) {
    return (
      <div className="pantalla-centrada">
        <div>
          <h1>No se pudo abrir la aplicación</h1>
          <p role="alert">{mensajeDe(sesion.error)}</p>
          <button type="button" className="boton boton--principal" onClick={() => void sesion.refetch()}>
            Reintentar
          </button>
        </div>
      </div>
    )
  }
  if (!sesion.data) {
    return <Navigate to="/login" replace state={{ desde: ubicacion.pathname + ubicacion.search }} />
  }
  return <Outlet />
}

/** Muestra la pantalla solo si el usuario tiene alguno de los permisos; si no, "Sin acceso". */
export function RequierePermiso({ algunoDe, children }: { algunoDe: CodigoPermiso[]; children: ReactNode }) {
  const usuario = useUsuario()
  return puede(usuario, ...algunoDe) ? children : <SinAcceso />
}

export function SinAcceso() {
  return (
    <section className="aviso-pagina">
      <h1>No tienes acceso a esta sección</h1>
      <p>Tu usuario no tiene el permiso necesario. Si lo necesitas, pídeselo a un administrador.</p>
      <Link className="boton" to="/">
        Ir al inicio
      </Link>
    </section>
  )
}

export function NoEncontrada() {
  return (
    <section className="aviso-pagina">
      <h1>Esta página no existe</h1>
      <p>Revisa la dirección o vuelve al inicio.</p>
      <Link className="boton" to="/">
        Ir al inicio
      </Link>
    </section>
  )
}
