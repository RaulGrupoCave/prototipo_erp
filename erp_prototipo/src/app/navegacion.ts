import type { CodigoPermiso, Usuario } from '../shared/tipos.ts'

export interface Seccion {
  ruta: string
  titulo: string
  /** Basta con tener UNO de estos permisos para ver la sección. */
  permisos: CodigoPermiso[]
}

/**
 * Secciones de la aplicación y el permiso que exige cada una (PLAN §2). De aquí salen
 * el menú Y las guardas de ruta, para que nunca digan cosas distintas. La API vuelve
 * a comprobar el permiso en cada petición: esto solo decide qué se muestra.
 */
export const SECCIONES = {
  cotizaciones: {
    ruta: '/cotizaciones',
    titulo: 'Cotizaciones',
    permisos: ['orden.ver_propias', 'orden.ver_todas'],
  },
  ordenes: {
    ruta: '/ordenes',
    titulo: 'Órdenes de pedido',
    permisos: ['orden.ver_propias', 'orden.ver_todas', 'orden.ver_despacho'],
  },
  contabilidad: {
    ruta: '/contabilidad',
    titulo: 'Registro de clientes',
    permisos: ['cliente.registrar'],
  },
  finanzas: {
    ruta: '/finanzas',
    titulo: 'Pagos y despacho',
    permisos: ['pago.registrar', 'despacho.aprobar'],
  },
  bodega: {
    ruta: '/bodega',
    titulo: 'Despachos',
    permisos: ['despacho.registrar'],
  },
  facturas: {
    ruta: '/facturas',
    titulo: 'Facturas de proveedor',
    permisos: ['factura_proveedor.ver'],
  },
  historial: {
    ruta: '/historial',
    titulo: 'Historial',
    permisos: ['historial.ver'],
  },
  usuarios: {
    ruta: '/usuarios',
    titulo: 'Usuarios',
    permisos: ['usuarios.gestionar'],
  },
} satisfies Record<string, Seccion>

export function seccionesDe(usuario: Usuario): Seccion[] {
  return Object.values(SECCIONES).filter((seccion) =>
    seccion.permisos.some((permiso) => usuario.permisos.includes(permiso)),
  )
}
