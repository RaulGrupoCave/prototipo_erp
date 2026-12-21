import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { Link, useNavigate } from 'react-router'
import { api, camposDe, ErrorApi, mensajeDe } from '../../shared/api.ts'
import { Dialogo } from '../../shared/Dialogo.tsx'
import { formatoDinero, formatoFechaHora, NOMBRE_MEDIO_PAGO, pagoPropuestoLegible } from '../../shared/formato.ts'
import type { Bodega, CalculoPartes, Contribuyente, DatosSri, RegistroCliente } from '../../shared/tipos.ts'
import { useRetrasado } from '../../shared/useRetrasado.ts'
import { puede, useUsuario } from '../auth/sesion.ts'
import {
  claveDeRegistro,
  cuerpoDe,
  type FormularioDeRegistro,
  formularioDesde,
  montosDe,
  NOMBRE_CONDICION,
  partesVacias,
  sigueLaPropuesta,
} from './contabilidad.ts'
import { FormularioBodega } from './FormularioBodega.tsx'

/**
 * Registro del cliente de una orden (PLAN 6.2–6.4). Contabilidad revisa lo que ingresó el
 * vendedor, asigna tipo de cliente, vendedor y bodega, y define la condición de pago. El
 * navegador solo guarda lo escrito: las sumas de las partes las hace la API, y nada queda
 * registrado hasta confirmar.
 */
