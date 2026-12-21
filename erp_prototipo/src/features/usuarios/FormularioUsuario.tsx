import { useMutation } from '@tanstack/react-query'
import { type FormEvent, useId, useState } from 'react'
import { api, camposDe, mensajeDe } from '../../shared/api.ts'
import type { CodigoRol, Rol, UsuarioAdmin } from '../../shared/tipos.ts'

interface Props {
  /** `null` para crear un usuario; un usuario para editarlo. */
  usuario: UsuarioAdmin | null
  roles: Rol[]
  /** El administrador se está editando a sí mismo: no puede desactivarse ni quitarse su rol. */
  esElMismo: boolean
  alGuardar: (usuario: UsuarioAdmin) => void
  alCancelar: () => void
}

export function FormularioUsuario({ usuario, roles, esElMismo, alGuardar, alCancelar }: Props) {
  const id = useId()
  const esNuevo = usuario === null

  const [username, setUsername] = useState(usuario?.username ?? '')
  const [nombre, setNombre] = useState(usuario?.nombre ?? '')
  const [email, setEmail] = useState(usuario?.email ?? '')
  const [telefono, setTelefono] = useState(usuario?.telefono ?? '')
  const [password, setPassword] = useState('')
  const [elegidos, setElegidos] = useState<CodigoRol[]>(usuario?.roles ?? [])
  const [activo, setActivo] = useState(usuario?.activo ?? true)

  const guardar = useMutation({
    mutationFn: async () => {
      const comunes = { nombre, email, telefono, roles: elegidos }
      const respuesta = esNuevo
        ? await api<{ usuario: UsuarioAdmin }>('/usuarios', {
            metodo: 'POST',
            cuerpo: { ...comunes, username, password },
          })
        : await api<{ usuario: UsuarioAdmin }>(`/usuarios/${usuario.id}`, {
            metodo: 'PUT',
            // La contraseña solo se envía si se escribió una nueva.
            cuerpo: { ...comunes, activo, ...(password === '' ? {} : { password }) },
          })
      return respuesta.usuario
    },
    onSuccess: alGuardar,
  })

  /** Al corregir un dato se quitan los errores de la respuesta anterior. */
  function alEditar<T>(guardarValor: (valor: T) => void) {
    return (valor: T) => {
      if (guardar.isError) guardar.reset()
      guardarValor(valor)
    }
  }
  const cambiar = {
    username: alEditar(setUsername),
    nombre: alEditar(setNombre),
    email: alEditar(setEmail),
    telefono: alEditar(setTelefono),
    password: alEditar(setPassword),
    activo: alEditar(setActivo),
  }

  function enviar(evento: FormEvent) {
    evento.preventDefault()
    guardar.mutate()
  }

  function alternarRol(codigo: CodigoRol, marcado: boolean) {
    if (guardar.isError) guardar.reset()
    setElegidos((actuales) => (marcado ? [...actuales, codigo] : actuales.filter((rol) => rol !== codigo)))
  }

  const campos = camposDe(guardar.error)
  const errorGeneral = guardar.isError && Object.keys(campos).length === 0 ? mensajeDe(guardar.error) : null

  /** Atributos de accesibilidad de un campo con posible error. */
  const conError = (campo: string) =>
    campos[campo] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${campo}-error` } : {}

  const error = (campo: string) =>
    campos[campo] && (
      <p className="campo__error" id={`${id}-${campo}-error`}>
        {campos[campo]}
      </p>
    )

  return (
    <form onSubmit={enviar} noValidate>
      <div className="campo">
        <label htmlFor={`${id}-username`}>Usuario</label>
        <input
          id={`${id}-username`}
          autoComplete="off"
          autoCapitalize="none"
          spellCheck={false}
          value={username}
          onChange={(evento) => cambiar.username(evento.target.value)}
          readOnly={!esNuevo}
          aria-describedby={`${id}-username-ayuda`}
          {...conError('username')}
        />
        <p className="campo__ayuda" id={`${id}-username-ayuda`}>
          {esNuevo
            ? 'Con este nombre inicia sesión. De 3 a 30 letras minúsculas, números, punto o guion.'
            : 'El nombre de usuario no se puede cambiar.'}
        </p>
        {error('username')}
      </div>

      <div className="campo">
        <label htmlFor={`${id}-nombre`}>Nombre completo</label>
        <input
          id={`${id}-nombre`}
          autoComplete="off"
          value={nombre}
          onChange={(evento) => cambiar.nombre(evento.target.value)}
          {...conError('nombre')}
        />
        {error('nombre')}
      </div>

      <div className="campo">
        <label htmlFor={`${id}-email`}>Correo</label>
        <input
          id={`${id}-email`}
          type="email"
          autoComplete="off"
          value={email}
          onChange={(evento) => cambiar.email(evento.target.value)}
          aria-describedby={`${id}-email-ayuda`}
          {...conError('email')}
        />
        <p className="campo__ayuda" id={`${id}-email-ayuda`}>
          Aquí recibe los avisos del sistema.
        </p>
        {error('email')}
      </div>

      <div className="campo">
        <label htmlFor={`${id}-telefono`}>Teléfono (opcional)</label>
        <input
          id={`${id}-telefono`}
          type="tel"
          autoComplete="off"
          value={telefono}
          onChange={(evento) => cambiar.telefono(evento.target.value)}
          aria-describedby={`${id}-telefono-ayuda`}
          {...conError('telefono')}
        />
        <p className="campo__ayuda" id={`${id}-telefono-ayuda`}>
          Si es vendedor, sale en sus proformas.
        </p>
        {error('telefono')}
      </div>

      <div className="campo">
        <label htmlFor={`${id}-password`}>{esNuevo ? 'Contraseña' : 'Contraseña nueva (opcional)'}</label>
        <input
          id={`${id}-password`}
          type="password"
          autoComplete="new-password"
          value={password}
          onChange={(evento) => cambiar.password(evento.target.value)}
          aria-describedby={`${id}-password-ayuda`}
          {...conError('password')}
        />
        <p className="campo__ayuda" id={`${id}-password-ayuda`}>
          {esNuevo
            ? 'Mínimo 8 caracteres.'
            : 'Déjala vacía para no cambiarla. Si la cambias, se cierran las sesiones abiertas de este usuario.'}
        </p>
        {error('password')}
      </div>

      <fieldset className="campo campo--grupo" {...conError('roles')}>
        <legend>Roles</legend>
        <p className="campo__ayuda">Puede tener varios: sus permisos son la suma de todos.</p>
        {roles.map((rol) => (
          <label key={rol.codigo} className="opcion">
            <input
              type="checkbox"
              checked={elegidos.includes(rol.codigo)}
              disabled={esElMismo && rol.codigo === 'ADMIN'}
              onChange={(evento) => alternarRol(rol.codigo, evento.target.checked)}
            />
            {rol.nombre}
          </label>
        ))}
        {error('roles')}
      </fieldset>

      {!esNuevo && (
        <div className="campo">
          <label className="opcion">
            <input
              type="checkbox"
              checked={activo}
              disabled={esElMismo}
              onChange={(evento) => cambiar.activo(evento.target.checked)}
              {...conError('activo')}
            />
            Usuario activo
          </label>
          <p className="campo__ayuda">
            {esElMismo
              ? 'No puedes desactivar tu propio usuario ni quitarte el rol de Administrador.'
              : 'Un usuario inactivo no puede iniciar sesión. Sus cotizaciones y órdenes se conservan.'}
          </p>
          {error('activo')}
        </div>
      )}

      {errorGeneral && (
        <p className="mensaje mensaje--error" role="alert">
          {errorGeneral}
        </p>
      )}

      <div className="dialogo__acciones">
        <button type="button" className="boton" onClick={alCancelar} disabled={guardar.isPending}>
          Cancelar
        </button>
        <button type="submit" className="boton boton--principal" disabled={guardar.isPending}>
          {guardar.isPending ? 'Guardando…' : esNuevo ? 'Crear usuario' : 'Guardar cambios'}
        </button>
      </div>
    </form>
  )
}
