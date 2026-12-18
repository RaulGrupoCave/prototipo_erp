import type { CodigoPermiso, CodigoRol } from '../../seeds/datos.ts'

// La matriz rol → permisos (PLAN §2) vive en `seeds/datos.ts` y se carga en la base.
// En tiempo de ejecución los permisos de cada usuario se leen SIEMPRE de la base.
export type { CodigoPermiso, CodigoRol }

/** Los cinco roles del sistema (D20), en el orden en que se muestran. */
export const CODIGOS_ROL = [
  'ADMIN',
  'VENDEDOR',
  'CONTABILIDAD',
  'FINANZAS',
  'BODEGA',
] as const satisfies readonly CodigoRol[]

/** Usuario autenticado, tal como lo ve la API en cada petición. */
export interface UsuarioSesion {
  id: number
  username: string
  nombre: string
  email: string
  roles: CodigoRol[]
  /** Unión de los permisos de todos sus roles (D20). */
  permisos: CodigoPermiso[]
}

export function tienePermiso(usuario: Pick<UsuarioSesion, 'permisos'>, ...algunoDe: CodigoPermiso[]): boolean {
  return algunoDe.some((permiso) => usuario.permisos.includes(permiso))
}
