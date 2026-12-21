import { useQuery } from '@tanstack/react-query'
import { Link, useParams } from 'react-router'
import { NoEncontrada } from '../../app/guardas.tsx'
import { api, ErrorApi, mensajeDe } from '../../shared/api.ts'
import { BotonDescarga } from '../../shared/BotonDescarga.tsx'
import { DetalleDocumento } from '../../shared/DetalleDocumento.tsx'
import { estadoLegible, formatoFechaHora, pagoPropuestoLegible } from '../../shared/formato.ts'
import type { DetalleOrden } from '../../shared/tipos.ts'
import { useAvisoDeNavegacion } from '../../shared/useAvisoDeNavegacion.ts'
import { puede, useUsuario } from '../auth/sesion.ts'
import { rutaDeEmpaque } from '../bodega/bodega.ts'
import { rutaDeRegistro } from '../contabilidad/contabilidad.ts'
import { rutaDePagos } from '../finanzas/finanzas.ts'
import { rutaDeHistorial } from '../historial/historial.ts'
import { CorreosOrden } from './CorreosOrden.tsx'
import { DespachoOrden } from './DespachoOrden.tsx'
import { FacturasOrden } from './FacturasOrden.tsx'
import { PagosOrden } from './PagosOrden.tsx'
import { RegistroOrden } from './RegistroOrden.tsx'

/** `/ordenes/:id`: la orden de pedido con sus líneas (copia inmutable de la cotización aprobada). */
export function PaginaOrden() {
  const { id } = useParams()
  const usuario = useUsuario()
  const aviso = useAvisoDeNavegacion()

  const consulta = useQuery({
    queryKey: ['orden', Number(id)],
    queryFn: async () => (await api<{ orden: DetalleOrden }>(`/ordenes/${id}`)).orden,
  })

  if (consulta.isPending) return <p role="status">Cargando…</p>
  if (consulta.isError) {
    // No existe o este usuario no puede verla: la API responde 404 en ambos casos.
    if (consulta.error instanceof ErrorApi && consulta.error.estado === 404) return <NoEncontrada />
    return (
      <div className="mensaje mensaje--error" role="alert">
        <p>{mensajeDe(consulta.error)}</p>
        <button type="button" className="boton" onClick={() => void consulta.refetch()}>
          Reintentar
        </button>
      </div>
    )
  }

  const orden = consulta.data
  const estado = estadoLegible(orden.estado)
  // Bodega ve órdenes pero no cotizaciones, y un vendedor al que Contabilidad le asignó la
  // orden no ve la cotización de otro: a ellos no se les ofrece el enlace.
  const veCotizaciones = puede(usuario, 'orden.ver_propias', 'orden.ver_todas') && orden.cotizacion.visible

  return (
    <>
      <p className="miga">
        <Link className="enlace" to="/ordenes">
          ← Órdenes de pedido
        </Link>
      </p>
      <header className="cabecera cabecera--con-accion">
        <div>
          <h1>
            Orden de pedido <span className="rotulo">{orden.numero}</span>{' '}
            <span className={`etiqueta etiqueta--${estado.tono}`}>{estado.texto}</span>
          </h1>
          <p className="cabecera__nota">
            Generada el {formatoFechaHora(orden.creadaEn)} · Vendedor: {orden.vendedor.nombre} · Cotización{' '}
            {veCotizaciones ? (
              <Link className="enlace rotulo" to={`/cotizaciones/${orden.cotizacion.id}`}>
                {orden.cotizacion.numero}
              </Link>
            ) : (
              <span className="rotulo">{orden.cotizacion.numero}</span>
            )}
          </p>
        </div>
        <div className="acciones">
          {orden.puedeRegistrarCliente && (
            <Link className="boton boton--principal" to={rutaDeRegistro(orden.id)}>
              Registrar cliente
            </Link>
          )}
          {orden.puedeGestionarPagos && (
            <Link className="boton boton--principal" to={rutaDePagos(orden.id)}>
              Pagos y despacho
            </Link>
          )}
          {orden.puedeVerEmpaque && (
            <Link className={orden.puedeDespachar ? 'boton boton--principal' : 'boton'} to={rutaDeEmpaque(orden.id)}>
              {orden.puedeDespachar ? 'Empacar y despachar' : 'Orden de empaque'}
            </Link>
          )}
          {puede(usuario, 'historial.ver') && (
            <Link className="boton" to={rutaDeHistorial(orden.id)}>
              Ver historial
            </Link>
          )}
          <BotonDescarga ruta={`/ordenes/${orden.id}/pdf`}>Descargar PDF</BotonDescarga>
        </div>
      </header>

      {aviso && (
        <p className="mensaje mensaje--ok" role="status">
          {aviso}
        </p>
      )}

      <DetalleDocumento documento={orden} />

      {!orden.registro && orden.pagoPropuesto && (
        <p className="mensaje mensaje--neutro documento__siguiente">
          Forma de pago registrada por el vendedor:{' '}
          <strong>{pagoPropuestoLegible(orden.pagoPropuesto.formaPago, orden.pagoPropuesto.creditoMeses)}</strong>. Falta que
          Contabilidad la apruebe.
        </p>
      )}

      {orden.registro && (
        <div className="documento__siguiente">
          <RegistroOrden registro={orden.registro} />
        </div>
      )}

      {orden.finanzas && (
        <div className="documento__siguiente">
          <PagosOrden finanzas={orden.finanzas} totalPagar={orden.totales.totalPagar} />
        </div>
      )}

      {orden.despacho && (
        <div className="documento__siguiente">
          <DespachoOrden despacho={orden.despacho} />
        </div>
      )}

      {/* Lleva costos acordados: solo para quien revisa o consulta facturas de proveedor. */}
      {puede(usuario, 'factura_proveedor.ver') && (
        <div className="documento__siguiente">
          <FacturasOrden ordenId={orden.id} />
        </div>
      )}

      <div className="documento__siguiente">
        <CorreosOrden ordenId={orden.id} />
      </div>
    </>
  )
}
