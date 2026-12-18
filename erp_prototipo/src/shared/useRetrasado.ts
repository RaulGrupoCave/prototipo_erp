import { useEffect, useState } from 'react'

/**
 * Devuelve `valor` con retraso: solo cambia cuando `valor` lleva `ms` sin moverse.
 * Evita llamar a la API en cada tecla (buscador, vista previa de totales).
 */
export function useRetrasado<T>(valor: T, ms: number): T {
  const [retrasado, setRetrasado] = useState(valor)

  useEffect(() => {
    const temporizador = setTimeout(() => setRetrasado(valor), ms)
    return () => clearTimeout(temporizador)
  }, [valor, ms])

  return retrasado
}
