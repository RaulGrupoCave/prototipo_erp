import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { type FormEvent, useState } from 'react'
import { useSearchParams } from 'react-router'
import { api, camposDe } from '../../shared/api.ts'
import { estadoLegible } from '../../shared/formato.ts'
import { TablaDocumentos } from '../../shared/TablaDocumentos.tsx'
import type { PaginaDeHistorial } from '../../shared/tipos.ts'
import { aParametros, type Filtros, ESTADOS_ORDEN, filtrosDe, rutaDeHistorial } from './historial.ts'
import './historial.css'

/**
 * `/historial`: busca órdenes por N.º, cliente, vendedor, estado y fechas (PLAN 10.2). Los
 * filtros viven en la dirección: al volver desde una orden, la búsqueda sigue ahí.
 */
export function PaginaHistorial() {
  const [parametros, setParametros] = useSearchParams()
  const busqueda = parametros.toString()
  const aplicados = filtrosDe(parametros)

  // Lo que se está escribiendo. Si la dirección cambia (atrás / adelante), el formulario la sigue.
  const [filtros, setFiltros] = useState<Filtros>(aplicados)
  const [ultimaBusqueda, setUltimaBusqueda] = useState(busqueda)
  if (busqueda !== ultimaBusqueda) {
    setUltimaBusqueda(busqueda)
    setFiltros(aplicados)
  }

  const consulta = useQuery({
    queryKey: ['historial', busqueda],
    queryFn: () => api<PaginaDeHistorial>(`/historial/ordenes${busqueda === '' ? '' : `?${busqueda}`}`),
    placeholderData: keepPreviousData,
    staleTime: 0,
  })
  const datos = consulta.data
  const errores = camposDe(consulta.error)
  const hayFiltros = aParametros(aplicados).size > 0

  const cambiar = (campo: keyof Filtros) => (evento: { target: { value: string } }) =>
    setFiltros((actuales) => ({ ...actuales, [campo]: evento.target.value }))

  function buscar(evento: FormEvent) {
    evento.preventDefault()
    const nuevos = aParametros(filtros)
    // Buscar lo mismo otra vez es pedir los datos de nuevo.
    if (nuevos.toString() === busqueda) void consulta.refetch()
    else setParametros(nuevos)
  }

  function limpiar() {
    setFiltros(filtrosDe(new URLSearchParams()))
    setParametros(new URLSearchParams())
  }

  return (
    <>
      <header className="cabecera">
        <h1>Historial</h1>
        <p className="cabecera__nota">Busca una orden y ábrela para ver todo lo que pasó con ella, desde la cotización.</p>
      </header>

      <form className="panel filtros" role="search" aria-label="Filtros del historial" onSubmit={buscar}>
        <div className="rejilla rejilla--3">
          <div className="campo">
            <label htmlFor="filtro-numero">N.º de orden</label>
            <input id="filtro-numero" value={filtros.numero} onChange={cambiar('numero')} maxLength={100} placeholder="OP-2026-000012" />
          </div>
          <div className="campo">
            <label htmlFor="filtro-cliente">Cliente</label>
            <input
              id="filtro-cliente"
              value={filtros.cliente}
              onChange={cambiar('cliente')}
              maxLength={100}
              placeholder="Nombre, cédula o RUC"
            />
          </div>
          <div className="campo">
            <label htmlFor="filtro-vendedor">Vendedor</label>
            <select id="filtro-vendedor" value={filtros.vendedorId} onChange={cambiar('vendedorId')}>
              <option value="">Todos</option>
              {datos?.vendedores.map((vendedor) => (
                <option key={vendedor.id} value={vendedor.id}>
                  {vendedor.nombre}
                </option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label htmlFor="filtro-estado">Estado</label>
            <select id="filtro-estado" value={filtros.estado} onChange={cambiar('estado')}>
              <option value="">Todos</option>
              {ESTADOS_ORDEN.map((estado) => (
                <option key={estado} value={estado}>
                  {estadoLegible(estado).texto}
                </option>
              ))}
            </select>
          </div>
          <div className="campo">
            <label htmlFor="filtro-desde">Creada desde</label>
            <input id="filtro-desde" type="date" value={filtros.desde} onChange={cambiar('desde')} />
          </div>
          <div className="campo">
            <label htmlFor="filtro-hasta">Creada hasta</label>
            <input
              id="filtro-hasta"
              type="date"
              value={filtros.hasta}
              onChange={cambiar('hasta')}
              aria-invalid={errores.hasta !== undefined}
              aria-describedby={errores.hasta === undefined ? undefined : 'error-hasta'}
            />
            {errores.hasta !== undefined && (
              <p id="error-hasta" className="campo__error">
                {errores.hasta}
              </p>
            )}
          </div>
        </div>
        <div className="acciones">
          <button type="submit" className="boton boton--principal">
            Buscar
          </button>
          {hayFiltros && (
            <button type="button" className="boton" onClick={limpiar}>
              Quitar filtros
            </button>
          )}
        </div>
      </form>

      {consulta.isSuccess && datos && datos.total > 0 && (
        <p className="filtros__cuenta" role="status">
          {datos.total === 1 ? '1 orden' : `${datos.total} órdenes`}
        </p>
      )}

      <TablaDocumentos
        titulo="Órdenes del historial"
        documentos={datos?.ordenes}
        cargando={consulta.isPending}
        error={consulta.error}
        alReintentar={() => void consulta.refetch()}
        vacio={
          (datos?.total ?? 0) > 0
            ? 'No hay más órdenes en esta página.'
            : hayFiltros
              ? 'Ninguna orden cumple esos filtros.'
              : 'Todavía no hay órdenes de pedido.'
        }
        rutaDe={(orden) => `${rutaDeHistorial(orden.id)}${busqueda === '' ? '' : `?${busqueda}`}`}
      />

      {consulta.isSuccess && datos && (datos.paginas > 1 || datos.pagina > 1) && (
        <nav className="paginas" aria-label="Páginas del historial">
          <button
            type="button"
            className="boton boton--chico"
            disabled={datos.pagina <= 1}
            onClick={() => setParametros(aParametros(aplicados, Math.min(datos.pagina - 1, datos.paginas)))}
          >
            Anterior
          </button>
          <span>
            Página {datos.pagina} de {datos.paginas}
          </span>
          <button
            type="button"
            className="boton boton--chico"
            disabled={datos.pagina >= datos.paginas}
            onClick={() => setParametros(aParametros(aplicados, datos.pagina + 1))}
          >
            Siguiente
          </button>
        </nav>
      )}
    </>
  )
}
