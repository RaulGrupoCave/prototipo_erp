import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { api, camposDe, mensajeDe } from '../../shared/api.ts'
import { formatoDinero, formatoFecha } from '../../shared/formato.ts'
import type { DetalleFactura, MotivoSinAsociar } from '../../shared/tipos.ts'
import { FUENTE_NUMERO } from './facturas.ts'

interface Props {
  factura: DetalleFactura
  alAsignar: (actualizada: DetalleFactura, aviso: string) => void
}

/** Por qué la factura no se asoció sola, con el número que traía. */
function motivo(sinAsociar: NonNullable<DetalleFactura['sinAsociar']>): string {
  const numeros = sinAsociar.numeros.join(', ')
  const donde = sinAsociar.fuente ? ` (en ${FUENTE_NUMERO[sinAsociar.fuente]})` : ''
  const textos: Record<MotivoSinAsociar, string> = {
    SIN_NUMERO: 'No trae un N.º de orden de pedido: ni en “Información adicional” del XML, ni en el PDF, ni en el asunto del correo.',
    VARIOS_NUMEROS: `Trae más de un N.º de orden${donde}: ${numeros}. No se puede saber a cuál corresponde.`,
    ORDEN_INEXISTENTE: `Indica la orden ${numeros}${donde}, pero esa orden no existe.`,
    PROVEEDOR_AJENO: `Indica la orden ${numeros}${donde}, pero a este proveedor no se le pidió nada en ella.`,
  }
  return sinAsociar.motivo === null
    ? `Indica la orden ${numeros}${donde}. Cuando llegó no se pudo asociar; ahora puedes asignarla.`
    : textos[sinAsociar.motivo]
}

/** Factura sin asociar (PLAN 9.5): se explica por qué y Contabilidad le asigna la orden. */
export function AsignarOrden({ factura, alAsignar }: Props) {
  const id = useId()
  const sinAsociar = factura.sinAsociar
  const [ordenId, setOrdenId] = useState('')

  const asignar = useMutation({
    mutationFn: async () =>
      (await api<{ factura: DetalleFactura }>(`/facturas-proveedor/${factura.id}/orden`, { metodo: 'POST', cuerpo: { ordenId } })).factura,
    onSuccess: (actualizada) =>
      alAsignar(actualizada, `La factura quedó asociada a la orden ${actualizada.orden?.numero ?? ''}. Revisa la comparación.`),
  })

  if (!sinAsociar) return null
  const errorDeCampo = camposDe(asignar.error).ordenId
  const errorGeneral = asignar.isError && !errorDeCampo ? mensajeDe(asignar.error) : null

  return (
    <section className="panel" aria-labelledby="titulo-asignar">
      <h2 id="titulo-asignar">Orden de pedido</h2>
      <p className="mensaje mensaje--error">{motivo(sinAsociar)}</p>

      {!factura.puedeAsignarOrden ? (
        <p className="campo__ayuda">Contabilidad debe asignarle la orden para poder compararla.</p>
      ) : sinAsociar.ordenes.length === 0 ? (
        <p className="vacio">
          {factura.proveedor.enCatalogo
            ? 'No hay ninguna orden de pedido con productos de este proveedor.'
            : 'El RUC del emisor no es de ningún proveedor del catálogo: no hay órdenes a las que asignarla.'}
        </p>
      ) : (
        <form onSubmit={(evento) => evento.preventDefault()} noValidate>
          <div className="campo">
            <label htmlFor={`${id}-orden`}>Asignar a la orden</label>
            <select
              id={`${id}-orden`}
              value={ordenId}
              onChange={(evento) => {
                if (asignar.isError) asignar.reset()
                setOrdenId(evento.target.value)
              }}
              aria-describedby={`${id}-orden-ayuda`}
              {...(errorDeCampo ? { 'aria-invalid': true } : {})}
            >
              <option value="">Elige una orden…</option>
              {sinAsociar.ordenes.map((orden) => (
                <option key={orden.id} value={orden.id}>
                  {orden.numero} · {formatoFecha(orden.creadaEn)} · {orden.cliente} · espera {formatoDinero(orden.totalEsperado)}
                  {orden.facturas > 0 ? ` · ya tiene ${orden.facturas === 1 ? '1 factura' : `${orden.facturas} facturas`}` : ''}
                </option>
              ))}
            </select>
            <p className="campo__ayuda" id={`${id}-orden-ayuda`}>
              Solo aparecen las órdenes con productos de este proveedor. La factura es de {formatoDinero(factura.importes.total)}.
            </p>
            {errorDeCampo && <p className="campo__error">{errorDeCampo}</p>}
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
              disabled={asignar.isPending || ordenId === ''}
              onClick={() => asignar.mutate()}
            >
              {asignar.isPending ? 'Asignando…' : 'Asignar orden'}
            </button>
          </div>
        </form>
      )}
    </section>
  )
}
