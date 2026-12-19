import { useMutation } from '@tanstack/react-query'
import type { ReactNode } from 'react'
import { descargar, mensajeDe } from './api.ts'

interface Props {
  /** Ruta de la API del archivo, p. ej. `/ordenes/7/pdf`. */
  ruta: string
  className?: string
  children: ReactNode
}

/** Botón que descarga un archivo de la API (con la sesión del usuario) y avisa si falla. */
export function BotonDescarga({ ruta, className = 'boton', children }: Props) {
  const descarga = useMutation({ mutationFn: () => descargar(ruta) })

  return (
    <>
      <button type="button" className={className} disabled={descarga.isPending} onClick={() => descarga.mutate()}>
        {descarga.isPending ? 'Descargando…' : children}
      </button>
      {descarga.isError && (
        <span className="campo__error" role="alert">
          {mensajeDe(descarga.error)}
        </span>
      )}
    </>
  )
}
