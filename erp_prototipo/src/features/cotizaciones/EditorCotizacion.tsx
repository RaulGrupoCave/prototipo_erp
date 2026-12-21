import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useMemo, useState } from 'react'
import { useNavigate } from 'react-router'
import { api, camposDe, ErrorApi, mensajeDe } from '../../shared/api.ts'
import { BotonDescarga } from '../../shared/BotonDescarga.tsx'
import { Dialogo } from '../../shared/Dialogo.tsx'
import { formatoDinero } from '../../shared/formato.ts'
import { ResumenTotales } from '../../shared/ResumenTotales.tsx'
import type {
  Calculo,
  ClienteEncontrado,
  DetalleCotizacion,
  PosiBoxCatalogo,
  ProductoCatalogo,
} from '../../shared/tipos.ts'
import { useRetrasado } from '../../shared/useRetrasado.ts'
import { puede, useUsuario } from '../auth/sesion.ts'
import {
  type Borrador,
  type BoxBorrador,
  borradorDesde,
  borradorVacio,
  boxDePreestablecida,
  boxPersonalizada,
  contenidoDe,
  cuerpoDe,
  entero,
  itemDeProducto,
} from './borrador.ts'
import { BuscadorProductos } from './BuscadorProductos.tsx'
import { EnviarProforma } from './EnviarProforma.tsx'
import { SeccionCliente } from './SeccionCliente.tsx'
import { SeccionCondiciones } from './SeccionCondiciones.tsx'
import { TarjetaBox } from './TarjetaBox.tsx'

interface Props {
  /** `null` para una cotización nueva; un borrador guardado para editarlo. */
  inicial: DetalleCotizacion | null
  /** Aviso que dejó la pantalla anterior (p. ej. "se guardó la cotización"). */
  avisoInicial?: string | null
}

/**
 * Pantalla donde el vendedor arma la cotización (Fase 4). El navegador solo guarda lo que
 * se eligió; cada cambio se envía a la API para que calcule importes y revise el stock, y
 * recién al "Guardar" queda registrado. "Aprobar" (solo con el borrador ya creado) guarda
 * lo pendiente y genera la orden de pedido.
 */
