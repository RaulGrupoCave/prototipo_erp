import { useQuery } from '@tanstack/react-query'
import { api } from '../../shared/api.ts'
import { TablaDocumentos } from '../../shared/TablaDocumentos.tsx'
import type { ResumenDocumento, Usuario } from '../../shared/tipos.ts'
import { puede, useUsuario } from '../auth/sesion.ts'

/** Explica qué órdenes ve este usuario. El filtro en sí lo aplica la API (PLAN §2). */
function alcance(usuario: Usuario): { nota: string; vacio: string } {
  if (puede(usuario, 'orden.ver_todas')) {
    return { nota: 'Órdenes de todos los vendedores.', vacio: 'Todavía no hay órdenes de pedido.' }
  }
  const propias = puede(usuario, 'orden.ver_propias')
  const despacho = puede(usuario, 'orden.ver_despacho')
  if (propias && despacho) {
    return {
      nota: 'Aparecen tus órdenes y las que tienen el despacho aprobado o ya fueron despachadas.',
      vacio: 'Todavía no hay órdenes para ti.',
    }
  }
  if (despacho) {
    return {
      nota: 'Solo aparecen las órdenes con despacho aprobado por Finanzas o ya despachadas.',
      vacio: 'No hay órdenes por despachar.',
    }
  }
  return { nota: 'Solo aparecen las órdenes de tus cotizaciones.', vacio: 'Todavía no tienes órdenes de pedido.' }
}

export function PaginaOrdenes() {
  const usuario = useUsuario()
  const { nota, vacio } = alcance(usuario)

  const consulta = useQuery({
    queryKey: ['ordenes'],
    queryFn: async () => (await api<{ ordenes: ResumenDocumento[] }>('/ordenes')).ordenes,
  })

  return (
    <>
      <header className="cabecera">
        <h1>Órdenes de pedido</h1>
        <p className="cabecera__nota">{nota}</p>
      </header>

      <TablaDocumentos
        titulo="Órdenes de pedido"
        documentos={consulta.data}
        cargando={consulta.isPending}
        error={consulta.error}
        alReintentar={() => void consulta.refetch()}
        vacio={vacio}
        rutaDe={(orden) => `/ordenes/${orden.id}`}
      />
    </>
  )
}
