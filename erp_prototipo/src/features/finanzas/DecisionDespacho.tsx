import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { api, camposDe, mensajeDe } from '../../shared/api.ts'
import { Dialogo } from '../../shared/Dialogo.tsx'
import { formatoDinero } from '../../shared/formato.ts'
import type { AprobacionDespacho, FinanzasOrden } from '../../shared/tipos.ts'

interface Props {
  finanzas: FinanzasOrden
  /** Llega la pantalla ya actualizada por la API y lo que hay que contarle al usuario. */
  alDecidir: (actualizada: FinanzasOrden, aviso: string) => void
  /** Otro usuario decidió mientras tanto: hay que volver a pedir la orden. */
  alQuedarDesfasada: () => void
}

/**
 * Aprobar o rechazar el despacho (PLAN 7.3). Finanzas decide a su criterio: el saldo se
 * muestra, pero no impide aprobar (D34). Rechazar exige un comentario.
 */
export function DecisionDespacho({ finanzas, alDecidir, alQuedarDesfasada }: Props) {
  const id = useId()
  const { orden, bodega } = finanzas
  const [abierto, setAbierto] = useState<'APROBAR' | 'RECHAZAR' | null>(null)
  const [comentario, setComentario] = useState('')

  const alFallar = (error: unknown) => {
    if (Object.keys(camposDe(error)).length === 0) {
      setAbierto(null)
      alQuedarDesfasada()
    }
  }

  const aprobar = useMutation({
    mutationFn: () => api<AprobacionDespacho>(`/ordenes/${orden.id}/despacho/aprobar`, { metodo: 'POST', cuerpo: { comentario } }),
    onSuccess: ({ finanzas: actualizada, aviso }) => {
      setAbierto(null)
      const aQuien = aviso.encargado
        ? aviso.correoEnviado
          ? `Se avisó a ${aviso.encargado.nombre} con una notificación en la aplicación y un correo.`
          : `${aviso.encargado.nombre} ya tiene la notificación en la aplicación; su correo no salió y se reintentará solo.`
        : 'La bodega no tiene encargado: nadie recibió el aviso.'
      alDecidir(actualizada, `Se aprobó el despacho de la orden ${orden.numero}. ${aQuien}`)
    },
    onError: alFallar,
  })

  const rechazar = useMutation({
    mutationFn: () =>
      api<{ finanzas: FinanzasOrden }>(`/ordenes/${orden.id}/despacho/rechazar`, { metodo: 'POST', cuerpo: { comentario } }),
    onSuccess: ({ finanzas: actualizada }) => {
      setAbierto(null)
      alDecidir(actualizada, `Se rechazó el despacho de la orden ${orden.numero}. Podrás aprobarlo más adelante.`)
    },
    onError: alFallar,
  })

  function abrir(cual: 'APROBAR' | 'RECHAZAR') {
    aprobar.reset()
    rechazar.reset()
    setComentario('')
    setAbierto(cual)
  }

  const enCurso = abierto === 'APROBAR' ? aprobar : rechazar
  const errorDeCampo = camposDe(enCurso.error).comentario
  const errorSinCampo = aprobar.error ?? rechazar.error
  const haySaldo = finanzas.estadoPago !== 'PAGADO'

  if (!finanzas.puedeAprobar && !finanzas.puedeRechazar) return null

  return (
    <>
      {errorSinCampo && abierto === null && (
        <p className="mensaje mensaje--error" role="alert">
          {mensajeDe(errorSinCampo)}
        </p>
      )}

      <div className="acciones acciones--columna">
        {finanzas.puedeAprobar && (
          <button type="button" className="boton boton--principal" onClick={() => abrir('APROBAR')}>
            Aprobar despacho
          </button>
        )}
        {finanzas.puedeRechazar && (
          <button type="button" className="boton boton--peligro" onClick={() => abrir('RECHAZAR')}>
            Rechazar despacho
          </button>
        )}
      </div>
      <p className="campo__ayuda">
        {haySaldo
          ? 'Puedes aprobar aunque falte cobrar: el saldo es solo informativo.'
          : 'La orden está pagada por completo.'}{' '}
        Sin tu aprobación, Bodega no puede despachar.
      </p>

      {abierto && (
        <Dialogo
          titulo={abierto === 'APROBAR' ? `¿Aprobar el despacho de ${orden.numero}?` : `¿Rechazar el despacho de ${orden.numero}?`}
          alCerrar={() => setAbierto(null)}
        >
          <div className="dialogo--finanzas">
            {abierto === 'APROBAR' ? (
              <>
                <p>
                  {haySaldo ? (
                    <>
                      Quedan <strong>{formatoDinero(finanzas.saldoPendiente)}</strong> por cobrar de {formatoDinero(orden.totalPagar)}. La
                      orden se podrá despachar igual.
                    </>
                  ) : (
                    <>La orden está pagada por completo ({formatoDinero(orden.totalPagar)}).</>
                  )}
                </p>
                <p>
                  {bodega?.encargado ? (
                    <>
                      Se avisará a <strong>{bodega.encargado.nombre}</strong>, encargado de {bodega.nombre}, con una notificación en la
                      aplicación y un correo.
                    </>
                  ) : (
                    <>La bodega de esta orden no tiene encargado: nadie recibirá el aviso.</>
                  )}
                </p>
              </>
            ) : (
              <p>La orden quedará con el despacho rechazado y Bodega no podrá despacharla. Podrás aprobarlo más adelante.</p>
            )}
          </div>

          <div className="campo">
            <label htmlFor={`${id}-comentario`}>
              {abierto === 'APROBAR' ? 'Comentario para Bodega (opcional)' : 'Motivo del rechazo'}
            </label>
            <textarea
              id={`${id}-comentario`}
              rows={3}
              maxLength={500}
              value={comentario}
              onChange={(evento) => {
                if (enCurso.isError) enCurso.reset()
                setComentario(evento.target.value)
              }}
              {...(errorDeCampo ? { 'aria-invalid': true, 'aria-describedby': `${id}-comentario-error` } : {})}
            />
            {errorDeCampo && (
              <p className="campo__error" id={`${id}-comentario-error`}>
                {errorDeCampo}
              </p>
            )}
          </div>
          <p className="campo__ayuda">
            {abierto === 'APROBAR'
              ? 'Después de aprobar, el despacho ya no se puede rechazar desde la aplicación.'
              : 'El motivo queda en la orden: lo verán el vendedor y Contabilidad.'}
          </p>

          <div className="dialogo__acciones">
            <button type="button" className="boton" disabled={enCurso.isPending} onClick={() => setAbierto(null)}>
              Volver
            </button>
            {abierto === 'APROBAR' ? (
              <button type="button" className="boton boton--principal" disabled={aprobar.isPending} onClick={() => aprobar.mutate()}>
                {aprobar.isPending ? 'Aprobando…' : 'Aprobar despacho'}
              </button>
            ) : (
              <button type="button" className="boton boton--peligro" disabled={rechazar.isPending} onClick={() => rechazar.mutate()}>
                {rechazar.isPending ? 'Rechazando…' : 'Rechazar despacho'}
              </button>
            )}
          </div>
        </Dialogo>
      )}
    </>
  )
}
