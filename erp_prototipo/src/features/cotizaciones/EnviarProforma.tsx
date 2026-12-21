import { useMutation } from '@tanstack/react-query'
import { type ReactNode, useState } from 'react'
import { api, descargar, mensajeDe, obtenerArchivo } from '../../shared/api.ts'
import { Dialogo } from '../../shared/Dialogo.tsx'
import { formatoDinero } from '../../shared/formato.ts'
import type { DetalleCotizacion } from '../../shared/tipos.ts'

const mensajeDeProforma = ({ numero, cliente, totales }: DetalleCotizacion) =>
  `Hola, le comparto la proforma ${numero} de Posi para ${cliente.nombre}, ` +
  `por un total de ${formatoDinero(totales.totalPagar)} (IVA incluido).`

/** Dirección de WhatsApp SIN número: abre la aplicación y deja elegir a quién enviar el mensaje. */
const enlaceDeWhatsApp = (cotizacion: DetalleCotizacion) =>
  `https://wa.me/?text=${encodeURIComponent(mensajeDeProforma(cotizacion))}`

const aPdf = (contenido: BlobPart[], nombre: string) => new File(contenido, nombre, { type: 'application/pdf' })

/** ¿Este navegador puede pasar un PDF al menú Compartir? Exige HTTPS (o localhost). */
const puedeCompartirPdf = () =>
  typeof navigator.canShare === 'function' && navigator.canShare({ files: [aPdf(['%PDF'], 'proforma.pdf')] })

/**
 * Abre el menú Compartir del dispositivo con el PDF adjunto. `LISTO`: el PDF tardó tanto que el
 * navegador ya no lo asocia al clic y pide otro.
 */
async function compartir(archivo: File, texto: string): Promise<'COMPARTIDO' | 'CANCELADO' | 'LISTO'> {
  try {
    await navigator.share({ files: [archivo], text: texto })
    return 'COMPARTIDO'
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') return 'CANCELADO'
    if (error instanceof DOMException && error.name === 'NotAllowedError') return 'LISTO'
    throw error
  }
}

/** WhatsApp con el PDF ya adjunto, desde el menú Compartir; ahí se eligen WhatsApp y el contacto. */
function CompartirPorWhatsApp({ cotizacion }: { cotizacion: DetalleCotizacion }) {
  /** PDF ya traído: el segundo clic lo comparte al instante. */
  const [archivo, setArchivo] = useState<File | null>(null)
  const envio = useMutation({
    mutationFn: async () => {
      let pdf = archivo
      if (!pdf) {
        pdf = aPdf([await obtenerArchivo(`/cotizaciones/${cotizacion.id}/proforma`)], `Proforma-${cotizacion.numero}.pdf`)
        setArchivo(pdf)
      }
      return compartir(pdf, mensajeDeProforma(cotizacion))
    },
  })

  return (
    <>
      <button type="button" className="boton" disabled={envio.isPending} onClick={() => envio.mutate()}>
        {envio.isPending ? 'Compartiendo…' : 'Enviar por WhatsApp'}
      </button>
      {envio.data === 'LISTO' && (
        <p className="mensaje mensaje--neutro" role="status">
          El PDF está listo. Pulsa otra vez "Enviar por WhatsApp" para compartirlo.
        </p>
      )}
      {envio.isError && (
        <p className="mensaje mensaje--error" role="alert">
          No se pudo compartir el PDF. {mensajeDe(envio.error)}
        </p>
      )}
      {/* El navegador no dice qué aplicaciones ofrece el menú: si falta WhatsApp, queda el enlace. */}
      {(envio.isSuccess || envio.isError) && (
        <AbrirWhatsApp cotizacion={cotizacion} className="enlace">
          ¿No aparece WhatsApp? Ábrelo y adjunta el PDF
        </AbrirWhatsApp>
      )}
    </>
  )
}

/** Respaldo: abre WhatsApp con el texto (un enlace no lleva archivos) y descarga el PDF para adjuntarlo. */
function AbrirWhatsApp({ cotizacion, className, children }: { cotizacion: DetalleCotizacion; className: string; children: ReactNode }) {
  const pdf = useMutation({ mutationFn: () => descargar(`/cotizaciones/${cotizacion.id}/proforma`) })

  return (
    <>
      <a
        className={className}
        href={enlaceDeWhatsApp(cotizacion)}
        target="_blank"
        rel="noopener noreferrer"
        onClick={() => pdf.mutate()}
      >
        {children}
        <span className="solo-lectores"> (se abre en otra pestaña)</span>
      </a>
      {pdf.isSuccess && (
        <p className="mensaje mensaje--neutro" role="status">
          Se descargó el PDF. Elige el contacto en WhatsApp y adjúntalo en el chat.
        </p>
      )}
      {pdf.isError && (
        <p className="mensaje mensaje--error" role="alert">
          No se pudo descargar el PDF para WhatsApp. {mensajeDe(pdf.error)}
        </p>
      )}
    </>
  )
}

/** Botones para enviar la proforma guardada: por correo al cliente, o por WhatsApp a quien se elija. */
export function EnviarProforma({ cotizacion }: { cotizacion: DetalleCotizacion }) {
  const [confirmando, setConfirmando] = useState(false)
  const correo = useMutation({
    mutationFn: () => api<{ destinatario: string }>(`/cotizaciones/${cotizacion.id}/enviar-correo`, { metodo: 'POST' }),
    onSettled: () => setConfirmando(false),
  })

  return (
    <>
      <button type="button" className="boton" disabled={correo.isPending} onClick={() => setConfirmando(true)}>
        Enviar por correo
      </button>
      {puedeCompartirPdf() ? (
        <CompartirPorWhatsApp cotizacion={cotizacion} />
      ) : (
        <AbrirWhatsApp cotizacion={cotizacion} className="boton">
          Enviar por WhatsApp
        </AbrirWhatsApp>
      )}

      {correo.isSuccess && (
        <p className="mensaje mensaje--ok" role="status">
          Se envió la proforma a {correo.data.destinatario}.
        </p>
      )}
      {correo.isError && (
        <p className="mensaje mensaje--error" role="alert">
          {mensajeDe(correo.error)}
        </p>
      )}
      {confirmando && (
        <Dialogo titulo={`¿Enviar ${cotizacion.numero} por correo?`} alCerrar={() => setConfirmando(false)}>
          <p>
            Se enviará la proforma en PDF a <strong>{cotizacion.cliente.email}</strong> ({cotizacion.cliente.nombre}).
          </p>
          <div className="dialogo__acciones">
            <button type="button" className="boton" disabled={correo.isPending} onClick={() => setConfirmando(false)}>
              Cancelar
            </button>
            <button type="button" className="boton boton--principal" disabled={correo.isPending} onClick={() => correo.mutate()}>
              {correo.isPending ? 'Enviando…' : 'Enviar correo'}
            </button>
          </div>
        </Dialogo>
      )}
    </>
  )
}
