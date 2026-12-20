import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '../../shared/api.ts'
import type { BandejaNotificaciones, Notificacion, Usuario } from '../../shared/tipos.ts'
import { puede } from '../auth/sesion.ts'
import { rutaDeEmpaque } from '../bodega/bodega.ts'

export const CLAVE_NOTIFICACIONES = ['notificaciones'] as const
export const RUTA_NOTIFICACIONES = '/notificaciones'

/** Cada cuánto se vuelve a preguntar si hay avisos nuevos. */
const INTERVALO = 30_000

/** Notificaciones del usuario y cuántas tiene sin leer. La campana y la pantalla comparten esta consulta. */
export function useNotificaciones() {
  return useQuery({
    queryKey: CLAVE_NOTIFICACIONES,
    queryFn: () => api<BandejaNotificaciones>('/notificaciones'),
    refetchInterval: INTERVALO,
  })
}

/** Marca una notificación como leída; la API devuelve la campana ya actualizada. */
export function useMarcarLeida() {
  const consultas = useQueryClient()
  return useMutation({
    mutationFn: (id: number) => api<BandejaNotificaciones>(`/notificaciones/${id}/leer`, { metodo: 'POST' }),
    onSuccess: (bandeja) => consultas.setQueryData(CLAVE_NOTIFICACIONES, bandeja),
  })
}

export function useMarcarTodasLeidas() {
  const consultas = useQueryClient()
  return useMutation({
    mutationFn: () => api<BandejaNotificaciones>('/notificaciones/leer-todas', { metodo: 'POST' }),
    onSuccess: (bandeja) => consultas.setQueryData(CLAVE_NOTIFICACIONES, bandeja),
  })
}

/** Pantalla a la que lleva una notificación, si lleva a alguna. */
export function destinoDe(notificacion: Notificacion, usuario: Usuario): { ruta: string; texto: string } | null {
  if (notificacion.entidad === 'ordenes_pedido' && notificacion.entidadId !== null) {
    // El aviso de "lista para despachar" lleva a Bodega directo a la orden de empaque.
    if (notificacion.tipo === 'DESPACHO_APROBADO' && puede(usuario, 'despacho.registrar')) {
      return { ruta: rutaDeEmpaque(notificacion.entidadId), texto: 'Abrir la orden de empaque' }
    }
    return { ruta: `/ordenes/${notificacion.entidadId}`, texto: 'Abrir la orden' }
  }
  return null
}
