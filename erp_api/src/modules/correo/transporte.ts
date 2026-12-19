import { createTransport } from 'nodemailer'
import { env } from '../../config/env.ts'

export interface AdjuntoCorreo {
  nombre: string
  mime: string
  contenido: Buffer
}

export interface MensajeCorreo {
  remitente: string
  destinatario: string
  asunto: string
  html: string
  texto: string
  adjuntos: AdjuntoCorreo[]
}

/**
 * Por dónde sale el correo. El ERP solo conoce esta interfaz: hoy es SMTP contra
 * GreenMail (D14) y mañana el mismo SMTP de Microsoft 365, Google Workspace o cPanel
 * cambiando variables de entorno. Las pruebas usan un transporte en memoria.
 */
export interface TransporteCorreo {
  /** Entrega el mensaje o lanza un error; quien llama decide qué hacer con el fallo. */
  enviar(mensaje: MensajeCorreo): Promise<void>
  cerrar?(): void
}

/** Transporte SMTP estándar, configurado con las variables `SMTP_*` del `.env`. */
export function crearTransporteSmtp(): TransporteCorreo {
  const espera = env.CORREO_TIMEOUT_SEGUNDOS * 1000
  const transporte = createTransport({
    host: env.SMTP_HOST,
    port: env.SMTP_PORT,
    secure: env.SMTP_SEGURO === 'true',
    // GreenMail no pide credenciales; un servidor real sí.
    ...(env.SMTP_USER ? { auth: { user: env.SMTP_USER, pass: env.SMTP_PASSWORD ?? '' } } : {}),
    connectionTimeout: espera,
    greetingTimeout: espera,
    socketTimeout: espera,
  })

  return {
    async enviar(mensaje) {
      await transporte.sendMail({
        from: mensaje.remitente,
        to: mensaje.destinatario,
        subject: mensaje.asunto,
        html: mensaje.html,
        text: mensaje.texto,
        attachments: mensaje.adjuntos.map((adjunto) => ({
          filename: adjunto.nombre,
          content: adjunto.contenido,
          contentType: adjunto.mime,
        })),
      })
    },
    cerrar: () => transporte.close(),
  }
}
