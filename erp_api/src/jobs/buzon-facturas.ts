import type { ServicioFacturas } from '../modules/facturas-proveedor/facturas.service.ts'

/**
 * Revisión periódica del buzón de facturas (PLAN 9.1): cada `cadaSegundos` busca correos
 * nuevos y registra sus facturas. La primera revisión es al poco de arrancar la API.
 * Devuelve cómo detenerla.
 *
 * Si el servidor de correo no responde, se avisa una vez en la consola y se vuelve a
 * intentar en la siguiente vuelta; Contabilidad también puede pedir la revisión desde la app.
 */
export function iniciarRevisionDelBuzon(servicio: Pick<ServicioFacturas, 'revisarBuzon'>, cadaSegundos: number): () => void {
  let avisado = false

  const revisar = () => {
    // Dos revisiones a la vez comparten el resultado: lo resuelve el propio servicio.
    servicio.revisarBuzon().then(
      (resumen) => {
        avisado = false
        if (resumen.nuevos > 0) {
          console.log(`Buzón de facturas: ${resumen.nuevos} correo(s) nuevo(s), ${resumen.facturas} factura(s) registrada(s).`)
        }
      },
      (error: unknown) => {
        if (!avisado) console.error('No se pudo revisar el buzón de facturas:', error instanceof Error ? error.message : error)
        avisado = true
      },
    )
  }

  const primera = setTimeout(revisar, 5000)
  const temporizador = setInterval(revisar, cadaSegundos * 1000)
  // Los relojes no mantienen vivo el proceso cuando la API se está cerrando.
  primera.unref()
  temporizador.unref()
  return () => {
    clearTimeout(primera)
    clearInterval(temporizador)
  }
}
