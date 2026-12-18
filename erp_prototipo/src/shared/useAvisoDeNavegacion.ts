import { useLocation } from 'react-router'

/** Aviso que dejó la pantalla anterior al navegar hasta aquí (`navigate(ruta, { state: { aviso } })`). */
export function useAvisoDeNavegacion(): string | null {
  const estado: unknown = useLocation().state
  if (typeof estado !== 'object' || estado === null || !('aviso' in estado)) return null
  return typeof estado.aviso === 'string' ? estado.aviso : null
}
