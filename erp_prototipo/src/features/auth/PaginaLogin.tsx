import { type FormEvent, useState } from 'react'
import { Navigate, useLocation } from 'react-router'
import { PantallaDeEspera } from '../../app/guardas.tsx'
import { camposDe, mensajeDe } from '../../shared/api.ts'
import { Logo } from '../../shared/Logo.tsx'
import { useIniciarSesion, useSesion } from './sesion.ts'
import './PaginaLogin.css'

export function PaginaLogin() {
  const sesion = useSesion()
  const iniciar = useIniciarSesion()
  const ubicacion = useLocation()
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')

  if (sesion.isPending) return <PantallaDeEspera />
  if (sesion.data) {
    // Ya hay sesión: se vuelve a la pantalla que se quería abrir antes del login.
    const desde = (ubicacion.state as { desde?: string } | null)?.desde
    return <Navigate to={desde?.startsWith('/') ? desde : '/'} replace />
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    iniciar.mutate({ username, password })
  }

  const campos = camposDe(iniciar.error)
  const errorGeneral = iniciar.isError && Object.keys(campos).length === 0 ? mensajeDe(iniciar.error) : null

  return (
    <div className="login">
      <main className="login__hoja">
        <p className="login__marca">
          <Logo className="login__logo" /> ERP
        </p>
        <h1 className="login__titulo">Inicia sesión</h1>

        <form onSubmit={enviar} noValidate>
          <div className="campo">
            <label htmlFor="login-usuario">Usuario</label>
            <input
              id="login-usuario"
              name="username"
              autoComplete="username"
              autoCapitalize="none"
              spellCheck={false}
              autoFocus
              required
              value={username}
              onChange={(evento) => setUsername(evento.target.value)}
              aria-invalid={campos.username ? true : undefined}
              aria-describedby={campos.username ? 'login-usuario-error' : undefined}
            />
            {campos.username && (
              <p className="campo__error" id="login-usuario-error">
                {campos.username}
              </p>
            )}
          </div>

          <div className="campo">
            <label htmlFor="login-clave">Contraseña</label>
            <input
              id="login-clave"
              name="password"
              type="password"
              autoComplete="current-password"
              required
              value={password}
              onChange={(evento) => setPassword(evento.target.value)}
              aria-invalid={campos.password ? true : undefined}
              aria-describedby={campos.password ? 'login-clave-error' : undefined}
            />
            {campos.password && (
              <p className="campo__error" id="login-clave-error">
                {campos.password}
              </p>
            )}
          </div>

          {errorGeneral && (
            <p className="mensaje mensaje--error" role="alert">
              {errorGeneral}
            </p>
          )}

          <button type="submit" className="boton boton--principal login__entrar" disabled={iniciar.isPending}>
            {iniciar.isPending ? 'Ingresando…' : 'Iniciar sesión'}
          </button>
        </form>
      </main>
    </div>
  )
}
