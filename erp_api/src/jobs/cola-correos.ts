import type { ServicioCorreo } from '../modules/correo/correo.service.ts'

/**
 * Reintento automático de la cola de correos (PLAN 5.2): cada `cadaSegundos` vuelve a
 * intentar lo que no salió y todavía tiene intentos. Devuelve cómo detenerlo.
 *
 * El primer intento no espera a este reloj: lo hace quien encola, apenas confirma su
 * transacción. Esto cubre lo que quedó pendiente (el servidor de correo estaba caído,
 * la API se reinició a mitad de un envío…).
 */
export function iniciarColaDeCorreos(servicio: Pick<ServicioCorreo, 'enviarPendientes'>, cadaSegundos: number): () => void {
  let ocupada = false

  const temporizador = setInterval(() => {
    // Si la vuelta anterior no terminó (servidor de correo lento), esta se salta.
    if (ocupada) return
    ocupada = true
    servicio
      .enviarPendientes()
      .catch((error: unknown) => console.error('La cola de correos falló:', error))
      .finally(() => {
        ocupada = false
      })
  }, cadaSegundos * 1000)

  // El reloj no mantiene vivo el proceso cuando la API se está cerrando.
  temporizador.unref()
  return () => clearInterval(temporizador)
}
