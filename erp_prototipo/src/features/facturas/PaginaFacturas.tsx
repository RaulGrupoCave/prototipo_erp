import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { api, mensajeDe } from '../../shared/api.ts'
import { formatoDinero, formatoFechaHora } from '../../shared/formato.ts'
import type { BandejaFacturas, CorreoConProblema, EstadoFactura, FacturaEnLista, RevisionDeBuzon } from '../../shared/tipos.ts'
import { CLAVE_FACTURAS, claveDeFactura, formatoDia, formatoDiferencia, hayDiferencia, ORIGEN, rutaDeFactura } from './facturas.ts'
import { FormularioSubida } from './FormularioSubida.tsx'
import '../finanzas/finanzas.css'
import './facturas.css'

/** Las partes de la bandeja, en el orden en que Contabilidad las atiende. */
const GRUPOS: { estado: EstadoFactura; titulo: string; nota: string }[] = [
  {
    estado: 'SIN_ASOCIAR',
    titulo: 'Sin asociar a una orden',
    nota: 'No se encontró su N.º de orden de pedido. Contabilidad debe asignarle la orden.',
  },
  {
    estado: 'ASOCIADA',
    titulo: 'Por revisar',
    nota: 'Ya tienen su orden y la comparación contra los costos acordados. Falta marcarlas conformes u observadas.',
  },
  {
    estado: 'OBSERVADA',
    titulo: 'Observadas',
    nota: 'Tienen diferencias sin resolver. Cuando el proveedor corrija, se marcan conformes.',
  },
  { estado: 'CONFORME', titulo: 'Conformes', nota: 'Revisadas y aceptadas.' },
]

const plural = (cantidad: number, uno: string, varios: string) => (cantidad === 1 ? `1 ${uno}` : `${cantidad} ${varios}`)

function resumenDeRevision({ nuevos, facturas, conProblema }: RevisionDeBuzon): string {
  if (nuevos === 0) return 'Se revisó el buzón: no hay correos nuevos.'
  return (
    `Se revisó el buzón: ${plural(nuevos, 'correo nuevo', 'correos nuevos')}, ` +
    `${plural(facturas, 'factura registrada', 'facturas registradas')}` +
    (conProblema > 0 ? ` y ${plural(conProblema, 'correo con problema', 'correos con problema')} (ver abajo).` : '.')
  )
}

/**
 * `/facturas`: facturas de proveedor (PLAN 9.8–9.9). Llegan solas del buzón de correo o se
 * suben a mano; Contabilidad las revisa y Finanzas las consulta.
 */
export function PaginaFacturas() {
  const consultas = useQueryClient()
  const navegar = useNavigate()
  const [subiendo, setSubiendo] = useState(false)

  const consulta = useQuery({
    queryKey: CLAVE_FACTURAS,
    queryFn: () => api<BandejaFacturas>('/facturas-proveedor'),
    // Es una bandeja de trabajo: al volver a ella se pregunta de nuevo qué hay pendiente.
    staleTime: 0,
  })

  const revisar = useMutation({
    mutationFn: async () => (await api<{ revision: RevisionDeBuzon }>('/facturas-proveedor/buzon/revisar', { metodo: 'POST' })).revision,
    onSettled: () => void consultas.invalidateQueries({ queryKey: CLAVE_FACTURAS }),
  })

  const bandeja = consulta.data
  const facturas = bandeja?.facturas ?? []
  const pendientes = facturas.filter((factura) => factura.estado === 'SIN_ASOCIAR' || factura.estado === 'ASOCIADA').length

  return (
    <>
      <header className="cabecera cabecera--con-accion">
        <div>
          <h1>Facturas de proveedor</h1>
          <p className="cabecera__nota">
            Cada proveedor de una orden envía su factura (XML + PDF). Aquí se comparan con los costos acordados.
            {consulta.isSuccess && pendientes > 0 && (
              <>
                {' '}
                <strong>{pendientes === 1 ? 'Hay 1 factura por atender.' : `Hay ${pendientes} facturas por atender.`}</strong>
              </>
            )}
          </p>
        </div>
        {bandeja && (bandeja.puedeRevisarBuzon || bandeja.puedeSubir) && (
          <div className="acciones">
            {bandeja.puedeRevisarBuzon && (
              <button type="button" className="boton" disabled={revisar.isPending} onClick={() => revisar.mutate()}>
                {revisar.isPending ? 'Revisando el buzón…' : 'Revisar el buzón ahora'}
              </button>
            )}
            {bandeja.puedeSubir && (
              <button type="button" className="boton boton--principal" onClick={() => setSubiendo(true)}>
                Subir factura
              </button>
            )}
          </div>
        )}
      </header>

      {revisar.isSuccess && (
        <p className="mensaje mensaje--ok" role="status">
          {resumenDeRevision(revisar.data)}
        </p>
      )}
      {revisar.isError && (
        <p className="mensaje mensaje--error" role="alert">
          {mensajeDe(revisar.error)}
        </p>
      )}

      {consulta.isPending && <p role="status">Cargando…</p>}

      {consulta.isError && (
        <div className="mensaje mensaje--error" role="alert">
          <p>{mensajeDe(consulta.error)}</p>
          <button type="button" className="boton" onClick={() => void consulta.refetch()}>
            Reintentar
          </button>
        </div>
      )}

      {bandeja && (
        <>
          <div className={`mensaje mensaje--${bandeja.buzon.ultimoError ? 'error' : 'neutro'} buzon`}>
            <p>
              Buzón de facturas: <strong className="buzon__direccion">{bandeja.buzon.direccion}</strong>.{' '}
              {bandeja.buzon.revisionAutomaticaMinutos
                ? `Se revisa solo cada ${plural(bandeja.buzon.revisionAutomaticaMinutos, 'minuto', 'minutos')}.`
                : 'No se revisa solo: hay que pedirlo con el botón.'}{' '}
              {bandeja.buzon.ultimoError
                ? `Último intento: ${bandeja.buzon.ultimoError}.`
                : bandeja.buzon.ultimaRevision
                  ? `Última revisión: ${formatoFechaHora(bandeja.buzon.ultimaRevision)}`
                  : ''}
            </p>
          </div>

          {facturas.length === 0 && (
            <p className="vacio">
              Todavía no hay facturas de proveedor. Aparecerán aquí cuando lleguen al buzón
              {bandeja.puedeSubir ? ' o cuando subas una.' : '.'}
            </p>
          )}

          {GRUPOS.map(({ estado, titulo, nota }) => {
            const delGrupo = facturas.filter((factura) => factura.estado === estado)
            if (delGrupo.length === 0) return null
            return (
              <section key={estado} className="bandeja-grupo" aria-labelledby={`titulo-${estado}`}>
                <h2 id={`titulo-${estado}`}>
                  {titulo} <span className="bandeja-grupo__cuenta">({delGrupo.length})</span>
                </h2>
                <p className="campo__ayuda panel__nota">{nota}</p>
                <TablaDeFacturas titulo={titulo} facturas={delGrupo} />
              </section>
            )
          })}

          {bandeja.correosConProblema.length > 0 && (
            <section className="bandeja-grupo" aria-labelledby="titulo-correos">
              <h2 id="titulo-correos">
                Correos con problema <span className="bandeja-grupo__cuenta">({bandeja.correosConProblema.length})</span>
              </h2>
              <p className="campo__ayuda panel__nota">
                Correos del buzón de los que no salió una factura limpia. No se vuelven a procesar: si hace falta, sube la factura
                a mano.
              </p>
              <TablaDeCorreos correos={bandeja.correosConProblema} />
            </section>
          )}
        </>
      )}

      {subiendo && bandeja && (
        <FormularioSubida
          archivoMaxMb={bandeja.limites.archivoMaxMb}
          alCerrar={() => setSubiendo(false)}
          alSubir={(factura) => {
            consultas.setQueryData(claveDeFactura(factura.id), factura)
            void consultas.invalidateQueries({ queryKey: CLAVE_FACTURAS })
            void navegar(rutaDeFactura(factura.id))
          }}
        />
      )}
    </>
  )
}

