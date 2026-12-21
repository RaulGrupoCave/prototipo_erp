import { createHash } from 'node:crypto'
import { ImapFlow } from 'imapflow'
import { simpleParser } from 'mailparser'
import { env } from '../../config/env.ts'

/**
 * Correo ENTRANTE: el buzón al que los proveedores envían sus facturas (PLAN 9.1–9.2).
 * El ERP solo conoce esta interfaz: hoy es IMAP contra GreenMail (D14) y mañana el mismo
 * IMAP de Microsoft 365, Google Workspace o cPanel cambiando variables de entorno. Las
 * pruebas usan un buzón en memoria.
 */

export interface AdjuntoRecibido {
  nombre: string
  /** Tipo que declara el correo; quien lo procesa mira el contenido. */
  mime: string
  contenido: Buffer
}

export interface CorreoRecibido {
  /** `Message-ID` del correo; si no lo trae, una huella de su contenido. */
  messageId: string
  remitente: string
  asunto: string | null
  recibidoEn: Date
  adjuntos: AdjuntoRecibido[]
}

export interface CabeceraDeCorreo {
  /** Identificador del mensaje dentro del buzón. */
  uid: number
  /** `null` si el correo no trae `Message-ID`: hay que descargarlo para identificarlo. */
  messageId: string | null
}

/** Una visita al buzón: se abre, se leen los correos que hagan falta y se cierra. */
export interface SesionDeBuzon {
  /** Los correos del buzón, del más antiguo al más nuevo. */
  cabeceras(): Promise<CabeceraDeCorreo[]>
  descargar(uid: number): Promise<CorreoRecibido>
  /** Deja el correo como leído, para quien abra el buzón con un programa de correo. */
  marcarLeido(uid: number): Promise<void>
  cerrar(): Promise<void>
}

export interface BuzonDeFacturas {
  /** Dirección o usuario del buzón, para mostrarlo en pantalla. */
  readonly direccion: string
  /** Abre el buzón o lanza un error si el servidor de correo no responde. */
  abrir(): Promise<SesionDeBuzon>
}

/** `<abc@servidor>` → `abc@servidor`: el sobre IMAP y el correo deben dar el mismo identificador. */
const sinAngulos = (id: string | null | undefined) => id?.trim().replace(/^<|>$/g, '') || null

/** `Message-ID` de respaldo: la huella del correo completo. */
const huella = (fuente: Buffer) => `sin-id:${createHash('sha256').update(fuente).digest('hex')}`

/** Convierte un correo crudo (RFC 822) en lo que el ERP necesita de él. */
export async function leerCorreo(fuente: Buffer, recibidoEn?: Date | null): Promise<CorreoRecibido> {
  const correo = await simpleParser(fuente)
  const remitente = correo.from?.value[0]
  return {
    messageId: sinAngulos(correo.messageId) ?? huella(fuente),
    remitente: remitente?.address || remitente?.name || '(remitente desconocido)',
    asunto: correo.subject?.trim() || null,
    recibidoEn: recibidoEn ?? correo.date ?? new Date(),
    adjuntos: correo.attachments.map((adjunto) => ({
      nombre: adjunto.filename ?? '',
      mime: adjunto.contentType,
      contenido: adjunto.content,
    })),
  }
}

/** Buzón IMAP estándar, configurado con las variables `IMAP_*` y `FACTURAS_*` del `.env`. */
export function crearBuzonImap({ usuario = env.IMAP_USER }: { usuario?: string } = {}): BuzonDeFacturas {
  const espera = env.CORREO_TIMEOUT_SEGUNDOS * 1000

  return {
    direccion: usuario,

    async abrir() {
      const cliente = new ImapFlow({
        host: env.IMAP_HOST,
        port: env.IMAP_PORT,
        secure: env.IMAP_SEGURO === 'true',
        // GreenMail acepta cualquier contraseña; un servidor real exige la suya.
        auth: { user: usuario, pass: env.IMAP_PASSWORD ?? 'sin-clave' },
        logger: false,
        connectionTimeout: espera,
        greetingTimeout: espera,
        socketTimeout: Math.max(espera, 60_000),
      })
      // Un corte de conexión se informa en la operación que estaba en curso, no tumba la API.
      cliente.on('error', () => {})

      await cliente.connect()
      let candado: Awaited<ReturnType<typeof cliente.getMailboxLock>>
      try {
        candado = await cliente.getMailboxLock(env.FACTURAS_BUZON)
      } catch (error) {
        cliente.close()
        throw error
      }

      return {
        async cabeceras() {
          // Solo lo recibido en los últimos días: lo anterior ya se procesó en su momento.
          const desde = new Date(Date.now() - env.FACTURAS_DIAS_ATRAS * 86_400_000)
          const uids = await cliente.search({ since: desde }, { uid: true })
          if (!uids || uids.length === 0) return []
          const mensajes = await cliente.fetchAll(uids, { uid: true, envelope: true }, { uid: true })
          return mensajes
            .map((mensaje) => ({ uid: mensaje.uid, messageId: sinAngulos(mensaje.envelope?.messageId) }))
            .sort((a, b) => a.uid - b.uid)
        },

        async descargar(uid) {
          const mensaje = await cliente.fetchOne(String(uid), { uid: true, source: true, internalDate: true }, { uid: true })
          if (!mensaje || !mensaje.source) throw new Error(`El buzón no entregó el correo ${uid}`)
          const fecha = mensaje.internalDate ? new Date(mensaje.internalDate) : null
          return leerCorreo(mensaje.source, fecha && !Number.isNaN(fecha.getTime()) ? fecha : null)
        },

        async marcarLeido(uid) {
          await cliente.messageFlagsAdd(String(uid), ['\\Seen'], { uid: true })
        },

        async cerrar() {
          candado.release()
          try {
            await cliente.logout()
          } catch {
            cliente.close()
          }
        },
      }
    },
  }
}
