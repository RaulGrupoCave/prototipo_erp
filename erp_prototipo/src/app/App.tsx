import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { createBrowserRouter, RouterProvider } from 'react-router'
import { PaginaLogin } from '../features/auth/PaginaLogin.tsx'
import { conectarSesion } from '../features/auth/sesion.ts'
import { PaginaCotizacion, PaginaCotizacionNueva } from '../features/cotizaciones/PaginaCotizacion.tsx'
import { PaginaCotizaciones } from '../features/cotizaciones/PaginaCotizaciones.tsx'
import { PaginaInicio } from '../features/inicio/PaginaInicio.tsx'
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
            path: SECCIONES.usuarios.ruta,
            element: (
              <RequierePermiso algunoDe={SECCIONES.usuarios.permisos}>
                <PaginaUsuarios />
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
