import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { api, mensajeDe } from '../../shared/api.ts'
import { Dialogo } from '../../shared/Dialogo.tsx'
import { formatoFechaHora } from '../../shared/formato.ts'
import { NOMBRE_ROL, type Rol, type UsuarioAdmin } from '../../shared/tipos.ts'
import { useRefrescarSesion, useUsuario } from '../auth/sesion.ts'
import { FormularioUsuario } from './FormularioUsuario.tsx'

/** `null` = formulario cerrado; `'nuevo'` = alta; un usuario = edición. */
type Edicion = null | 'nuevo' | UsuarioAdmin

function estadoDe(usuario: UsuarioAdmin): { texto: string; tono: 'ok' | 'error' | 'neutro' } {
  if (!usuario.activo) return { texto: 'Inactivo', tono: 'neutro' }
  if (usuario.bloqueado) return { texto: 'Bloqueado', tono: 'error' }
  return { texto: 'Activo', tono: 'ok' }
}

export function PaginaUsuarios() {
  const yo = useUsuario()
  const consultas = useQueryClient()
  const refrescarSesion = useRefrescarSesion()
  const [edicion, setEdicion] = useState<Edicion>(null)
  const [aviso, setAviso] = useState<string | null>(null)

  const usuarios = useQuery({
    queryKey: ['usuarios'],
    queryFn: async () => (await api<{ usuarios: UsuarioAdmin[] }>('/usuarios')).usuarios,
  })
  const roles = useQuery({
    queryKey: ['roles'],
    queryFn: async () => (await api<{ roles: Rol[] }>('/roles')).roles,
    staleTime: Infinity,
  })

  const desbloquear = useMutation({
    mutationFn: (usuario: UsuarioAdmin) =>
      api<{ usuario: UsuarioAdmin }>(`/usuarios/${usuario.id}/desbloquear`, { metodo: 'POST' }),
    onSuccess: ({ usuario }) => {
      setAviso(`${usuario.nombre} ya puede volver a iniciar sesión.`)
      void consultas.invalidateQueries({ queryKey: ['usuarios'] })
    },
  })

  function alGuardar(guardado: UsuarioAdmin) {
    setAviso(edicion === 'nuevo' ? `Se creó el usuario ${guardado.username}.` : `Se guardaron los cambios de ${guardado.nombre}.`)
    setEdicion(null)
    void consultas.invalidateQueries({ queryKey: ['usuarios'] })
    // Si el administrador se editó a sí mismo, su nombre y su menú pueden haber cambiado.
    if (guardado.id === yo.id) void refrescarSesion()
  }

  function abrir(nueva: Edicion) {
    setAviso(null)
    desbloquear.reset()
    setEdicion(nueva)
  }

  const errorDeCarga = usuarios.error ?? roles.error

  return (
    <>
      <header className="cabecera cabecera--con-accion">
        <div>
          <h1>Usuarios</h1>
          <p className="cabecera__nota">Quién entra al sistema y con qué roles.</p>
        </div>
        <button type="button" className="boton boton--principal" disabled={!roles.data} onClick={() => abrir('nuevo')}>
          Nuevo usuario
        </button>
      </header>

      {aviso && (
        <p className="mensaje mensaje--ok" role="status">
          {aviso}
        </p>
      )}
      {desbloquear.isError && (
        <p className="mensaje mensaje--error" role="alert">
          {mensajeDe(desbloquear.error)}
        </p>
      )}

      {usuarios.isPending || roles.isPending ? (
        <p role="status">Cargando…</p>
      ) : errorDeCarga || !usuarios.data ? (
        <div className="mensaje mensaje--error" role="alert">
          <p>{mensajeDe(errorDeCarga)}</p>
          <button
            type="button"
            className="boton"
            onClick={() => {
              void usuarios.refetch()
              void roles.refetch()
            }}
          >
            Reintentar
          </button>
        </div>
      ) : (
        <div className="tabla-contenedor">
          <table className="tabla" aria-label="Usuarios">
            <thead>
              <tr>
                <th scope="col">Usuario</th>
                <th scope="col">Correo</th>
                <th scope="col">Roles</th>
                <th scope="col">Estado</th>
                <th scope="col">Último ingreso</th>
                <th scope="col">
                  <span className="solo-lectores">Acciones</span>
                </th>
              </tr>
            </thead>
            <tbody>
              {usuarios.data.map((usuario) => {
                const estado = estadoDe(usuario)
                return (
                  <tr key={usuario.id}>
                    <th scope="row">
                      {usuario.nombre}
                      <span className="tabla__secundario rotulo">{usuario.username}</span>
                    </th>
                    <td>{usuario.email}</td>
                    <td>
                      <ul className="lista-roles">
                        {usuario.roles.map((rol) => (
                          <li key={rol}>{NOMBRE_ROL[rol]}</li>
                        ))}
                      </ul>
                    </td>
                    <td>
                      <span className={`etiqueta etiqueta--${estado.tono}`}>{estado.texto}</span>
                    </td>
                    <td>{usuario.ultimoLogin ? formatoFechaHora(usuario.ultimoLogin) : 'Nunca'}</td>
                    <td className="tabla__acciones">
                      {usuario.bloqueado && (
                        <button
                          type="button"
                          className="boton boton--chico"
                          disabled={desbloquear.isPending}
                          onClick={() => {
                            setAviso(null)
                            desbloquear.mutate(usuario)
                          }}
                        >
                          Desbloquear<span className="solo-lectores"> a {usuario.nombre}</span>
                        </button>
                      )}
                      <button type="button" className="boton boton--chico" onClick={() => abrir(usuario)}>
                        Editar<span className="solo-lectores"> a {usuario.nombre}</span>
                      </button>
                    </td>
                  </tr>
                )
              })}
            </tbody>
          </table>
        </div>
      )}

      {edicion !== null && roles.data && (
        <Dialogo titulo={edicion === 'nuevo' ? 'Nuevo usuario' : `Editar a ${edicion.nombre}`} alCerrar={() => setEdicion(null)}>
          <FormularioUsuario
            usuario={edicion === 'nuevo' ? null : edicion}
            roles={roles.data}
            esElMismo={edicion !== 'nuevo' && edicion.id === yo.id}
            alGuardar={alGuardar}
            alCancelar={() => setEdicion(null)}
          />
        </Dialogo>
      )}
    </>
  )
}
