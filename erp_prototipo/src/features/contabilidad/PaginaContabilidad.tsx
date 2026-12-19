import { useQuery } from '@tanstack/react-query'
import { api } from '../../shared/api.ts'
import { TablaDocumentos } from '../../shared/TablaDocumentos.tsx'
import type { ResumenDocumento } from '../../shared/tipos.ts'
import { useAvisoDeNavegacion } from '../../shared/useAvisoDeNavegacion.ts'
import { rutaDeRegistro } from './contabilidad.ts'

/**
 * `/contabilidad`: bandeja de Contabilidad (PLAN 6.1). Órdenes de pedido recién enviadas
 * cuyo cliente falta registrar, de la más antigua a la más nueva.
 */
export function PaginaContabilidad() {
  const aviso = useAvisoDeNavegacion()

  const consulta = useQuery({
    queryKey: ['ordenes', 'por-registrar'],
    queryFn: async () => (await api<{ ordenes: ResumenDocumento[] }>('/ordenes?estado=OP_ENVIADA')).ordenes,
    // Es una bandeja de trabajo: al volver a ella se pregunta de nuevo qué hay pendiente.
    staleTime: 0,
  })
  const pendientes = consulta.data?.length ?? 0

  return (
    <>
      <header className="cabecera">
        <h1>Registro de clientes</h1>
        <p className="cabecera__nota">
          Órdenes de pedido que esperan a Contabilidad: revisa los datos del cliente, asigna tipo de cliente, vendedor y
          bodega, y define cómo va a pagar.
          {consulta.isSuccess && pendientes > 0 && (
            <>
              {' '}
              <strong>{pendientes === 1 ? 'Hay 1 orden por registrar.' : `Hay ${pendientes} órdenes por registrar.`}</strong>
            </>
          )}
        </p>
      </header>

      {aviso && (
        <p className="mensaje mensaje--ok" role="status">
          {aviso}
        </p>
      )}

      <TablaDocumentos
        titulo="Órdenes por registrar"
        documentos={consulta.data}
        cargando={consulta.isPending}
        error={consulta.error}
        alReintentar={() => void consulta.refetch()}
        vacio="No hay órdenes por registrar. Cuando un vendedor apruebe una cotización, su orden aparecerá aquí."
        rutaDe={(orden) => rutaDeRegistro(orden.id)}
      />
    </>
  )
}
