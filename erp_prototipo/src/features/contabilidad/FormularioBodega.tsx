import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { api, camposDe, mensajeDe } from '../../shared/api.ts'
import type { Bodega, Opcion } from '../../shared/tipos.ts'

interface Props {
  /** Usuarios activos con el rol de Bodega: uno de ellos queda a cargo. */
  encargados: Opcion[]
  alCrear: (bodega: Bodega) => void
  alCancelar: () => void
}

/**
 * Alta de una bodega desde el registro del cliente (PLAN 6.2: "se pueden agregar más").
 * El código lo asigna el sistema. No es un `<form>`: vive dentro del formulario de registro.
 */
export function FormularioBodega({ encargados, alCrear, alCancelar }: Props) {
  const id = useId()
  const [nombre, setNombre] = useState('')
  const [direccion, setDireccion] = useState('')
  const [encargadoId, setEncargadoId] = useState(encargados.length === 1 ? String(encargados[0]?.id ?? '') : '')

  const crear = useMutation({
    mutationFn: async () =>
      (
        await api<{ bodega: Bodega }>('/bodegas', {
          metodo: 'POST',
          cuerpo: { nombre, direccion, encargadoUsuarioId: /^\d+$/.test(encargadoId) ? Number(encargadoId) : null },
        })
      ).bodega,
    onSuccess: alCrear,
  })

  /** Al corregir un dato se quitan los errores de la respuesta anterior. */
  function alEditar(guardarValor: (valor: string) => void) {
    return (valor: string) => {
      if (crear.isError) crear.reset()
      guardarValor(valor)
    }
  }

  const campos = camposDe(crear.error)
  const errorGeneral = crear.isError && Object.keys(campos).length === 0 ? mensajeDe(crear.error) : null
  const conError = (campo: string) =>
    campos[campo] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${campo}-error` } : {}
  const error = (campo: string) =>
    campos[campo] && (
      <p className="campo__error" id={`${id}-${campo}-error`}>
        {campos[campo]}
      </p>
    )

  if (encargados.length === 0) {
    return (
      <>
        <p className="mensaje mensaje--neutro">
          No hay usuarios activos con el rol de Bodega para ponerlos a cargo. Pide a un administrador que cree uno y vuelve a
          intentarlo.
        </p>
        <div className="dialogo__acciones">
          <button type="button" className="boton" onClick={alCancelar}>
            Cerrar
          </button>
        </div>
      </>
    )
  }

  return (
    <>
      <div className="campo">
        <label htmlFor={`${id}-nombre`}>Nombre</label>
        <input
          id={`${id}-nombre`}
          autoComplete="off"
          maxLength={120}
          value={nombre}
          onChange={(evento) => alEditar(setNombre)(evento.target.value)}
          aria-describedby={`${id}-nombre-ayuda`}
          {...conError('nombre')}
        />
        <p className="campo__ayuda" id={`${id}-nombre-ayuda`}>
          El código (BOD-…) lo asigna el sistema.
        </p>
        {error('nombre')}
      </div>

      <div className="campo">
        <label htmlFor={`${id}-direccion`}>Dirección (opcional)</label>
        <input
          id={`${id}-direccion`}
          autoComplete="off"
          maxLength={300}
          value={direccion}
          onChange={(evento) => alEditar(setDireccion)(evento.target.value)}
          {...conError('direccion')}
        />
        {error('direccion')}
      </div>

      <div className="campo">
        <label htmlFor={`${id}-encargado`}>Encargado</label>
        <select
          id={`${id}-encargado`}
          value={encargadoId}
          onChange={(evento) => alEditar(setEncargadoId)(evento.target.value)}
          aria-describedby={`${id}-encargado-ayuda`}
          {...conError('encargadoUsuarioId')}
        >
          <option value="">Elige al encargado…</option>
          {encargados.map((encargado) => (
            <option key={encargado.id} value={encargado.id}>
              {encargado.nombre}
            </option>
          ))}
        </select>
        <p className="campo__ayuda" id={`${id}-encargado-ayuda`}>
          Recibe el aviso y el correo cuando hay una orden por despachar.
        </p>
        {error('encargadoUsuarioId')}
      </div>

      {errorGeneral && (
        <p className="mensaje mensaje--error" role="alert">
          {errorGeneral}
        </p>
      )}

      <div className="dialogo__acciones">
        <button type="button" className="boton" onClick={alCancelar} disabled={crear.isPending}>
          Cancelar
        </button>
        <button type="button" className="boton boton--principal" disabled={crear.isPending} onClick={() => crear.mutate()}>
          {crear.isPending ? 'Creando…' : 'Crear bodega'}
        </button>
      </div>
    </>
  )
}