export function FormularioRegistro({ registro }: { registro: RegistroCliente }) {
  const id = useId()
  const usuario = useUsuario()
  const navegar = useNavigate()
  const consultas = useQueryClient()
  const { orden, cliente, opciones, limites, pagoPropuesto } = registro
  const rutaPartes = `/ordenes/${orden.id}/registro-cliente/partes`

  const [formulario, setFormulario] = useState<FormularioDeRegistro>(() => formularioDesde(registro))
  const [sri, setSri] = useState<DatosSri | null>(cliente.sri)
  const [confirmando, setConfirmando] = useState(false)
  const [agregandoBodega, setAgregandoBodega] = useState(false)
  const [aviso, setAviso] = useState<string | null>(null)

  const porPartes = formulario.condicionPago === 'POR_PARTES'

  // ── Vista previa del pago por partes: la suma y lo que falta los calcula la API ──
  const clave = JSON.stringify(montosDe(formulario.partes))
  const claveRetrasada = useRetrasado(clave, 350)
  const vistaPrevia = useQuery({
    queryKey: [...claveDeRegistro(orden.id), 'partes', claveRetrasada],
    queryFn: async () =>
      (await api<{ calculo: CalculoPartes }>(rutaPartes, { metodo: 'POST', cuerpo: { partes: JSON.parse(claveRetrasada) } })).calculo,
    // Sin partes escritas no hay nada que sumar (p. ej. justo al elegir "Por partes").
    enabled: porPartes && claveRetrasada !== '[]',
    placeholderData: keepPreviousData,
    staleTime: 0,
    gcTime: 30_000,
  })
  /** La vista previa corresponde exactamente a lo que hay escrito. */
  const alDia = clave === claveRetrasada && !vistaPrevia.isFetching
  const calculo = alDia && vistaPrevia.isSuccess && !vistaPrevia.isPlaceholderData ? vistaPrevia.data : undefined
  const errorDeCalculo = clave === claveRetrasada && vistaPrevia.isError && !vistaPrevia.isFetching ? vistaPrevia.error : null

  const registrar = useMutation({
    mutationFn: () =>
      api<{ orden: { id: number; numero: string } }>(`/ordenes/${orden.id}/registro-cliente`, {
        metodo: 'POST',
        cuerpo: cuerpoDe(formulario),
      }),
    onSuccess: ({ orden: registrada }) => {
      void consultas.invalidateQueries({ queryKey: ['ordenes'] })
      void consultas.invalidateQueries({ queryKey: ['orden', registrada.id] })
      void navegar('/contabilidad', {
        state: { aviso: `Se registró al cliente de la orden ${registrada.numero}. La orden pasó a Finanzas.` },
      })
    },
    onError: (error) => {
      // Otro usuario la registró mientras tanto: se vuelve a pedir para mostrar cómo quedó.
      if (error instanceof ErrorApi && error.estado === 409) {
        void consultas.invalidateQueries({ queryKey: ['orden', orden.id] })
      }
    },
    onSettled: () => setConfirmando(false),
  })

  /** Todo cambio pasa por aquí: limpia avisos y errores de la respuesta anterior. */
  function cambiar(cambio: (actual: FormularioDeRegistro) => FormularioDeRegistro) {
    if (registrar.isError) registrar.reset()
    setAviso(null)
    setFormulario(cambio)
  }
  const campo = (nombre: keyof FormularioDeRegistro) => (valor: string) =>
    cambiar((actual) => ({ ...actual, [nombre]: valor }))

  /** Reparte el total en partes iguales (lo calcula la API). */
  const repartir = useMutation({
    mutationFn: async (numero: number) =>
      (await api<{ calculo: CalculoPartes }>(rutaPartes, { metodo: 'POST', cuerpo: { partes: Array.from({ length: numero }, () => '') } }))
        .calculo.partesIguales,
    onSuccess: (iguales, numero) =>
      // Si el total no alcanza para repartirlo, quedan los campos vacíos para escribirlos a mano.
      cambiar((actual) => ({ ...actual, partes: iguales.length === numero ? iguales : Array.from({ length: numero }, () => '') })),
  })

  function elegirCondicion(condicion: 'COMPLETO' | 'POR_PARTES') {
    // Las cuotas empiezan vacías: se escriben a mano, o se reparten con el botón si son iguales.
    cambiar((actual) => ({
      ...actual,
      condicionPago: condicion,
      partes: condicion === 'POR_PARTES' && actual.partes.length === 0 ? partesVacias(limites.minPartes) : actual.partes,
    }))
  }

  /** Cambia cuántas partes hay sin tocar los montos ya escritos. */
  function cambiarNumeroDePartes(texto: string) {
    const numero = Number(texto)
    if (!Number.isInteger(numero) || numero < limites.minPartes || numero > limites.maxPartes) return false
    if (numero === formulario.partes.length) return true
    cambiar((actual) => ({
      ...actual,
      partes: Array.from({ length: numero }, (_, indice) => actual.partes[indice] ?? ''),
    }))
    return true
  }

  const consultarSri = useMutation({
    mutationFn: () =>
      api<{ contribuyente: Contribuyente }>('/sri/consultar', { metodo: 'POST', cuerpo: { identificacion: cliente.identificacion } }),
    onSuccess: ({ contribuyente }) => {
      setSri({
        razonSocial: contribuyente.razonSocial,
        direccion: contribuyente.direccion,
        ciudad: contribuyente.ciudad,
        email: contribuyente.email,
        representanteLegal: contribuyente.representanteLegal,
      })
      setAviso(null)
    },
  })

  function usarDatosDelSri() {
    if (!sri) return
    cambiar((actual) => ({
      ...actual,
      razonSocial: sri.razonSocial,
      contacto: actual.contacto.trim() === '' ? (sri.representanteLegal ?? '') : actual.contacto,
      direccion: sri.direccion ?? actual.direccion,
      ciudad: sri.ciudad ?? actual.ciudad,
      // El SRI casi nunca trae correo: no se pisa el que ya esté escrito.
      email: actual.email.trim() === '' ? (sri.email ?? '') : actual.email,
    }))
    setAviso('Se copiaron al formulario los datos del SRI. Revísalos antes de registrar.')
  }

  function alCrearBodega(bodega: Bodega) {
    // La bodega nueva entra en la lista y queda elegida.
    consultas.setQueryData<RegistroCliente>(claveDeRegistro(orden.id), (actual) =>
      actual ? { ...actual, opciones: { ...actual.opciones, bodegas: [...actual.opciones.bodegas, bodega] } } : actual,
    )
    cambiar((actual) => ({ ...actual, bodegaId: String(bodega.id) }))
    setAgregandoBodega(false)
    setAviso(`Se creó la bodega ${bodega.codigo} · ${bodega.nombre} y quedó elegida para esta orden.`)
  }

  // Errores por campo: los de la vista previa de las partes y los de registrar.
  const errores = { ...camposDe(errorDeCalculo), ...camposDe(registrar.error) }
  const hayErroresDeCampo = Object.keys(camposDe(registrar.error)).length > 0
  const error = (nombre: string) =>
    errores[nombre] && (
      <p className="campo__error" id={`${id}-${nombre}-error`}>
        {errores[nombre]}
      </p>
    )
  const conError = (nombre: string) =>
    errores[nombre] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${nombre}-error` } : {}

  const bodegaElegida = opciones.bodegas.find((bodega) => String(bodega.id) === formulario.bodegaId)
  const cambiaVendedor = formulario.vendedorId !== String(registro.vendedor.id)
  const vendedorElegido = opciones.vendedores.find((vendedor) => String(vendedor.id) === formulario.vendedorId)
  const apruebaPropuesta = sigueLaPropuesta(registro, formulario)
  const esClienteNuevo = cliente.estado === 'PRE_REGISTRO'

  return (
    <form onSubmit={(evento) => evento.preventDefault()} noValidate>
      <div className="documento">
        <div className="documento__principal">
          {/* ── Datos del cliente ── */}
          <section className="panel" aria-labelledby={`${id}-titulo-cliente`}>
            <h2 id={`${id}-titulo-cliente`}>Datos del cliente</h2>
            <p className="campo__ayuda panel__nota">
              {esClienteNuevo
                ? 'Cliente nuevo: lo ingresó el vendedor al cotizar. Revisa sus datos y corrige lo que haga falta.'
                : 'Este cliente ya fue registrado antes. Confirma que sus datos sigan vigentes.'}
            </p>

            <dl className="ficha registro__identificacion">
              <div>
                <dt>{cliente.tipoIdentificacion === 'RUC' ? 'RUC' : 'Cédula'}</dt>
                <dd className="rotulo">{cliente.identificacion}</dd>
              </div>
              <div>
                <dt>Estado</dt>
                <dd>
                  <span className={`etiqueta etiqueta--${esClienteNuevo ? 'aviso' : 'ok'}`}>
                    {esClienteNuevo ? 'Pendiente de registro' : 'Ya registrado'}
                  </span>
                </dd>
              </div>
            </dl>

            <div className="registro__sri">
              <h3>Según el SRI</h3>
              {sri ? (
                <>
                  <dl className="ficha">
                    <div>
                      <dt>Nombre o razón social</dt>
                      <dd>{sri.razonSocial}</dd>
                    </div>
                    <div>
                      <dt>Dirección</dt>
                      <dd>{[sri.direccion, sri.ciudad].filter(Boolean).join(', ') || '—'}</dd>
                    </div>
                    {sri.representanteLegal && (
                      <div>
                        <dt>Representante legal</dt>
                        <dd>{sri.representanteLegal}</dd>
                      </div>
                    )}
                    <div>
                      <dt>Correo</dt>
                      <dd>{sri.email ?? 'El SRI no lo informa'}</dd>
                    </div>
                  </dl>
                  {cliente.datosCorregidos && (
                    <p className="registro__sri-nota">
                      <strong>El vendedor cambió alguno de estos datos al cotizar.</strong> Compáralos con los de abajo.
                    </p>
                  )}
                </>
              ) : (
                <p className="campo__ayuda">No hay una consulta al SRI guardada para este cliente.</p>
              )}
              <div className="acciones">
                {sri && (
                  <button type="button" className="boton boton--chico" onClick={usarDatosDelSri}>
                    Usar los datos del SRI
                  </button>
                )}
                {puede(usuario, 'sri.consultar') && (
                  <button
                    type="button"
                    className="boton boton--chico"
                    disabled={consultarSri.isPending}
                    onClick={() => consultarSri.mutate()}
                  >
                    {consultarSri.isPending ? 'Consultando…' : sri ? 'Consultar de nuevo' : 'Consultar SRI'}
                  </button>
                )}
              </div>
              {consultarSri.isError && (
                <p className="campo__error" role="alert">
                  {mensajeDe(consultarSri.error)}
                </p>
              )}
            </div>

            <div className="campo">
              <label htmlFor={`${id}-razonSocial`}>Nombre o razón social</label>
              <input
                id={`${id}-razonSocial`}
                autoComplete="off"
                value={formulario.razonSocial}
                onChange={(evento) => campo('razonSocial')(evento.target.value)}
                {...conError('cliente.razonSocial')}
              />
              {error('cliente.razonSocial')}
            </div>

            <div className="campo">
              <label htmlFor={`${id}-contacto`}>Contacto</label>
              <input
                id={`${id}-contacto`}
                autoComplete="off"
                value={formulario.contacto}
                onChange={(evento) => campo('contacto')(evento.target.value)}
                {...conError('cliente.contacto')}
              />
              {error('cliente.contacto')}
            </div>

            <div className="rejilla rejilla--2">
              <div className="campo">
                <label htmlFor={`${id}-direccion`}>Dirección</label>
                <input
                  id={`${id}-direccion`}
                  autoComplete="off"
                  value={formulario.direccion}
                  onChange={(evento) => campo('direccion')(evento.target.value)}
                  {...conError('cliente.direccion')}
                />
                {error('cliente.direccion')}
              </div>
              <div className="campo">
                <label htmlFor={`${id}-ciudad`}>Ciudad</label>
                <input
                  id={`${id}-ciudad`}
                  autoComplete="off"
                  value={formulario.ciudad}
                  onChange={(evento) => campo('ciudad')(evento.target.value)}
                  {...conError('cliente.ciudad')}
                />
                {error('cliente.ciudad')}
              </div>
              <div className="campo">
                <label htmlFor={`${id}-email`}>Correo</label>
                <input
                  id={`${id}-email`}
                  type="email"
                  autoComplete="off"
                  value={formulario.email}
                  onChange={(evento) => campo('email')(evento.target.value)}
                  {...conError('cliente.email')}
                />
                {error('cliente.email')}
              </div>
              <div className="campo">
                <label htmlFor={`${id}-telefono`}>Teléfono</label>
                <input
                  id={`${id}-telefono`}
                  type="tel"
                  autoComplete="off"
                  value={formulario.telefono}
                  onChange={(evento) => campo('telefono')(evento.target.value)}
                  {...conError('cliente.telefono')}
                />
                {error('cliente.telefono')}
              </div>
            </div>
          </section>

          {/* ── Lo que asigna Contabilidad ── */}
          <section className="panel" aria-labelledby={`${id}-titulo-asignacion`}>
            <h2 id={`${id}-titulo-asignacion`}>Tipo de cliente, vendedor y bodega</h2>

            <div className="rejilla rejilla--2">
              <div className="campo">
                <label htmlFor={`${id}-tipoClienteId`}>Tipo de cliente</label>
                <select
                  id={`${id}-tipoClienteId`}
                  value={formulario.tipoClienteId}
                  onChange={(evento) => campo('tipoClienteId')(evento.target.value)}
                  {...conError('tipoClienteId')}
                >
                  <option value="">Elige un tipo…</option>
                  {opciones.tiposCliente.map((tipo) => (
                    <option key={tipo.id} value={tipo.id}>
                      {tipo.nombre}
                    </option>
                  ))}
                </select>
                {error('tipoClienteId')}
              </div>

              <div className="campo">
                <label htmlFor={`${id}-vendedorId`}>Vendedor</label>
                <select
                  id={`${id}-vendedorId`}
                  value={formulario.vendedorId}
                  disabled={!registro.puedeCambiarVendedor}
                  onChange={(evento) => campo('vendedorId')(evento.target.value)}
                  aria-describedby={`${id}-vendedorId-ayuda`}
                  {...conError('vendedorId')}
                >
                  {opciones.vendedores.map((vendedor) => (
                    <option key={vendedor.id} value={vendedor.id}>
                      {vendedor.nombre}
                    </option>
                  ))}
                </select>
                <p className="campo__ayuda" id={`${id}-vendedorId-ayuda`}>
                  {cambiaVendedor
                    ? `Hizo la cotización ${registro.vendedor.nombre}. Al registrar, la orden pasará a ${vendedorElegido?.nombre ?? 'otro vendedor'} y ${registro.vendedor.nombre} dejará de verla.`
                    : 'Es quien hizo la cotización. Solo Contabilidad puede cambiarlo.'}
                </p>
                {error('vendedorId')}
              </div>
            </div>

            <div className="campo">
              <label htmlFor={`${id}-bodegaId`}>Bodega que despacha</label>
              <div className="registro__bodega">
                <select
                  id={`${id}-bodegaId`}
                  value={formulario.bodegaId}
                  onChange={(evento) => campo('bodegaId')(evento.target.value)}
                  aria-describedby={`${id}-bodegaId-ayuda`}
                  {...conError('bodegaId')}
                >
                  <option value="">Elige una bodega…</option>
                  {opciones.bodegas.map((bodega) => (
                    <option key={bodega.id} value={bodega.id}>
                      {bodega.codigo} · {bodega.nombre}
                      {bodega.esDefault ? ' (por defecto)' : ''}
                    </option>
                  ))}
                </select>
                {registro.puedeAgregarBodega && (
                  <button type="button" className="boton" onClick={() => setAgregandoBodega(true)}>
                    Agregar bodega
                  </button>
                )}
              </div>
              <p className="campo__ayuda" id={`${id}-bodegaId-ayuda`}>
                {bodegaElegida
                  ? `${bodegaElegida.direccion ? `${bodegaElegida.direccion}. ` : ''}${
                      bodegaElegida.encargado
                        ? `Encargado: ${bodegaElegida.encargado.nombre}; recibirá el aviso cuando Finanzas apruebe el despacho.`
                        : 'Esta bodega no tiene encargado.'
                    }`
                  : 'Desde esta bodega se despachará la orden.'}
              </p>
              {error('bodegaId')}
            </div>
          </section>

          {/* ── Condición de pago ── */}
          <section className="panel" aria-labelledby={`${id}-titulo-pago`}>
            <h2 id={`${id}-titulo-pago`}>Condición de pago</h2>
            {pagoPropuesto && (
              <div className={`mensaje mensaje--${apruebaPropuesta ? 'ok' : 'neutro'}`} role="status">
                <p>
                  El vendedor registró: <strong>{pagoPropuestoLegible(pagoPropuesto.formaPago, pagoPropuesto.creditoMeses)}</strong>
                  {pagoPropuesto.medioPago && <> · {NOMBRE_MEDIO_PAGO[pagoPropuesto.medioPago]}</>}.{' '}
                  {apruebaPropuesta
                    ? porPartes
                      ? 'Define cuántas partes son y el monto de cada una; al registrar al cliente lo apruebas.'
                      : 'Ya está elegido aquí abajo: al registrar al cliente lo apruebas.'
                    : 'Lo que hay aquí abajo es distinto: al registrar quedará lo que definas tú.'}
                </p>
                {!apruebaPropuesta && (
                  <button
                    type="button"
                    className="boton boton--chico"
                    onClick={() => elegirCondicion(pagoPropuesto.condicionPago)}
                  >
                    Volver a lo que registró el vendedor
                  </button>
                )}
              </div>
            )}

            <fieldset className="campo campo--grupo" {...conError('condicionPago')}>
              <legend>¿Cómo va a pagar el cliente?</legend>
              <p className="campo__ayuda">
                Total de la orden: <strong>{formatoDinero(orden.totalPagar)}</strong>. Finanzas registrará los pagos según lo
                que definas aquí.
              </p>
              <label className="opcion">
                <input
                  type="radio"
                  name={`${id}-condicion`}
                  checked={formulario.condicionPago === 'COMPLETO'}
                  onChange={() => elegirCondicion('COMPLETO')}
                />
                {NOMBRE_CONDICION.COMPLETO}: un solo pago por el total
              </label>
              <label className="opcion">
                <input
                  type="radio"
                  name={`${id}-condicion`}
                  checked={porPartes}
                  onChange={() => elegirCondicion('POR_PARTES')}
                />
                {NOMBRE_CONDICION.POR_PARTES}: varios pagos que suman el total
              </label>
              {error('condicionPago')}
            </fieldset>

            {porPartes && (
              <div className="partes">
                <div className="partes__controles">
                  <div className="campo">
                    <label htmlFor={`${id}-numeroPartes`}>Número de partes</label>
                    {/* Se aplica al salir del campo: escribir "24" no debe pasar por 2 partes y borrar montos. */}
                    <input
                      key={formulario.partes.length}
                      id={`${id}-numeroPartes`}
                      className="entrada-numero"
                      type="number"
                      min={limites.minPartes}
                      max={limites.maxPartes}
                      step={1}
                      defaultValue={formulario.partes.length}
                      onBlur={(evento) => {
                        if (!cambiarNumeroDePartes(evento.target.value)) evento.target.value = String(formulario.partes.length)
                      }}
                      onKeyDown={(evento) => {
                        if (evento.key === 'Enter') evento.currentTarget.blur()
                      }}
                    />
                  </div>
                  <button
                    type="button"
                    className="boton"
                    disabled={repartir.isPending || formulario.partes.length === 0}
                    onClick={() => repartir.mutate(formulario.partes.length)}
                  >
                    {repartir.isPending ? 'Repartiendo…' : 'Repartir en partes iguales'}
                  </button>
                </div>
                {repartir.isError && (
                  <p className="campo__error" role="alert">
                    {mensajeDe(repartir.error)}
                  </p>
                )}

                <ol className="partes__lista">
                  {formulario.partes.map((monto, indice) => (
                    <li key={indice} className="campo">
                      <label htmlFor={`${id}-parte-${indice}`}>Parte {indice + 1}</label>
                      <div className="partes__monto">
                        <span aria-hidden="true">$</span>
                        <input
                          id={`${id}-parte-${indice}`}
                          className="entrada-numero entrada-numero--ancha"
                          inputMode="decimal"
                          autoComplete="off"
                          value={monto}
                          onChange={(evento) =>
                            cambiar((actual) => ({
                              ...actual,
                              partes: actual.partes.map((otro, posicion) => (posicion === indice ? evento.target.value : otro)),
                            }))
                          }
                          {...conError(`partes.${indice}`)}
                        />
                      </div>
                      {error(`partes.${indice}`)}
                    </li>
                  ))}
                </ol>

                {errorDeCalculo && !(errorDeCalculo instanceof ErrorApi && errorDeCalculo.estado === 400) ? (
                  <p className="mensaje mensaje--error" role="alert">
                    {mensajeDe(errorDeCalculo)}
                  </p>
                ) : vistaPrevia.data && !errorDeCalculo ? (
                  <ResumenDePartes calculo={vistaPrevia.data} alDia={calculo !== undefined} />
                ) : null}
                {error('partes')}
              </div>
            )}
          </section>

          <section className="panel" aria-labelledby={`${id}-titulo-observacion`}>
            <h2 id={`${id}-titulo-observacion`}>Observación de la revisión</h2>
            <div className="campo">
              <label htmlFor={`${id}-observacion`}>Observación (opcional)</label>
              <textarea
                id={`${id}-observacion`}
                rows={3}
                maxLength={500}
                value={formulario.observacion}
                onChange={(evento) => campo('observacion')(evento.target.value)}
                aria-describedby={`${id}-observacion-ayuda`}
                {...conError('observacion')}
              />
              <p className="campo__ayuda" id={`${id}-observacion-ayuda`}>
                Queda en la orden: la verán Finanzas y el vendedor.
              </p>
              {error('observacion')}
            </div>
          </section>
        </div>

        {/* ── Resumen de la orden y acción ── */}
        <aside className="documento__lateral" aria-label="Orden y registro">
          <section className="panel panel--fijo">
            <h2>
              Orden <span className="rotulo">{orden.numero}</span>
            </h2>
            <dl className="totales">
              <div>
                <dt>Generada</dt>
                <dd>{formatoFechaHora(orden.creadaEn)}</dd>
              </div>
              <div className="totales__pagar">
                <dt>Total a pagar</dt>
                <dd>{formatoDinero(orden.totalPagar)}</dd>
              </div>
            </dl>
            <p className="campo__ayuda">
              <Link className="enlace" to={`/ordenes/${orden.id}`} target="_blank" rel="noreferrer">
                Ver los productos de la orden
              </Link>{' '}
              (se abre en otra pestaña).
            </p>

            {aviso && (
              <p className="mensaje mensaje--ok" role="status">
                {aviso}
              </p>
            )}
            {registrar.isError && (
              <p className="mensaje mensaje--error" role="alert">
                {hayErroresDeCampo ? 'Revisa los datos marcados en el formulario.' : mensajeDe(registrar.error)}
              </p>
            )}

            <div className="acciones acciones--columna">
              <button
                type="button"
                className="boton boton--principal"
                disabled={registrar.isPending || !registro.puedeRegistrar}
                onClick={() => setConfirmando(true)}
              >
                Registrar cliente
              </button>
            </div>
            <p className="campo__ayuda" role="status">
              {registro.puedeRegistrar
                ? 'Al registrar, el cliente queda registrado y la orden pasa a Finanzas.'
                : 'Tu usuario no puede definir la condición de pago.'}
            </p>
          </section>
        </aside>
      </div>

      {agregandoBodega && (
        <Dialogo titulo="Agregar bodega" alCerrar={() => setAgregandoBodega(false)}>
          <FormularioBodega encargados={opciones.encargados} alCrear={alCrearBodega} alCancelar={() => setAgregandoBodega(false)} />
        </Dialogo>
      )}

      {confirmando && (
        <Dialogo titulo={`¿Registrar al cliente de ${orden.numero}?`} alCerrar={() => setConfirmando(false)}>
          <p>
            <strong>{formulario.razonSocial.trim() || 'El cliente'}</strong> quedará registrado y la orden pasará a Finanzas
            {formulario.condicionPago === 'COMPLETO' && <>, con pago completo de {formatoDinero(orden.totalPagar)}</>}
            {porPartes && <>, con pago en {formulario.partes.length} partes</>}.
            {pagoPropuesto && (apruebaPropuesta ? ' Apruebas la forma de pago que registró el vendedor.' : ' Cambias la forma de pago que registró el vendedor.')}
          </p>
          <p className="campo__ayuda">Después de registrar, estos datos ya no se cambian desde esta pantalla.</p>
          <div className="dialogo__acciones">
            <button type="button" className="boton" disabled={registrar.isPending} onClick={() => setConfirmando(false)}>
              Seguir revisando
            </button>
            <button type="button" className="boton boton--principal" disabled={registrar.isPending} onClick={() => registrar.mutate()}>
              {registrar.isPending ? 'Registrando…' : 'Registrar cliente'}
            </button>
          </div>
        </Dialogo>
      )}
    </form>
  )
}

/** Cuánto suman las partes y si cuadran con el total; los importes vienen de la API. */
function ResumenDePartes({ calculo, alDia }: { calculo: CalculoPartes; alDia: boolean }) {
  const cuadra = calculo.estado === 'CUADRA'
  return (
    <p
      className={`mensaje mensaje--${cuadra ? 'ok' : 'neutro'}${alDia ? '' : ' partes__resumen--recalculando'}`}
      role="status"
      aria-busy={!alDia}
    >
      Las partes suman <strong>{formatoDinero(calculo.suma)}</strong> de {formatoDinero(calculo.total)}.{' '}
      {cuadra ? (
        'Cuadra con el total de la orden.'
      ) : (
        <strong>
          {calculo.estado === 'FALTA' ? 'Faltan' : 'Sobran'} {formatoDinero(calculo.diferencia)}.
        </strong>
      )}
    </p>
  )
}
