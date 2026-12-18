import { useQuery } from '@tanstack/react-query'
import { Link } from 'react-router'
import { api } from '../../shared/api.ts'
import { TablaDocumentos } from '../../shared/TablaDocumentos.tsx'
import type { ResumenDocumento } from '../../shared/tipos.ts'
import { useAvisoDeNavegacion } from '../../shared/useAvisoDeNavegacion.ts'
import { puede, useUsuario } from '../auth/sesion.ts'

export function PaginaCotizaciones() {
  const usuario = useUsuario()
  const aviso = useAvisoDeNavegacion()
  // El filtro lo aplica la API (D21); aquí solo se explica qué se está viendo.
  const veTodas = puede(usuario, 'orden.ver_todas')
  const puedeCrear = puede(usuario, 'cotizacion.editar')

  const consulta = useQuery({
    queryKey: ['cotizaciones'],
    queryFn: async () => (await api<{ cotizaciones: ResumenDocumento[] }>('/cotizaciones')).cotizaciones,
  })

  return (
    <>
      <header className="cabecera cabecera--con-accion">
        <div>
          <h1>Cotizaciones</h1>
          <p className="cabecera__nota">
            {veTodas ? 'Cotizaciones de todos los vendedores.' : 'Solo aparecen las cotizaciones que creaste tú.'}
          </p>
        </div>
        {puedeCrear && (
          <Link className="boton boton--principal" to="/cotizaciones/nueva">
            Nueva cotización
          </Link>
        )}
      </header>

      {aviso && (
        <p className="mensaje mensaje--ok" role="status">
          {aviso}
        </p>
      )}

      <TablaDocumentos
        titulo="Cotizaciones"
        documentos={consulta.data}
        cargando={consulta.isPending}
        error={consulta.error}
        alReintentar={() => void consulta.refetch()}
        vacio={veTodas ? 'Todavía no hay cotizaciones.' : 'Todavía no tienes cotizaciones.'}
        rutaDe={(cotizacion) => `/cotizaciones/${cotizacion.id}`}
      />
    </>
  )
}
