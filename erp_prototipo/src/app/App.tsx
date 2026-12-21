import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { PaginaLogin } from '../features/auth/PaginaLogin.tsx'
import { conectarSesion } from '../features/auth/sesion.ts'
import { PaginaBodega } from '../features/bodega/PaginaBodega.tsx'
import { PaginaDespacho } from '../features/bodega/PaginaDespacho.tsx'
import { PaginaContabilidad } from '../features/contabilidad/PaginaContabilidad.tsx'
import { PaginaRegistroCliente } from '../features/contabilidad/PaginaRegistroCliente.tsx'
import { PaginaCotizacion, PaginaCotizacionNueva } from '../features/cotizaciones/PaginaCotizacion.tsx'
import { PaginaCotizaciones } from '../features/cotizaciones/PaginaCotizaciones.tsx'
import { PaginaFactura } from '../features/facturas/PaginaFactura.tsx'
import { PaginaFacturas } from '../features/facturas/PaginaFacturas.tsx'
import { PaginaFinanzas } from '../features/finanzas/PaginaFinanzas.tsx'
import { PaginaPagosOrden } from '../features/finanzas/PaginaPagosOrden.tsx'
import { PaginaHistorial } from '../features/historial/PaginaHistorial.tsx'
import { PaginaHistorialOrden } from '../features/historial/PaginaHistorialOrden.tsx'
import { PaginaInicio } from '../features/inicio/PaginaInicio.tsx'
import { RUTA_NOTIFICACIONES } from '../features/notificaciones/notificaciones.ts'
import { PaginaNotificaciones } from '../features/notificaciones/PaginaNotificaciones.tsx'
import { PaginaOrden } from '../features/ordenes/PaginaOrden.tsx'
import { PaginaOrdenes } from '../features/ordenes/PaginaOrdenes.tsx'
import { PaginaUsuarios } from '../features/usuarios/PaginaUsuarios.tsx'
import { Estructura } from './Estructura.tsx'
import { NoEncontrada, RequierePermiso, RequiereSesion } from './guardas.tsx'
import { SECCIONES } from './navegacion.ts'

const consultas = new QueryClient({
  defaultOptions: {
    // Sin reintentos automáticos: un 403 o un 404 no se arreglan repitiendo la petición.
    queries: { retry: false, staleTime: 15_000 },
  },
})
conectarSesion(consultas)

const rutas = createBrowserRouter([
  { path: '/login', element: <PaginaLogin /> },
  {
    element: <RequiereSesion />,
    children: [
      {
        element: <Estructura />,
        children: [
          { index: true, element: <PaginaInicio /> },
          {
            path: SECCIONES.cotizaciones.ruta,
            element: (
              <RequierePermiso algunoDe={SECCIONES.cotizaciones.permisos}>
                <PaginaCotizaciones />
              </RequierePermiso>
            ),
          },
          {
            // Crear una cotización exige el permiso de editarlas, no solo el de verlas.
            path: `${SECCIONES.cotizaciones.ruta}/nueva`,
            element: (
              <RequierePermiso algunoDe={['cotizacion.editar']}>
                <PaginaCotizacionNueva />
              </RequierePermiso>
            ),
          },
          {
            path: `${SECCIONES.cotizaciones.ruta}/:id`,
            element: (
              <RequierePermiso algunoDe={SECCIONES.cotizaciones.permisos}>
                <PaginaCotizacion />
              </RequierePermiso>
            ),
          },
          {
            path: SECCIONES.ordenes.ruta,
            element: (
              <RequierePermiso algunoDe={SECCIONES.ordenes.permisos}>
                <PaginaOrdenes />
              </RequierePermiso>
            ),
          },
          {
            path: `${SECCIONES.ordenes.ruta}/:id`,
            element: (
              <RequierePermiso algunoDe={SECCIONES.ordenes.permisos}>
                <PaginaOrden />
              </RequierePermiso>
            ),
          },
          {
            path: SECCIONES.contabilidad.ruta,
            element: (
              <RequierePermiso algunoDe={SECCIONES.contabilidad.permisos}>
                <PaginaContabilidad />
              </RequierePermiso>
            ),
          },
          {
            path: `${SECCIONES.contabilidad.ruta}/ordenes/:id`,
            element: (
              <RequierePermiso algunoDe={SECCIONES.contabilidad.permisos}>
                <PaginaRegistroCliente />
              </RequierePermiso>
            ),
          },
          {
            path: SECCIONES.finanzas.ruta,
            element: (
              <RequierePermiso algunoDe={SECCIONES.finanzas.permisos}>
                <PaginaFinanzas />
              </RequierePermiso>
            ),
          },
          {
            path: `${SECCIONES.finanzas.ruta}/ordenes/:id`,
            element: (
              <RequierePermiso algunoDe={SECCIONES.finanzas.permisos}>
                <PaginaPagosOrden />
              </RequierePermiso>
            ),
          },
          {
            path: SECCIONES.bodega.ruta,
            element: (
              <RequierePermiso algunoDe={SECCIONES.bodega.permisos}>
                <PaginaBodega />
              </RequierePermiso>
            ),
          },
          {
            path: `${SECCIONES.bodega.ruta}/ordenes/:id`,
            element: (
              <RequierePermiso algunoDe={SECCIONES.bodega.permisos}>
                <PaginaDespacho />
              </RequierePermiso>
            ),
          },
          {
            path: SECCIONES.facturas.ruta,
            element: (
              <RequierePermiso algunoDe={SECCIONES.facturas.permisos}>
                <PaginaFacturas />
              </RequierePermiso>
            ),
          },
          {
            path: `${SECCIONES.facturas.ruta}/:id`,
            element: (
              <RequierePermiso algunoDe={SECCIONES.facturas.permisos}>
                <PaginaFactura />
              </RequierePermiso>
            ),
          },
          {
            path: SECCIONES.historial.ruta,
            element: (
              <RequierePermiso algunoDe={SECCIONES.historial.permisos}>
                <PaginaHistorial />
              </RequierePermiso>
            ),
          },
          {
            path: `${SECCIONES.historial.ruta}/ordenes/:id`,
            element: (
              <RequierePermiso algunoDe={SECCIONES.historial.permisos}>
                <PaginaHistorialOrden />
              </RequierePermiso>
            ),
          },
          {
            path: SECCIONES.usuarios.ruta,
            element: (
              <RequierePermiso algunoDe={SECCIONES.usuarios.permisos}>
                <PaginaUsuarios />
              </RequierePermiso>
            ),
          },
          {
            path: RUTA_NOTIFICACIONES,
            element: (
              <RequierePermiso algunoDe={['notificacion.recibir']}>
                <PaginaNotificaciones />
              </RequierePermiso>
            ),
          },
          { path: '*', element: <NoEncontrada /> },
        ],
      },
    ],
  },
])

export function App() {
  return (
    <QueryClientProvider client={consultas}>
      <RouterProvider router={rutas} />
    </QueryClientProvider>
  )
}
