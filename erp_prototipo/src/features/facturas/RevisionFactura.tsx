import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { api, camposDe, mensajeDe } from '../../shared/api.ts'
import { Dialogo } from '../../shared/Dialogo.tsx'
import { formatoFechaHora } from '../../shared/formato.ts'
import type { DetalleFactura } from '../../shared/tipos.ts'
import { ESTADO_FACTURA, formatoDiferencia } from './facturas.ts'

interface Props {
  factura: DetalleFactura
  alRevisar: (actualizada: DetalleFactura, aviso: string) => void
  /** Otro usuario la revisó mientras tanto: hay que volver a pedirla. */
  alQuedarDesfasada: () => void
}

type Decision = 'CONFORME' | 'OBSERVADA'

/**
 * Decisión de Contabilidad sobre la factura (PLAN 9.8): CONFORME u OBSERVADA. El sistema
 * muestra las diferencias; la decisión es de quien revisa. Finanzas solo ve el resultado.
 */
export function RevisionFactura({ factura, alRevisar, alQuedarDesfasada }: Props) {
  const id = useId()
  const [abierto, setAbierto] = useState<Decision | null>(null)
  const [observacion, setObservacion] = useState('')
  const conciliacion = factura.conciliacion

  const revisar = useMutation({
    mutationFn: async (decision: Decision) =>
      (
        await api<{ factura: DetalleFactura }>(`/facturas-proveedor/${factura.id}/revision`, {
          metodo: 'POST',
          cuerpo: { decision, observacion },
        })
      ).factura,
    onSuccess: (actualizada, decision) => {
      setAbierto(null)
      alRevisar(
        actualizada,
        decision === 'CONFORME'
          ? `La factura ${factura.numeroFactura} quedó conforme.`
          : `La factura ${factura.numeroFactura} quedó observada. Cuando se resuelva, márcala conforme.`,
      )
    },
    onError: (error) => {
      if (Object.keys(camposDe(error)).length === 0) {
        setAbierto(null)
        alQuedarDesfasada()
      }
    },
  })

  function abrir(decision: Decision) {
    revisar.reset()
    setObservacion('')
    setAbierto(decision)
  }

  const revision = factura.revision
  const errorDeCampo = camposDe(revisar.error).observacion
  const exigeMotivo = abierto === 'OBSERVADA' || (conciliacion?.requiereObservacion ?? false)

  return (
    <section className="panel" aria-labelledby="titulo-revision">
      <h2 id="titulo-revision">Revisión de Contabilidad</h2>

      {revision ? (
        <>
          <p>
            <span className={`etiqueta etiqueta--${ESTADO_FACTURA[revision.estado].tono}`}>{ESTADO_FACTURA[revision.estado].texto}</span>{' '}
            {revision.por ?? '—'} · {formatoFechaHora(revision.en)}
          </p>
          {revision.observacion && <p className="decisiones__comentario">{revision.observacion}</p>}
        </>
      ) : (
        <p className="campo__ayuda">
          {factura.estado === 'SIN_ASOCIAR' ? 'Primero hay que asignarle su orden de pedido.' : 'Todavía no se revisa.'}
        </p>
      )}

      {revisar.isError && abierto === null && (
        <p className="mensaje mensaje--error" role="alert">
          {mensajeDe(revisar.error)}
        </p>
      )}

      {factura.puedeRevisar && (
        <div className="acciones">
          <button type="button" className="boton boton--principal" onClick={() => abrir('CONFORME')}>
            Marcar conforme
          </button>
          {factura.estado !== 'OBSERVADA' && (
            <button type="button" className="boton boton--peligro" onClick={() => abrir('OBSERVADA')}>
              Marcar observada
            </button>
          )}
        </div>
      )}

      {abierto && conciliacion && (
        <Dialogo
          titulo={abierto === 'CONFORME' ? `¿Dejar conforme la factura ${factura.numeroFactura}?` : `¿Observar la factura ${factura.numeroFactura}?`}
          alCerrar={() => setAbierto(null)}
        >
          <div className="dialogo--factura">
            <p>
              {conciliacion.coincide ? (
                'La factura coincide con los costos acordados, en el total y en cada producto.'
              ) : conciliacion.totalCoincide ? (
                <>
                  El total coincide con lo acordado, pero{' '}
                  {conciliacion.productosConDiferencia === 1 ? 'hay 1 producto' : `hay ${conciliacion.productosConDiferencia} productos`} con
                  diferencias.
                </>
              ) : (
                <>
                  La factura tiene una diferencia de <strong>{formatoDiferencia(conciliacion.diferencia)}</strong> contra lo acordado.
                </>
              )}
            </p>
          </div>

          <div className="campo">
            <label htmlFor={`${id}-observacion`}>
              {abierto === 'OBSERVADA' ? 'Qué se observa' : exigeMotivo ? 'Por qué queda conforme' : 'Observación (opcional)'}
            </label>
            <textarea
              id={`${id}-observacion`}
              rows={3}
              maxLength={500}
              value={observacion}
              onChange={(evento) => {
                if (revisar.isError) revisar.reset()
                setObservacion(evento.target.value)
              }}
              {...(errorDeCampo ? { 'aria-invalid': true, 'aria-describedby': `${id}-observacion-error` } : {})}
            />
            {errorDeCampo && (
              <p className="campo__error" id={`${id}-observacion-error`}>
                {errorDeCampo}
              </p>
            )}
          </div>
          <p className="campo__ayuda">
            {abierto === 'CONFORME'
              ? 'Una factura conforme ya no se vuelve a revisar desde la aplicación.'
              : 'Queda a la vista de Finanzas. Cuando el proveedor corrija, podrás marcarla conforme.'}
          </p>

          <div className="dialogo__acciones">
            <button type="button" className="boton" disabled={revisar.isPending} onClick={() => setAbierto(null)}>
              Volver
            </button>
            <button
              type="button"
              className={abierto === 'CONFORME' ? 'boton boton--principal' : 'boton boton--peligro'}
              disabled={revisar.isPending}
              onClick={() => revisar.mutate(abierto)}
            >
              {revisar.isPending ? 'Guardando…' : abierto === 'CONFORME' ? 'Marcar conforme' : 'Marcar observada'}
            </button>
          </div>
        </Dialogo>
      )}
    </section>
  )
}
