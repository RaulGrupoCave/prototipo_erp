import { NavLink } from 'react-router'
import { RUTA_NOTIFICACIONES, useNotificaciones } from './notificaciones.ts'
import './notificaciones.css'

/** Campana del menú: lleva a las notificaciones y muestra cuántas hay sin leer. */
export function Campana() {
  const { data } = useNotificaciones()
  const noLeidas = data?.noLeidas ?? 0

  return (
    <NavLink
      to={RUTA_NOTIFICACIONES}
      className={({ isActive }) => (isActive ? 'menu__enlace menu__enlace--activo campana' : 'menu__enlace campana')}
    >
      <svg className="campana__icono" viewBox="0 0 24 24" width="18" height="18" aria-hidden="true">
        <path
          d="M12 3a6 6 0 0 0-6 6v3.6L4.3 16a1 1 0 0 0 .9 1.5h13.6a1 1 0 0 0 .9-1.5L18 12.6V9a6 6 0 0 0-6-6Zm-2.5 16a2.5 2.5 0 0 0 5 0"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.8"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span>Notificaciones</span>
      {noLeidas > 0 && (
        <span className="campana__contador">
          {noLeidas > 99 ? '99+' : noLeidas}
          <span className="solo-lectores"> sin leer</span>
        </span>
      )}
    </NavLink>
  )
}
