import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { api, camposDe, mensajeDe } from '../../shared/api.ts'
import { Dialogo } from '../../shared/Dialogo.tsx'
import type { OrdenDeEmpaque } from '../../shared/tipos.ts'
import { enUnidades } from './bodega.ts'

interface Props {
  empaque: OrdenDeEmpaque
  /** Llega la pantalla ya actualizada por la API, con el despacho registrado. */
  alDespachar: (actualizada: OrdenDeEmpaque) => void
  /** La orden cambió mientras tanto (otro usuario la despachó): hay que volver a pedirla. */
  alQuedarDesfasada: () => void
}

/**
 * Registro del despacho (PLAN 8.4, D19): transportista y número de guía. Al guardarlo la
 * orden queda despachada y ya no cambia: por eso se pide confirmación.
 */
export function FormularioDespacho({ empaque, alDespachar, alQuedarDesfasada }: Props) {
  const id = useId()
  const { orden, totales } = empaque
  const [transportista, setTransportista] = useState('')
  const [numeroGuia, setNumeroGuia] = useState('')
  const [observacion, setObservacion] = useState('')
  const [confirmando, setConfirmando] = useState(false)

  const despachar = useMutation({
    mutationFn: async () =>
      (
        await api<{ empaque: OrdenDeEmpaque }>(`/ordenes/${orden.id}/despacho`, {
          metodo: 'POST',
          cuerpo: { transportista, numeroGuia, observacion },
        })
      ).empaque,
    onSuccess: alDespachar,
    onError: (error) => {
      // Sin errores de campo, el problema es de la orden (ya despachada, sin aprobación…).
      if (Object.keys(camposDe(error)).length === 0) alQuedarDesfasada()
    },
    onSettled: () => setConfirmando(false),
  })

  /** Al corregir un dato se quitan los errores de la respuesta anterior. */
  function alEditar(guardar: (valor: string) => void) {
    return (valor: string) => {
      if (despachar.isError) despachar.reset()
      guardar(valor)
    }
  }

  const campos = camposDe(despachar.error)
  const errorGeneral = despachar.isError && Object.keys(campos).length === 0 ? mensajeDe(despachar.error) : null
  const conError = (campo: string) => (campos[campo] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${campo}-error` } : {})
  const error = (campo: string) =>
    campos[campo] && (
      <p className="campo__error" id={`${id}-${campo}-error`}>
        {campos[campo]}
      </p>
    )

  return (
    <form className="empaque__formulario" onSubmit={(evento) => evento.preventDefault()} noValidate>
      <div className="campo">
        <label htmlFor={`${id}-transportista`}>Transportista</label>
        <input
          id={`${id}-transportista`}
          autoComplete="off"
          maxLength={100}
          value={transportista}
          onChange={(evento) => alEditar(setTransportista)(evento.target.value)}
          aria-describedby={`${id}-transportista-ayuda`}
          {...conError('transportista')}
        />
        <p className="campo__ayuda" id={`${id}-transportista-ayuda`}>
          Empresa o persona que lleva el pedido.
        </p>
        {error('transportista')}
      </div>

      <div className="campo">
        <label htmlFor={`${id}-numeroGuia`}>Número de guía</label>
        <input
          id={`${id}-numeroGuia`}
          className="rotulo"
          autoComplete="off"
          maxLength={60}
          value={numeroGuia}
          onChange={(evento) => alEditar(setNumeroGuia)(evento.target.value)}
          {...conError('numeroGuia')}
        />
        {error('numeroGuia')}
      </div>

      <div className="campo">
        <label htmlFor={`${id}-observacion`}>Observación (opcional)</label>
        <textarea
          id={`${id}-observacion`}
          rows={2}
          maxLength={500}
          value={observacion}
          onChange={(evento) => alEditar(setObservacion)(evento.target.value)}
          {...conError('observacion')}
        />
        {error('observacion')}
      </div>

      {errorGeneral && (
        <p className="mensaje mensaje--error" role="alert">
          {errorGeneral}
        </p>
      )}

      <div className="acciones acciones--columna">
        <button type="button" className="boton boton--principal" disabled={despachar.isPending} onClick={() => setConfirmando(true)}>
          Registrar despacho
        </button>
      </div>
      <p className="campo__ayuda">Regístralo cuando el pedido esté empacado y entregado al transportista.</p>

      {confirmando && (
        <Dialogo titulo={`¿Despachar la orden ${orden.numero}?`} alCerrar={() => setConfirmando(false)}>
          <div className="dialogo--bodega">
            <dl className="ficha">
              <div>
                <dt>Transportista</dt>
                <dd>{transportista.trim() || '—'}</dd>
              </div>
              <div>
                <dt>Número de guía</dt>
                <dd className="rotulo">{numeroGuia.trim() || '—'}</dd>
              </div>
              <div>
                <dt>Sale</dt>
                <dd>
                  {enUnidades(totales.unidades)}
                  {totales.boxes > 0 && `, ${totales.boxes} Posi Box`}
                </dd>
              </div>
            </dl>
          </div>
          <p className="campo__ayuda">
            La orden quedará despachada. Revisa los datos: el despacho no se corrige ni se anula desde la aplicación.
          </p>
          <div className="dialogo__acciones">
            <button type="button" className="boton" disabled={despachar.isPending} onClick={() => setConfirmando(false)}>
              Seguir revisando
            </button>
            <button type="button" className="boton boton--principal" disabled={despachar.isPending} onClick={() => despachar.mutate()}>
              {despachar.isPending ? 'Registrando…' : 'Registrar despacho'}
            </button>
          </div>
        </Dialogo>
      )}
    </form>
  )
}
