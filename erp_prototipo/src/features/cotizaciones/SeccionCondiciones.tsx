import { useId } from 'react'
import { NOMBRE_FORMA_PAGO, NOMBRE_MEDIO_PAGO } from '../../shared/formato.ts'
import type { FormaPagoPropuesta, MedioPago } from '../../shared/tipos.ts'
import type { CondicionesBorrador } from './borrador.ts'

interface Props {
  condiciones: CondicionesBorrador
  alCambiar: (condiciones: CondicionesBorrador) => void
  /** Errores de la API por campo: `condiciones.creditoMeses`… */
  errores: Record<string, string>
}

/**
 * Condiciones comerciales que salen en la proforma. Son opcionales: lo que quede vacío se
 * imprime como "Por confirmar". La forma de pago la registra el vendedor y la aprueba (o
 * cambia) Contabilidad cuando la cotización ya es una orden.
 */
export function SeccionCondiciones({ condiciones, alCambiar, errores }: Props) {
  const id = useId()
  const cambiar = (cambio: Partial<CondicionesBorrador>) => alCambiar({ ...condiciones, ...cambio })

  const conError = (campo: keyof CondicionesBorrador) =>
    errores[`condiciones.${campo}`] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${campo}-error` } : {}
  const error = (campo: keyof CondicionesBorrador) =>
    errores[`condiciones.${campo}`] && (
      <p className="campo__error" id={`${id}-${campo}-error`}>
        {errores[`condiciones.${campo}`]}
      </p>
    )

  return (
    <section className="panel" aria-labelledby={`${id}-titulo`}>
      <h2 id={`${id}-titulo`}>Condiciones comerciales</h2>
      <p className="campo__ayuda panel__nota">
        Salen en la proforma; lo que dejes vacío dirá «Por confirmar». Contabilidad aprobará o cambiará la forma de pago y definirá las cuotas.
      </p>

      <div className="rejilla rejilla--3">
        <div className="campo">
          <label htmlFor={`${id}-formaPago`}>Forma de pago</label>
          <select
            id={`${id}-formaPago`}
            value={condiciones.formaPago}
            onChange={(evento) => {
              const formaPago = evento.target.value as FormaPagoPropuesta | ''
              cambiar({ formaPago, creditoMeses: formaPago === 'CREDITO' ? condiciones.creditoMeses : '' })
            }}
            {...conError('formaPago')}
          >
            <option value="">Por confirmar</option>
            {Object.entries(NOMBRE_FORMA_PAGO).map(([valor, nombre]) => (
              <option key={valor} value={valor}>
                {nombre}
              </option>
            ))}
          </select>
          {error('formaPago')}
        </div>
        {condiciones.formaPago === 'CREDITO' && (
          <div className="campo">
            <label htmlFor={`${id}-creditoMeses`}>Crédito (meses)</label>
            <input
              id={`${id}-creditoMeses`}
              inputMode="numeric"
              autoComplete="off"
              maxLength={3}
              value={condiciones.creditoMeses}
              onChange={(evento) => cambiar({ creditoMeses: evento.target.value.replace(/\D/g, '') })}
              {...conError('creditoMeses')}
            />
            {error('creditoMeses')}
          </div>
        )}
        <div className="campo">
          <label htmlFor={`${id}-medioPago`}>Medio de pago</label>
          <select
            id={`${id}-medioPago`}
            value={condiciones.medioPago}
            onChange={(evento) => cambiar({ medioPago: evento.target.value as MedioPago | '' })}
            {...conError('medioPago')}
          >
            <option value="">Por confirmar</option>
            {Object.entries(NOMBRE_MEDIO_PAGO).map(([valor, nombre]) => (
              <option key={valor} value={valor}>
                {nombre}
              </option>
            ))}
          </select>
          {error('medioPago')}
        </div>
        <div className="campo">
          <label htmlFor={`${id}-vigenciaDias`}>Vigencia (días)</label>
          <input
            id={`${id}-vigenciaDias`}
            inputMode="numeric"
            autoComplete="off"
            maxLength={3}
            value={condiciones.vigenciaDias}
            onChange={(evento) => cambiar({ vigenciaDias: evento.target.value.replace(/\D/g, '') })}
            {...conError('vigenciaDias')}
          />
          {error('vigenciaDias')}
        </div>
        <div className="campo">
          <label htmlFor={`${id}-plazoEntrega`}>Plazo de entrega</label>
          <input
            id={`${id}-plazoEntrega`}
            autoComplete="off"
            maxLength={120}
            placeholder="Ej.: 5 días laborables"
            value={condiciones.plazoEntrega}
            onChange={(evento) => cambiar({ plazoEntrega: evento.target.value })}
            {...conError('plazoEntrega')}
          />
          {error('plazoEntrega')}
        </div>
      </div>
    </section>
  )
}