export function EditorCotizacion({ inicial, avisoInicial = null }: Props) {
  const id = useId()
  const usuario = useUsuario()
  const navegar = useNavigate()
  const consultas = useQueryClient()

  const [borrador, setBorrador] = useState<Borrador>(() => (inicial ? borradorDesde(inicial) : borradorVacio()))
  /** Lo último que se guardó, para saber si hay cambios pendientes. */
  const [guardado, setGuardado] = useState<string | null>(() => (inicial ? JSON.stringify(cuerpoDe(borradorDesde(inicial))) : null))
  const [descuentoTocado, setDescuentoTocado] = useState(inicial !== null)
  const [aviso, setAviso] = useState<string | null>(avisoInicial)
  const [confirmando, setConfirmando] = useState<null | 'aprobar' | 'anular'>(null)
  const [eligiendoBox, setEligiendoBox] = useState(false)

  const catalogoBoxes = useQuery({
    queryKey: ['catalogo', 'posi-box'],
    queryFn: async () => (await api<{ posiBox: PosiBoxCatalogo[] }>('/catalogo/posi-box')).posiBox,
    staleTime: 0,
  })
  const boxesDelCatalogo = catalogoBoxes.data ?? []

  // ── Vista previa: importes y stock calculados por la API ──
  const contenido = useMemo(() => contenidoDe(borrador), [borrador])
  const clave = JSON.stringify(contenido)
  const claveRetrasada = useRetrasado(clave, 350)
  const hayLineas = borrador.items.length > 0 || borrador.boxes.length > 0

  const vistaPrevia = useQuery({
    queryKey: ['cotizaciones', 'calculo', claveRetrasada],
    queryFn: async () =>
      (await api<{ calculo: Calculo }>('/cotizaciones/calcular', { metodo: 'POST', cuerpo: JSON.parse(claveRetrasada) })).calculo,
    enabled: hayLineas,
    placeholderData: keepPreviousData,
    staleTime: 0,
    gcTime: 30_000,
  })
  /** La vista previa corresponde exactamente a lo que hay en pantalla. */
  const alDia = clave === claveRetrasada && !vistaPrevia.isFetching
  const calculo = alDia && vistaPrevia.isSuccess && !vistaPrevia.isPlaceholderData ? vistaPrevia.data : undefined
  const ultimoCalculo = hayLineas ? vistaPrevia.data : undefined

  // ── Guardar, aprobar y anular ──
  const completo = JSON.stringify(cuerpoDe(borrador))
  const hayCambios = completo !== guardado

  async function guardarBorrador(): Promise<DetalleCotizacion> {
    const cuerpo: unknown = JSON.parse(completo)
    const { cotizacion } = inicial
      ? await api<{ cotizacion: DetalleCotizacion }>(`/cotizaciones/${inicial.id}`, { metodo: 'PUT', cuerpo })
      : await api<{ cotizacion: DetalleCotizacion }>('/cotizaciones', { metodo: 'POST', cuerpo })
    consultas.setQueryData(['cotizacion', cotizacion.id], cotizacion)
    void consultas.invalidateQueries({ queryKey: ['cotizaciones'] })
    return cotizacion
  }

  const guardar = useMutation({
    mutationFn: guardarBorrador,
    onSuccess: (cotizacion) => {
      if (inicial) {
        setGuardado(completo)
        setAviso(`Se guardaron los cambios de ${cotizacion.numero}.`)
      } else {
        // La nueva ya tiene número: se sigue editando en su propia dirección.
        void navegar(`/cotizaciones/${cotizacion.id}`, {
          replace: true,
          state: { aviso: `Se creó la cotización ${cotizacion.numero}. Sigue en borrador hasta que la apruebes.` },
        })
      }
    },
  })

  const aprobar = useMutation({
    mutationFn: async () => {
      if (!inicial) throw new Error('Primero hay que guardar el borrador')
      // Se aprueba lo que está guardado: primero se guarda lo pendiente.
      if (hayCambios) {
        await guardarBorrador()
        setGuardado(completo)
      }
      return api<{
        cotizacion: DetalleCotizacion
        orden: { id: number; numero: string }
        /** Resultado del primer envío de los correos de la orden. */
        correos: { enviados: number; conError: number }
      }>(`/cotizaciones/${inicial.id}/aprobar`, { metodo: 'POST' })
    },
    onSuccess: ({ cotizacion, orden, correos }) => {
      consultas.setQueryData(['cotizacion', cotizacion.id], cotizacion)
      void consultas.invalidateQueries({ queryKey: ['cotizaciones'] })
      void consultas.invalidateQueries({ queryKey: ['ordenes'] })
      void navegar(`/ordenes/${orden.id}`, {
        state: {
          aviso:
            `Se aprobó ${cotizacion.numero} y se generó la orden de pedido ${orden.numero}. ` +
            (correos.conError === 0
              ? 'Se envió por correo al cliente, al vendedor y a los proveedores.'
              : `${correos.conError === 1 ? 'Un correo no se pudo enviar' : `${correos.conError} correos no se pudieron enviar`}: ` +
                'se reintentará automáticamente; revisa "Correos de la orden".'),
        },
      })
    },
    onSettled: () => setConfirmando(null),
  })

  const anular = useMutation({
    mutationFn: () => api<{ cotizacion: DetalleCotizacion }>(`/cotizaciones/${inicial?.id}/anular`, { metodo: 'POST' }),
    onSuccess: ({ cotizacion }) => {
      consultas.setQueryData(['cotizacion', cotizacion.id], cotizacion)
      void consultas.invalidateQueries({ queryKey: ['cotizaciones'] })
      void navegar('/cotizaciones', { state: { aviso: `Se anuló la cotización ${cotizacion.numero}.` } })
    },
    onSettled: () => setConfirmando(null),
  })

  const ocupado = guardar.isPending || aprobar.isPending || anular.isPending
  const errorDeAccion = guardar.error ?? aprobar.error ?? anular.error

  /** Todo cambio pasa por aquí: limpia avisos y errores de la respuesta anterior. */
  function cambiar(cambio: (actual: Borrador) => Borrador) {
    if (guardar.isError) guardar.reset()
    if (aprobar.isError) aprobar.reset()
    if (anular.isError) anular.reset()
    setAviso(null)
    setBorrador(cambio)
  }

  const cambiarBox = (clave: string, box: BoxBorrador) =>
    cambiar((actual) => ({ ...actual, boxes: actual.boxes.map((otra) => (otra.clave === clave ? box : otra)) }))

  function agregarProducto(producto: ProductoCatalogo) {
    cambiar((actual) => {
      const existente = actual.items.find((item) => item.productoId === producto.id)
      return {
        ...actual,
        items: existente
          ? actual.items.map((item) => (item === existente ? { ...item, cantidad: String(entero(item.cantidad) + 1) } : item))
          : [...actual.items, itemDeProducto(producto)],
      }
    })
  }

  function alEncontrarCliente(cliente: ClienteEncontrado) {
    // Precarga del descuento (D23): solo si el vendedor todavía no escribió uno.
    if (!descuentoTocado) {
      setBorrador((actual) => ({ ...actual, descuento: String(Number(cliente.descuentoPorcentaje)) }))
    }
  }

  // Errores por campo: los de la vista previa (contenido) y los de guardar (también cliente).
  const errores = {
    ...(clave === claveRetrasada && vistaPrevia.isError ? camposDe(vistaPrevia.error) : {}),
    ...camposDe(errorDeAccion),
  }
  const errorDeCalculo = clave === claveRetrasada && vistaPrevia.isError && !vistaPrevia.isFetching ? vistaPrevia.error : null
  // Un 400 solo dice que falta completar algo (ya marcado en su campo): no es una falla.
  const faltaCompletar = errorDeCalculo instanceof ErrorApi && errorDeCalculo.estado === 400

  const error = (campo: string) =>
    errores[campo] && (
      <p className="campo__error" id={`${id}-${campo}-error`}>
        {errores[campo]}
      </p>
    )
  const conError = (campo: string) =>
    errores[campo] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${campo}-error` } : {}

  const puedeAprobar = inicial !== null && inicial.puedeAprobar
  const faltantes = calculo?.faltantes ?? []

  return (
    // Guardar es siempre un clic explícito: Enter dentro de un campo no envía nada.
    <form onSubmit={(evento) => evento.preventDefault()} noValidate>
      {aviso && (
        <p className="mensaje mensaje--ok" role="status">
          {aviso}
        </p>
      )}

      <div className="documento">
        <div className="documento__principal">
          <SeccionCliente
            cliente={borrador.cliente}
            alCambiar={(cambio) => cambiar((actual) => ({ ...actual, cliente: cambio(actual.cliente) }))}
            alEncontrar={alEncontrarCliente}
            errores={errores}
          />

          <section className="panel" aria-labelledby={`${id}-productos`}>
            <h2 id={`${id}-productos`}>Productos individuales</h2>
            <BuscadorProductos etiqueta="Agregar producto a la cotización" alElegir={agregarProducto} />

            {borrador.items.length > 0 && (
              <div className="tabla-contenedor">
                <table className="tabla tabla--compacta" aria-labelledby={`${id}-productos`}>
                  <thead>
                    <tr>
                      <th scope="col">Producto</th>
                      <th scope="col" className="tabla__numero">
                        Precio
                      </th>
                      <th scope="col">Cantidad</th>
                      <th scope="col" className="tabla__numero">
                        Total
                      </th>
                      <th scope="col">
                        <span className="solo-lectores">Acciones</span>
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {borrador.items.map((item, indice) => {
                      const linea = calculo?.items[indice]
                      return (
                        <tr key={item.productoId}>
                          <th scope="row" className="tabla__texto">
                            {item.nombre}
                            <span className="tabla__secundario rotulo">{item.sku}</span>
                            {error(`items.${indice}.productoId`)}
                          </th>
                          <td className="tabla__numero">{formatoDinero(linea?.precioUnitario ?? item.precioUnitario)}</td>
                          <td>
                            <input
                              className="entrada-numero"
                              type="number"
                              min={1}
                              step={1}
                              aria-label={`Cantidad de ${item.nombre}`}
                              value={item.cantidad}
                              onChange={(evento) =>
                                cambiar((actual) => ({
                                  ...actual,
                                  items: actual.items.map((otro) =>
                                    otro.productoId === item.productoId ? { ...otro, cantidad: evento.target.value } : otro,
                                  ),
                                }))
                              }
                              {...conError(`items.${indice}.cantidad`)}
                            />
                            {linea?.stock !== undefined && <span className="tabla__secundario">{linea.stock} en stock</span>}
                            {error(`items.${indice}.cantidad`)}
                          </td>
                          <td className="tabla__numero">{linea ? formatoDinero(linea.totalLinea) : '—'}</td>
                          <td className="tabla__acciones">
                            <button
                              type="button"
                              className="boton boton--chico"
                              onClick={() =>
                                cambiar((actual) => ({
                                  ...actual,
                                  items: actual.items.filter((otro) => otro.productoId !== item.productoId),
                                }))
                              }
                            >
                              Quitar<span className="solo-lectores"> {item.nombre}</span>
                            </button>
                          </td>
                        </tr>
                      )
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {error('items')}
          </section>

          <section className="panel" aria-labelledby={`${id}-boxes`}>
            <h2 id={`${id}-boxes`}>Posi Box</h2>
            <p className="campo__ayuda panel__nota">
              Hasta 4 unidades por box. Puedes pedir varias boxes iguales y combinar boxes con productos individuales.
            </p>

            {borrador.boxes.length > 0 && (
              <ul className="boxes">
                {borrador.boxes.map((box, indice) => (
                  <TarjetaBox
                    key={box.clave}
                    box={box}
                    indice={indice}
                    catalogo={boxesDelCatalogo}
                    linea={calculo?.boxes[indice]}
                    errores={errores}
                    puedePonerPrecio={puede(usuario, 'cotizacion.precio_box_personalizada')}
                    alCambiar={(cambiada) => cambiarBox(box.clave, cambiada)}
                    alQuitar={() =>
                      cambiar((actual) => ({ ...actual, boxes: actual.boxes.filter((otra) => otra.clave !== box.clave) }))
                    }
                  />
                ))}
              </ul>
            )}
            {error('boxes')}

            <div className="acciones">
              <button type="button" className="boton" onClick={() => setEligiendoBox(true)}>
                Agregar Posi Box preestablecida
              </button>
              <button
                type="button"
                className="boton"
                onClick={() => cambiar((actual) => ({ ...actual, boxes: [...actual.boxes, boxPersonalizada()] }))}
              >
                Armar Posi Box personalizada
              </button>
            </div>
          </section>

          <SeccionCondiciones
            condiciones={borrador.condiciones}
            alCambiar={(condiciones) => cambiar((actual) => ({ ...actual, condiciones }))}
            errores={errores}
          />

          <section className="panel" aria-labelledby={`${id}-cierre`}>
            <h2 id={`${id}-cierre`}>Descuento y observación</h2>
            <div className="rejilla rejilla--descuento">
              <div className="campo">
                <label htmlFor={`${id}-descuento`}>Descuento (%)</label>
                <input
                  id={`${id}-descuento`}
                  className="entrada-numero entrada-numero--ancha"
                  inputMode="decimal"
                  autoComplete="off"
                  value={borrador.descuento}
                  onChange={(evento) => {
                    setDescuentoTocado(true)
                    cambiar((actual) => ({ ...actual, descuento: evento.target.value }))
                  }}
                  aria-describedby={`${id}-descuento-ayuda`}
                  {...conError('descuentoPorcentaje')}
                />
                <p className="campo__ayuda" id={`${id}-descuento-ayuda`}>
                  De 0 a 100, sobre el total de productos.
                </p>
                {error('descuentoPorcentaje')}
              </div>
              <div className="campo">
                <label htmlFor={`${id}-observacion`}>Observación (opcional)</label>
                <textarea
                  id={`${id}-observacion`}
                  rows={3}
                  maxLength={1000}
                  value={borrador.observacion}
                  onChange={(evento) => cambiar((actual) => ({ ...actual, observacion: evento.target.value }))}
                  {...conError('observacion')}
                />
                {error('observacion')}
              </div>
            </div>
          </section>
        </div>

        <aside className="documento__lateral" aria-label="Totales y acciones">
          <section className="panel panel--fijo">
            <h2>Totales</h2>
            {!hayLineas ? (
              <p className="campo__ayuda">Agrega productos o una Posi Box para ver los totales.</p>
            ) : faltaCompletar ? (
              <p className="mensaje mensaje--neutro" role="status">
                Completa o corrige los datos marcados para calcular los totales.
              </p>
            ) : errorDeCalculo ? (
              <p className="mensaje mensaje--error" role="alert">
                {mensajeDe(errorDeCalculo)}
              </p>
            ) : ultimoCalculo ? (
              <div className={calculo ? undefined : 'totales--recalculando'} aria-busy={!calculo}>
                <ResumenTotales
                  totales={ultimoCalculo.totales}
                  descuentoPorcentaje={ultimoCalculo.descuentoPorcentaje}
                  ivaPorcentaje={ultimoCalculo.ivaPorcentaje}
                />
              </div>
            ) : (
              <p role="status">Calculando…</p>
            )}
            <p className="campo__ayuda">Precios con IVA incluido. Los totales los calcula el sistema.</p>

            {faltantes.length > 0 && (
              <div className="mensaje mensaje--error" role="alert">
                <p>No hay stock suficiente:</p>
                <ul className="lista-simple">
                  {faltantes.map((faltante) => (
                    <li key={faltante.productoId}>
                      {faltante.nombre}: pides {faltante.pedido}, hay {faltante.disponible}.
                    </li>
                  ))}
                </ul>
              </div>
            )}

            {errorDeAccion && (
              <p className="mensaje mensaje--error" role="alert">
                {mensajeDe(errorDeAccion)}
              </p>
            )}

            <div className="acciones acciones--columna">
              <button
                type="button"
                className="boton boton--principal"
                disabled={ocupado || (inicial !== null && !hayCambios)}
                onClick={() => guardar.mutate()}
              >
                {guardar.isPending ? 'Guardando…' : inicial ? 'Guardar cambios' : 'Guardar borrador'}
              </button>
              {puedeAprobar && (
                <button
                  type="button"
                  className="boton"
                  disabled={ocupado || !hayLineas || faltantes.length > 0}
                  onClick={() => setConfirmando('aprobar')}
                >
                  Aprobar y generar orden
                </button>
              )}
              {/* La proforma sale de lo guardado: con cambios pendientes no diría lo que se ve en pantalla. */}
              {inicial && !hayCambios && (
                <>
                  <BotonDescarga ruta={`/cotizaciones/${inicial.id}/proforma`}>Descargar proforma (PDF)</BotonDescarga>
                  {inicial.puedeEnviar && <EnviarProforma cotizacion={inicial} />}
                </>
              )}
              {inicial && (
                <button type="button" className="boton boton--peligro" disabled={ocupado} onClick={() => setConfirmando('anular')}>
                  Anular cotización
                </button>
              )}
            </div>
            <p className="campo__ayuda" role="status">
              {inicial === null
                ? 'Todavía no está guardada. Guarda el borrador para poder aprobarla.'
                : hayCambios
                  ? 'Hay cambios sin guardar. Guárdalos para descargar o enviar la proforma.'
                  : 'Todos los cambios están guardados.'}
            </p>
          </section>
        </aside>
      </div>

      {eligiendoBox && (
        <Dialogo titulo="Agregar Posi Box preestablecida" alCerrar={() => setEligiendoBox(false)}>
          {catalogoBoxes.isPending ? (
            <p role="status">Cargando…</p>
          ) : catalogoBoxes.isError ? (
            <p className="mensaje mensaje--error" role="alert">
              {mensajeDe(catalogoBoxes.error)}
            </p>
          ) : (
            <ul className="selector-boxes">
              {catalogoBoxes.data.map((origen) => (
                <li key={origen.id}>
                  <div>
                    <p className="selector-boxes__nombre">
                      {origen.nombre} <span className="rotulo">{origen.codigo}</span>
                    </p>
                    <p className="campo__ayuda">{origen.items.map((item) => `${item.cantidad} × ${item.nombre}`).join(' · ')}</p>
                    {!origen.disponible && <p className="campo__error">Sin stock suficiente de alguno de sus productos.</p>}
                  </div>
                  <p className="buscador__precio">{formatoDinero(origen.precioVenta)}</p>
                  <button
                    type="button"
                    className="boton boton--chico"
                    disabled={!origen.disponible}
                    onClick={() => {
                      cambiar((actual) => ({ ...actual, boxes: [...actual.boxes, boxDePreestablecida(origen)] }))
                      setEligiendoBox(false)
                    }}
                  >
                    Agregar<span className="solo-lectores"> {origen.nombre}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
          <div className="dialogo__acciones">
            <button type="button" className="boton" onClick={() => setEligiendoBox(false)}>
              Cerrar
            </button>
          </div>
        </Dialogo>
      )}

      {confirmando === 'aprobar' && (
        <Dialogo titulo="¿Aprobar la cotización?" alCerrar={() => setConfirmando(null)}>
          <p>
            Se generará la orden de pedido{ultimoCalculo ? ` por ${formatoDinero(ultimoCalculo.totales.totalPagar)}` : ''} y la
            cotización ya no se podrá editar ni anular.
          </p>
          {hayCambios && <p className="campo__ayuda">Antes se guardarán los cambios pendientes.</p>}
          <div className="dialogo__acciones">
            <button type="button" className="boton" disabled={aprobar.isPending} onClick={() => setConfirmando(null)}>
              Seguir editando
            </button>
            <button type="button" className="boton boton--principal" disabled={aprobar.isPending} onClick={() => aprobar.mutate()}>
              {aprobar.isPending ? 'Aprobando…' : 'Aprobar y generar orden'}
            </button>
          </div>
        </Dialogo>
      )}

      {confirmando === 'anular' && inicial && (
        <Dialogo titulo={`¿Anular ${inicial.numero}?`} alCerrar={() => setConfirmando(null)}>
          <p>La cotización quedará anulada y no se podrá volver a editar ni aprobar.</p>
          <div className="dialogo__acciones">
            <button type="button" className="boton" disabled={anular.isPending} onClick={() => setConfirmando(null)}>
              Conservarla
            </button>
            <button type="button" className="boton boton--peligro" disabled={anular.isPending} onClick={() => anular.mutate()}>
              {anular.isPending ? 'Anulando…' : 'Anular cotización'}
            </button>
          </div>
        </Dialogo>
      )}
    </form>
  )
}
