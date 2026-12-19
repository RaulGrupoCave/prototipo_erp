import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, mensajeDe } from '../../shared/api.ts'
import { BotonDescarga } from '../../shared/BotonDescarga.tsx'
import { formatoFechaHora } from '../../shared/formato.ts'
import type { BitacoraCorreos, CorreoOrden, EstadoCorreo } from '../../shared/tipos.ts'
import { CLAVE_NOTIFICACIONES } from '../notificaciones/notificaciones.ts'

const ESTADOS: Record<EstadoCorreo, { texto: string; tono: 'aviso' | 'ok' | 'error' }> = {
  PENDIENTE: { texto: 'En cola', tono: 'aviso' },
  ENVIADO: { texto: 'Enviado', tono: 'ok' },
  ERROR: { texto: 'No enviado', tono: 'error' },
}

/** A quién va el correo, en palabras del usuario. */
function paraQuien(correo: CorreoOrden): string {
  switch (correo.tipo) {
    case 'ORDEN_CLIENTE':
      return 'Cliente'
    case 'ORDEN_VENDEDOR':
      return 'Vendedor (respaldo)'
    case 'ORDEN_PROVEEDOR':
      return correo.proveedor?.nombre ? `Proveedor: ${correo.proveedor.nombre}` : 'Proveedor'
    case 'AVISO_BODEGA':
      return 'Encargado de bodega'
  }
}

/**
 * Bitácora de correos de la orden (PLAN 5.6): a quién se envió, si salió y, si no, por qué.
 * Quien generó la orden puede reenviar los que no salieron.
 */
export function CorreosOrden({ ordenId }: { ordenId: number }) {
  const consultas = useQueryClient()
  const clave = ['orden', ordenId, 'correos']

  const consulta = useQuery({
    queryKey: clave,
    queryFn: () => api<BitacoraCorreos>(`/ordenes/${ordenId}/correos`),
    // Mientras haya algo en cola se vuelve a mirar: la cola lo envía por su cuenta.
    refetchInterval: (actual) => (actual.state.data?.correos.some((correo) => correo.estado === 'PENDIENTE') ? 5_000 : false),
  })

  const reenviar = useMutation({
    mutationFn: (correoId: number) =>
      api<BitacoraCorreos>(`/ordenes/${ordenId}/correos/${correoId}/reenviar`, { metodo: 'POST' }),
    onSuccess: (bitacora) => consultas.setQueryData(clave, bitacora),
    // Salga bien o mal, la campana pudo cambiar (aviso de correo no enviado).
    onSettled: () => void consultas.invalidateQueries({ queryKey: CLAVE_NOTIFICACIONES }),
  })

  return (
    <section className="panel" aria-labelledby="titulo-correos">
      <h2 id="titulo-correos">Correos de la orden</h2>

      {consulta.isPending && <p role="status">Cargando…</p>}

      {consulta.isError && (
        <div className="mensaje mensaje--error" role="alert">
          <p>{mensajeDe(consulta.error)}</p>
          <button type="button" className="boton" onClick={() => void consulta.refetch()}>
            Reintentar
          </button>
        </div>
      )}

      {consulta.data && consulta.data.correos.length === 0 && (
        <p className="vacio">Esta orden no tiene correos registrados.</p>
      )}

      {consulta.data && consulta.data.correos.length > 0 && (
        <>
          <p className="campo__ayuda panel__nota">
            La orden se envía como PDF adjunto al cliente, al vendedor y a cada proveedor (solo con sus productos). Cuando
            Finanzas aprueba el despacho, se avisa por correo al encargado de la bodega.
          </p>
          {reenviar.isError && (
            <p className="mensaje mensaje--error" role="alert">
              {mensajeDe(reenviar.error)}
            </p>
          )}
          <div className="tabla-contenedor">
            <table className="tabla" aria-labelledby="titulo-correos">
              <thead>
                <tr>
                  <th scope="col">Para</th>
                  <th scope="col">Estado</th>
                  <th scope="col" className="tabla__numero">
                    Intentos
                  </th>
                  <th scope="col">Enviado</th>
                  <th scope="col">
                    <span className="solo-lectores">Acciones</span>
                  </th>
                </tr>
              </thead>
              <tbody>
                {consulta.data.correos.map((correo) => {
                  const estado = ESTADOS[correo.estado]
                  const reenviando = reenviar.isPending && reenviar.variables === correo.id
                  return (
                    <tr key={correo.id}>
                      <th scope="row" className="tabla__texto">
                        {paraQuien(correo)}
                        <span className="tabla__secundario">{correo.destinatario}</span>
                      </th>
                      <td>
                        <span className={`etiqueta etiqueta--${estado.tono}`}>{estado.texto}</span>
                        {correo.estado === 'ERROR' && correo.error && (
                          <span className="tabla__secundario correo__motivo">Motivo: {correo.error}</span>
                        )}
                      </td>
                      <td className="tabla__numero">{correo.intentos}</td>
                      <td className="tabla__fecha">{correo.enviadoEn ? formatoFechaHora(correo.enviadoEn) : '—'}</td>
                      <td className="tabla__acciones">
                        {correo.adjunto && (
                          <BotonDescarga ruta={correo.adjunto} className="boton boton--chico">
                            PDF adjunto
                          </BotonDescarga>
                        )}
                        {consulta.data.puedeReenviar && correo.estado !== 'ENVIADO' && (
                          <button
                            type="button"
                            className="boton boton--chico boton--principal"
                            disabled={reenviar.isPending}
                            onClick={() => reenviar.mutate(correo.id)}
                          >
                            {reenviando ? 'Reenviando…' : 'Reenviar'}
                          </button>
                        )}
                      </td>
                    </tr>
                  )
                })}
              </tbody>
            </table>
          </div>
        </>
      )}
    </section>
  )
}
