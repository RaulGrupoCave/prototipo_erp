import { type QueryClient, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, ErrorApi, escucharEventosDeApi } from '../../shared/api.ts'
import type { CodigoPermiso, Usuario } from '../../shared/tipos.ts'

const CLAVE_SESION = ['sesion'] as const

/** Usuario de la sesión, o `null` si no hay sesión. */
async function obtenerSesion(): Promise<Usuario | null> {
  try {
    return (await api<{ usuario: Usuario }>('/auth/yo')).usuario
  } catch (error) {
    if (error instanceof ErrorApi && error.estado === 401) return null
    throw error
  }
}

/** Borra lo que el usuario anterior tenía en memoria (listados, etc.). */
function olvidarDatos(consultas: QueryClient): void {
  consultas.removeQueries({ predicate: (consulta) => consulta.queryKey[0] !== CLAVE_SESION[0] })
}

/** Conecta el cliente de API con la sesión: se llama una vez al arrancar. */
export function conectarSesion(consultas: QueryClient): void {
  escucharEventosDeApi({
    sesionPerdida: () => {
      consultas.setQueryData(CLAVE_SESION, null)
      olvidarDatos(consultas)
    },
    // Un 403 inesperado: los roles pudieron cambiar; se vuelve a pedir la sesión para rehacer el menú.
    permisoNegado: () => void consultas.invalidateQueries({ queryKey: CLAVE_SESION }),
  })
}

export function useSesion() {
  return useQuery({ queryKey: CLAVE_SESION, queryFn: obtenerSesion, staleTime: 60_000 })
}

/** Usuario de la sesión. Solo dentro de rutas protegidas por `RequiereSesion`. */
export function useUsuario(): Usuario {
  const { data } = useSesion()
  if (!data) throw new Error('useUsuario solo se puede usar dentro de RequiereSesion')
  return data
}

/**
 * ¿El usuario tiene alguno de estos permisos? Sirve para mostrar u ocultar opciones;
 * la autorización real la decide siempre la API.
 */
export function puede(usuario: Usuario, ...algunoDe: CodigoPermiso[]): boolean {
  return algunoDe.some((permiso) => usuario.permisos.includes(permiso))
}

export function useIniciarSesion() {
  const consultas = useQueryClient()
  return useMutation({
    mutationFn: (credenciales: { username: string; password: string }) =>
      api<{ usuario: Usuario }>('/auth/login', { metodo: 'POST', cuerpo: credenciales, renovar: false }),
    onSuccess: ({ usuario }) => {
      olvidarDatos(consultas)
      consultas.setQueryData(CLAVE_SESION, usuario)
    },
  })
}

export function useCerrarSesion() {
  return useMutation({
    mutationFn: () => api<void>('/auth/logout', { metodo: 'POST', renovar: false }),
    // Se recarga la aplicación en el login: así no queda en memoria nada del usuario que
    // sale (listados, formularios) ni la pantalla en la que estaba para el que entre después.
    onSettled: () => window.location.assign('/login'),
  })
}

/** Vuelve a pedir la sesión (p. ej. después de que el administrador edita su propio usuario). */
export function useRefrescarSesion() {
  const consultas = useQueryClient()
  return () => consultas.invalidateQueries({ queryKey: CLAVE_SESION })
}
