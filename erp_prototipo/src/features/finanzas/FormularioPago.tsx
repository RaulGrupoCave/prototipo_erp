import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { api, camposDe, mensajeDe } from '../../shared/api.ts'
import { Dialogo } from '../../shared/Dialogo.tsx'
import { formatoDinero } from '../../shared/formato.ts'
import type { FinanzasOrden } from '../../shared/tipos.ts'
import { TIPOS_DE_COMPROBANTE } from './finanzas.ts'

interface Props {
  finanzas: FinanzasOrden
  /** Llega la pantalla ya actualizada por la API, con el pago nuevo. */
  alRegistrar: (actualizada: FinanzasOrden) => void
}

/**
 * Registro de un pago recibido (PLAN 7.2, D15): forma de pago, referencia, monto y
 * comprobante adjunto; si la orden es por partes, la parte que cubre. El navegador solo
 * envía lo escrito: saldos y pendientes los calcula y los valida la API.
 */
export function FormularioPago({ finanzas, alRegistrar }: Props) {
  const id = useId()
  const { orden, limites } = finanzas
  const porPartes = finanzas.condicionPago === 'POR_PARTES'
  const partesAbiertas = finanzas.partes.filter((parte) => parte.estado !== 'PAGADA')

  // Se propone lo que falta por cobrar (de la primera parte abierta, o de la orden).
  const [parteId, setParteId] = useState(() => (porPartes ? String(partesAbiertas[0]?.id ?? '') : ''))
  const [formaPagoId, setFormaPagoId] = useState('')
  const [referencia, setReferencia] = useState('')
  const [monto, setMonto] = useState(() => (porPartes ? (partesAbiertas[0]?.pendiente ?? '') : finanzas.saldoPendiente))
  const [archivo, setArchivo] = useState<File | null>(null)
  const [confirmando, setConfirmando] = useState(false)

  const registrar = useMutation({
    mutationFn: async () => {
      const formulario = new FormData()
      formulario.set('formaPagoId', formaPagoId)
      formulario.set('referencia', referencia)
      // Se acepta coma decimal: "12,5" → "12.5".
      formulario.set('monto', monto.trim().replace(',', '.'))
      if (porPartes) formulario.set('partePagoId', parteId)
      if (archivo) formulario.set('comprobante', archivo)
      return (await api<{ finanzas: FinanzasOrden }>(`/ordenes/${orden.id}/pagos`, { metodo: 'POST', cuerpo: formulario })).finanzas
    },
    onSuccess: alRegistrar,
    onSettled: () => setConfirmando(false),
  })

  /** Al corregir un dato se quitan los errores de la respuesta anterior. */
  function alEditar<T>(guardar: (valor: T) => void) {
    return (valor: T) => {
      if (registrar.isError) registrar.reset()
      guardar(valor)
    }
  }

  function elegirParte(valor: string) {
    setParteId(valor)
    // Al cambiar de parte se propone lo que le falta a esa parte.
    const parte = partesAbiertas.find((candidata) => String(candidata.id) === valor)
    if (parte) setMonto(parte.pendiente)
  }

  // El tamaño se revisa aquí solo para avisar antes de subir; la API lo vuelve a comprobar.
  const muyGrande = archivo !== null && archivo.size > limites.comprobanteMaxMb * 1024 * 1024
  const campos: Record<string, string> = {
    ...camposDe(registrar.error),
    ...(muyGrande ? { comprobante: `El comprobante no puede pesar más de ${limites.comprobanteMaxMb} MB` } : {}),
  }
  const errorGeneral = registrar.isError && Object.keys(camposDe(registrar.error)).length === 0 ? mensajeDe(registrar.error) : null
  const conError = (campo: string) =>
    campos[campo] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${campo}-error` } : {}
  const error = (campo: string) =>
    campos[campo] && (
      <p className="campo__error" id={`${id}-${campo}-error`}>
        {campos[campo]}
      </p>
    )

  const parteElegida = finanzas.partes.find((parte) => String(parte.id) === parteId)
  const formaElegida = finanzas.formasPago.find((forma) => String(forma.id) === formaPagoId)

  return (
    <form onSubmit={(evento) => evento.preventDefault()} noValidate>
      {porPartes && (
        <div className="campo">
          <label htmlFor={`${id}-partePagoId`}>Parte que cubre</label>
          <select
            id={`${id}-partePagoId`}
            value={parteId}
            onChange={(evento) => alEditar(elegirParte)(evento.target.value)}
            aria-describedby={`${id}-partePagoId-ayuda`}
            {...conError('partePagoId')}
          >
            {partesAbiertas.map((parte) => (
              <option key={parte.id} value={parte.id}>
                Parte {parte.numero}: faltan {formatoDinero(parte.pendiente)} de {formatoDinero(parte.monto)}
              </option>
            ))}
          </select>
          <p className="campo__ayuda" id={`${id}-partePagoId-ayuda`}>
            Las partes las definió Contabilidad. Una parte puede recibir varios abonos.
          </p>
          {error('partePagoId')}
        </div>
      )}

      <div className="rejilla rejilla--2">
        <div className="campo">
          <label htmlFor={`${id}-formaPagoId`}>Forma de pago</label>
          <select
            id={`${id}-formaPagoId`}
            value={formaPagoId}
            onChange={(evento) => alEditar(setFormaPagoId)(evento.target.value)}
            {...conError('formaPagoId')}
          >
            <option value="">Elige una forma de pago…</option>
            {finanzas.formasPago.map((forma) => (
              <option key={forma.id} value={forma.id}>
                {forma.nombre}
              </option>
            ))}
          </select>
          {error('formaPagoId')}
        </div>

        <div className="campo">
          <label htmlFor={`${id}-referencia`}>Referencia</label>
          <input
            id={`${id}-referencia`}
            autoComplete="off"
            maxLength={100}
            value={referencia}
            onChange={(evento) => alEditar(setReferencia)(evento.target.value)}
            aria-describedby={`${id}-referencia-ayuda`}
            {...conError('referencia')}
          />
          <p className="campo__ayuda" id={`${id}-referencia-ayuda`}>
            Número de transferencia, de depósito, de voucher o de recibo.
          </p>
          {error('referencia')}
        </div>

        <div className="campo">
          <label htmlFor={`${id}-monto`}>Monto recibido</label>
          <div className="pago__monto">
            <span aria-hidden="true">$</span>
            <input
              id={`${id}-monto`}
              className="entrada-numero entrada-numero--ancha"
              inputMode="decimal"
              autoComplete="off"
              value={monto}
              onChange={(evento) => alEditar(setMonto)(evento.target.value)}
              aria-describedby={`${id}-monto-ayuda`}
              {...conError('monto')}
            />
          </div>
          <p className="campo__ayuda" id={`${id}-monto-ayuda`}>
            {porPartes && parteElegida
              ? `A la parte ${parteElegida.numero} le faltan ${formatoDinero(parteElegida.pendiente)}. Puede ser un abono menor.`
              : `Saldo pendiente de la orden: ${formatoDinero(finanzas.saldoPendiente)}. Puede ser un abono menor.`}
          </p>
          {error('monto')}
        </div>

        <div className="campo">
          <label htmlFor={`${id}-comprobante`}>Comprobante</label>
          <input
            id={`${id}-comprobante`}
            type="file"
            accept={TIPOS_DE_COMPROBANTE}
            onChange={(evento) => alEditar(setArchivo)(evento.target.files?.[0] ?? null)}
            aria-describedby={`${id}-comprobante-ayuda`}
            {...conError('comprobante')}
          />
          <p className="campo__ayuda" id={`${id}-comprobante-ayuda`}>
            PDF o imagen (PNG, JPG) de hasta {limites.comprobanteMaxMb} MB.
          </p>
          {error('comprobante')}
        </div>
      </div>

      {errorGeneral && (
        <p className="mensaje mensaje--error" role="alert">
          {errorGeneral}
        </p>
      )}

      <div className="acciones">
        <button
          type="button"
          className="boton boton--principal"
          disabled={registrar.isPending || muyGrande}
          onClick={() => setConfirmando(true)}
        >
          Registrar pago
        </button>
      </div>

      {confirmando && (
        <Dialogo titulo={`¿Registrar este pago en ${orden.numero}?`} alCerrar={() => setConfirmando(false)}>
          <div className="dialogo--finanzas">
            <dl className="ficha">
              <div>
                <dt>Monto</dt>
                <dd>$ {monto.trim() || '—'}</dd>
              </div>
              <div>
                <dt>Forma de pago</dt>
                <dd>{formaElegida?.nombre ?? '—'}</dd>
              </div>
              <div>
                <dt>Referencia</dt>
                <dd>{referencia.trim() || '—'}</dd>
              </div>
              {porPartes && (
                <div>
                  <dt>Parte</dt>
                  <dd>{parteElegida ? `Parte ${parteElegida.numero}` : '—'}</dd>
                </div>
              )}
              <div>
                <dt>Comprobante</dt>
                <dd>{archivo?.name ?? 'Sin adjuntar'}</dd>
              </div>
            </dl>
          </div>
          <p className="campo__ayuda">Revisa los datos: un pago registrado no se corrige ni se borra desde la aplicación.</p>
          <div className="dialogo__acciones">
            <button type="button" className="boton" disabled={registrar.isPending} onClick={() => setConfirmando(false)}>
              Seguir revisando
            </button>
            <button type="button" className="boton boton--principal" disabled={registrar.isPending} onClick={() => registrar.mutate()}>
              {registrar.isPending ? 'Registrando…' : 'Registrar pago'}
            </button>
          </div>
        </Dialogo>
      )}
    </form>
  )
}
