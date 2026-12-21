import { NavLink, Outlet } from 'react-router'
import { puede, useCerrarSesion, useUsuario } from '../features/auth/sesion.ts'
import { Campana } from '../features/notificaciones/Campana.tsx'
import { Logo } from '../shared/Logo.tsx'
import { NOMBRE_ROL } from '../shared/tipos.ts'
import { seccionesDe } from './navegacion.ts'
import './Estructura.css'

const claseEnlace = ({ isActive }: { isActive: boolean }) => (isActive ? 'menu__enlace menu__enlace--activo' : 'menu__enlace')

/** Marco de la aplicación: menú según los permisos del usuario + la pantalla actual. */
export function Estructura() {
  const usuario = useUsuario()
  const cerrarSesion = useCerrarSesion()

  return (
    <div className="estructura">
      <header className="barra">
        <p className="barra__marca">
          <Logo className="barra__logo" /> ERP
        </p>

        <nav className="menu" aria-label="Secciones">
          <NavLink to="/" end className={claseEnlace}>
            Inicio
          </NavLink>
          {seccionesDe(usuario).map((seccion) => (
            <NavLink key={seccion.ruta} to={seccion.ruta} className={claseEnlace}>
              {seccion.titulo}
            </NavLink>
          ))}
          {puede(usuario, 'notificacion.recibir') && <Campana />}
        </nav>

        <div className="barra__usuario">
          <p className="barra__nombre">{usuario.nombre}</p>
          <p className="barra__roles">{usuario.roles.map((rol) => NOMBRE_ROL[rol]).join(', ')}</p>
          <button
            type="button"
            className="boton boton--sobre-tinta"
            disabled={cerrarSesion.isPending}
            onClick={() => cerrarSesion.mutate()}
          >
            Cerrar sesión
          </button>
        </div>
      </header>

      <main className="contenido">
        <Outlet />
      </main>
    </div>
  )
}
