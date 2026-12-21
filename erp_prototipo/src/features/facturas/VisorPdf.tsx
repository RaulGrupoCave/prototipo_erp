import { useEffect, useState } from 'react'
import { mensajeDe, obtenerArchivo } from '../../shared/api.ts'

type Estado = { direccion: string } | { error: unknown } | null

/**
 * El PDF de la factura dentro de la pantalla (PLAN 9.8). Se pide con la sesión del
 * usuario y se muestra desde la memoria del navegador: no queda una dirección pública,
 * y la memoria se libera al salir de la pantalla.
 */
export function VisorPdf({ ruta, titulo }: { ruta: string; titulo: string }) {
  const [estado, setEstado] = useState<Estado>(null)
  const [intento, setIntento] = useState(0)

  useEffect(() => {
    let vigente = true
    let direccion: string | null = null
    obtenerArchivo(ruta).then(
      (archivo) => {
        if (!vigente) return
        direccion = URL.createObjectURL(archivo)
        setEstado({ direccion })
      },
      (error: unknown) => {
        if (vigente) setEstado({ error })
      },
    )
    return () => {
      vigente = false
      if (direccion) URL.revokeObjectURL(direccion)
    }
  }, [ruta, intento])

  if (estado === null) return <p role="status">Cargando el PDF…</p>
  if ('error' in estado) {
    return (
      <div className="mensaje mensaje--error" role="alert">
        <p>No se pudo mostrar el PDF. {mensajeDe(estado.error)}</p>
        <button
          type="button"
          className="boton"
          onClick={() => {
            setEstado(null)
            setIntento((actual) => actual + 1)
          }}
        >
          Reintentar
        </button>
      </div>
    )
  }
  return <iframe className="visor" src={estado.direccion} title={titulo} />
}