function TablaDeFacturas({ titulo, facturas }: { titulo: string; facturas: FacturaEnLista[] }) {
  return (
    <div className="tabla-contenedor">
      <table className="tabla" aria-label={titulo}>
        <thead>
          <tr>
            <th scope="col">Factura</th>
            <th scope="col">Proveedor</th>
            <th scope="col">Orden</th>
            <th scope="col">Recibida</th>
            <th scope="col" className="tabla__numero">
              Total
            </th>
            <th scope="col" className="tabla__numero">
              Esperado
            </th>
            <th scope="col" className="tabla__numero">
              Diferencia
            </th>
          </tr>
        </thead>
        <tbody>
          {facturas.map((factura) => (
            <tr key={factura.id}>
              <th scope="row" className="rotulo">
                <Link className="enlace" to={rutaDeFactura(factura.id)}>
                  {factura.numeroFactura}
                </Link>
                <span className="tabla__secundario">Emitida el {formatoDia(factura.fechaEmision)}</span>
              </th>
              <td className="factura__proveedor">
                {factura.proveedor.nombre ?? 'No es un proveedor del catálogo'}
                <span className="tabla__secundario">RUC {factura.proveedor.ruc}</span>
              </td>
              <td>
                {factura.orden ? (
                  <Link className="enlace rotulo" to={`/ordenes/${factura.orden.id}`}>
                    {factura.orden.numero}
                  </Link>
                ) : (
                  '—'
                )}
              </td>
              <td className="tabla__fecha">
                {formatoFechaHora(factura.recibidaEn)}
                <span className="tabla__secundario">
                  {ORIGEN[factura.origen]}
                  {factura.tienePdf ? '' : ' · sin PDF'}
                </span>
              </td>
              <td className="tabla__numero">{formatoDinero(factura.total)}</td>
              <td className="tabla__numero">{factura.totalEsperado === null ? '—' : formatoDinero(factura.totalEsperado)}</td>
              <td className={`tabla__numero${hayDiferencia(factura.diferencia) ? ' diferencia--hay' : ''}`}>
                {factura.diferencia === null ? '—' : formatoDiferencia(factura.diferencia)}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}

function TablaDeCorreos({ correos }: { correos: CorreoConProblema[] }) {
  return (
    <div className="tabla-contenedor">
      <table className="tabla" aria-labelledby="titulo-correos">
        <thead>
          <tr>
            <th scope="col">Recibido</th>
            <th scope="col">Remitente</th>
            <th scope="col">Asunto</th>
            <th scope="col">Problema</th>
          </tr>
        </thead>
        <tbody>
          {correos.map((correo) => (
            <tr key={correo.id}>
              <td className="tabla__fecha">{formatoFechaHora(correo.recibidoEn)}</td>
              <td className="correo-problema">{correo.remitente}</td>
              <td className="correo-problema">{correo.asunto ?? '(sin asunto)'}</td>
              <td className="correo-problema">{correo.problema}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  )
}
