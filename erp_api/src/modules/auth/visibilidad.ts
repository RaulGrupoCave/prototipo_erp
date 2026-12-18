import type { UsuarioSesion } from './permisos.ts'

/** Estados de la orden que Bodega puede ver (PLAN §2). */
export const ESTADOS_ORDEN_PARA_BODEGA = ['OP_DESPACHO_APROBADO', 'OP_DESPACHADA'] as const

/**
 * Qué cotizaciones y órdenes puede ver un usuario (PLAN §2, D21). Sale de sus permisos:
 *
 * - `orden.ver_todas`    → todas (Admin, Contabilidad, Finanzas).
 * - `orden.ver_propias`  → solo aquellas donde él es el vendedor (Vendedor).
 * - `orden.ver_despacho` → solo órdenes con despacho aprobado o ya despachadas (Bodega).
 *
 * Con varios roles se SUMA lo que permite cada uno (D20): un Vendedor que además es
 * Bodega ve sus órdenes y también las que están por despachar.
 *
 * Los repositorios aplican este alcance en el `WHERE` de cada consulta —en listados y
 * en la consulta por id—, así que el filtro nunca depende del front.
 */
export interface AlcanceOrdenes {
  todas: boolean
  /** Id del vendedor cuyas cotizaciones y órdenes puede ver; `null` si no aplica. */
  propiasDe: number | null
  /** Puede ver las órdenes en `ESTADOS_ORDEN_PARA_BODEGA`. No aplica a cotizaciones. */
  despacho: boolean
}

export function alcanceDeOrdenes(usuario: Pick<UsuarioSesion, 'id' | 'permisos'>): AlcanceOrdenes {
  return {
    todas: usuario.permisos.includes('orden.ver_todas'),
    propiasDe: usuario.permisos.includes('orden.ver_propias') ? usuario.id : null,
    despacho: usuario.permisos.includes('orden.ver_despacho'),
  }
}
