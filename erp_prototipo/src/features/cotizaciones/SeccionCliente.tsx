import { useMutation } from '@tanstack/react-query'
import { useEffect, useId, useRef, useState } from 'react'
import { api, mensajeDe } from '../../shared/api.ts'
import { formatoPorcentaje } from '../../shared/formato.ts'
import type { ClienteEncontrado, Contribuyente } from '../../shared/tipos.ts'
import { puede, useUsuario } from '../auth/sesion.ts'
import type { ClienteBorrador } from './borrador.ts'

interface Props {
  cliente: ClienteBorrador
  /** Recibe cómo cambian los datos: una respuesta del SRI no pisa lo que se escribió mientras llegaba. */
  alCambiar: (cambio: (actual: ClienteBorrador) => ClienteBorrador) => void
  /** Se encontró un cliente que ya existe: trae el % de su última cotización aprobada (D23). */
  alEncontrar: (cliente: ClienteEncontrado) => void
  /** Errores de la API por campo: `cliente.email`, `cliente.identificacion`… */
  errores: Record<string, string>
}

type Aviso = { tono: 'ok' | 'error' | 'neutro'; texto: string } | null

interface Resultado {
  encontrado: ClienteEncontrado | null
  contribuyente: Contribuyente | null
  /** Por qué no hay datos del SRI, si se consultó y falló. */
  errorSri: unknown
}

/** Con 13 dígitos es un RUC completo; con 10 puede ser una cédula o un RUC a medio escribir. */
const ESPERA_MS: Record<number, number> = { 10: 1000, 13: 300 }

const vacio = (texto: string) => texto.trim() === ''

/**
 * Datos del cliente (PLAN 4.1–4.3). Al completar la cédula o el RUC se busca solo: si ya es
 * cliente se cargan sus datos, y lo que falte (o todo, si es nuevo) se trae del SRI: nombre,
 * dirección, ciudad y representante legal como contacto. Todo se puede corregir. El correo y
 * el teléfono se escriben a mano porque el SRI no los publica (D8).
 */
export function SeccionCliente({ cliente, alCambiar, alEncontrar, errores }: Props) {
  const id = useId()
  const usuario = useUsuario()
  const [aviso, setAviso] = useState<Aviso>(null)

  const cambiar = (campo: keyof ClienteBorrador) => (valor: string) => alCambiar((actual) => ({ ...actual, [campo]: valor }))
  const identificacion = cliente.identificacion.trim()
  const puedeConsultarSri = puede(usuario, 'sri.consultar')

  /** Lo que hay escrito ahora, para descartar la respuesta de una identificación que ya se cambió. */
  const escrita = useRef(identificacion)
  /** De quién son los datos en pantalla, si se cargaron solos o venían guardados. */
  const cargada = useRef(identificacion)

  /** Pone los datos de `consultada`; si los de pantalla eran de otro cliente, no deja rastro de ellos. */
  function aplicar(consultada: string, { encontrado, contribuyente }: Resultado, pisar: boolean) {
    const eraOtro = cargada.current !== '' && cargada.current !== consultada
    alCambiar((actual) => {
      const base: ClienteBorrador = eraOtro
        ? { identificacion: consultada, razonSocial: '', contacto: '', direccion: '', ciudad: '', email: '', telefono: '' }
        : actual
      const conCliente: ClienteBorrador = encontrado
        ? {
            identificacion: encontrado.identificacion,
            razonSocial: encontrado.razonSocial,
            contacto: encontrado.contacto ?? '',
            direccion: encontrado.direccion ?? '',
            ciudad: encontrado.ciudad ?? '',
            email: encontrado.email,
            telefono: encontrado.telefono ?? '',
          }
        : base
      if (!contribuyente) return conCliente

      // En un cliente ya guardado el SRI solo completa lo vacío; en uno nuevo, o si se pide, manda el SRI.
      const delSri = (campo: string, valor: string | null) => (valor !== null && (pisar || vacio(campo)) ? valor : campo)
      return {
        ...conCliente,
        razonSocial: delSri(conCliente.razonSocial, contribuyente.razonSocial),
        direccion: delSri(conCliente.direccion, contribuyente.direccion),
        ciudad: delSri(conCliente.ciudad, contribuyente.ciudad),
        // El contacto y el correo pueden ser de otra persona: nunca se pisan.
        contacto: vacio(conCliente.contacto) ? (contribuyente.representanteLegal ?? '') : conCliente.contacto,
        email: vacio(conCliente.email) ? (contribuyente.email ?? '') : conCliente.email,
      }
    })
    if (encontrado || contribuyente || eraOtro) cargada.current = encontrado || contribuyente ? consultada : ''
  }

  const pedirSri = async (consultada: string) =>
    (await api<{ contribuyente: Contribuyente }>('/sri/consultar', { metodo: 'POST', cuerpo: { identificacion: consultada } }))
      .contribuyente

  /** Busca al cliente y, si es nuevo o le faltan datos, consulta el SRI. */
  const buscar = useMutation({
    mutationFn: async (consultada: string): Promise<Resultado> => {
      const { cliente: encontrado } = await api<{ cliente: ClienteEncontrado | null }>('/clientes/buscar', {
        metodo: 'POST',
        cuerpo: { identificacion: consultada },
      })
      const completo = encontrado !== null && encontrado.direccion && encontrado.ciudad && encontrado.contacto
      if (completo || !puedeConsultarSri) return { encontrado, contribuyente: null, errorSri: null }
      try {
        return { encontrado, contribuyente: await pedirSri(consultada), errorSri: null }
      } catch (error) {
        return { encontrado, contribuyente: null, errorSri: error }
      }
    },
    onSuccess: (resultado, consultada) => {
      if (escrita.current !== consultada) return
      const { encontrado, contribuyente, errorSri } = resultado
      aplicar(consultada, resultado, encontrado === null)

      if (encontrado) {
        alEncontrar(encontrado)
        const descuento =
          Number(encontrado.descuentoPorcentaje) > 0
            ? ` Su última cotización aprobada tuvo ${formatoPorcentaje(encontrado.descuentoPorcentaje)} de descuento.`
            : ''
        setAviso({ tono: 'ok', texto: `Cliente existente: se cargaron sus datos.${descuento}` })
      } else if (contribuyente) {
        setAviso({ tono: 'ok', texto: avisoDelSri(contribuyente) })
      } else {
        setAviso({
          tono: 'neutro',
          texto: errorSri ? `Cliente nuevo. ${mensajeDe(errorSri)}` : 'Todavía no es cliente. Escribe sus datos.',
        })
      }
    },
    onError: (error, consultada) => {
      if (escrita.current === consultada) setAviso({ tono: 'error', texto: mensajeDe(error) })
    },
  })

  /** Vuelve a traer los datos del SRI, aunque ya haya otros escritos. */
  const consultarSri = useMutation({
    mutationFn: pedirSri,
    onSuccess: (contribuyente, consultada) => {
      if (escrita.current !== consultada) return
      aplicar(consultada, { encontrado: null, contribuyente, errorSri: null }, true)
      setAviso({ tono: 'ok', texto: avisoDelSri(contribuyente) })
    },
    onError: (error, consultada) => {
      if (escrita.current === consultada) setAviso({ tono: 'error', texto: mensajeDe(error) })
    },
  })

  // Búsqueda automática: solo cuando lo escrito cambia, no al abrir una cotización guardada.
  const buscarAhora = buscar.mutate
  useEffect(() => {
    const espera = ESPERA_MS[identificacion.length]
    if (identificacion === escrita.current) return
    escrita.current = identificacion
    if (espera === undefined || identificacion === cargada.current) return
    const temporizador = setTimeout(() => buscarAhora(identificacion), espera)
    return () => clearTimeout(temporizador)
  }, [identificacion, buscarAhora])

  const ocupado = buscar.isPending || consultarSri.isPending

  const conError = (campo: keyof ClienteBorrador) =>
    errores[`cliente.${campo}`] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${campo}-error` } : {}
  const error = (campo: keyof ClienteBorrador) =>
    errores[`cliente.${campo}`] && (
      <p className="campo__error" id={`${id}-${campo}-error`}>
        {errores[`cliente.${campo}`]}
      </p>
    )

  return (
    <section className="panel" aria-labelledby={`${id}-titulo`}>
      <h2 id={`${id}-titulo`}>Cliente</h2>

      <div className="campo">
        <label htmlFor={`${id}-identificacion`}>Cédula o RUC</label>
        <div className="cliente__busqueda">
          <input
            id={`${id}-identificacion`}
            className="rotulo"
            inputMode="numeric"
            autoComplete="off"
            maxLength={13}
            value={cliente.identificacion}
            onChange={(evento) => {
              setAviso(null)
              cambiar('identificacion')(evento.target.value.replace(/\D/g, ''))
            }}
            onKeyDown={(evento) => {
              if (evento.key === 'Enter') {
                evento.preventDefault()
                if (identificacion !== '' && !ocupado) buscar.mutate(identificacion)
              }
            }}
            {...conError('identificacion')}
          />
          <button type="button" className="boton" disabled={identificacion === '' || ocupado} onClick={() => buscar.mutate(identificacion)}>
            {buscar.isPending ? 'Buscando…' : 'Buscar'}
          </button>
          {puedeConsultarSri && (
            <button
              type="button"
              className="boton"
              disabled={identificacion === '' || ocupado}
              onClick={() => consultarSri.mutate(identificacion)}
            >
              {consultarSri.isPending ? 'Consultando…' : 'Consultar SRI'}
            </button>
          )}
        </div>
        <p className="campo__ayuda">10 dígitos si es cédula, 13 si es RUC. Al completarla se cargan sus datos, con lo que tenga el SRI.</p>
        {error('identificacion')}
        {aviso && (
          <p className={`mensaje mensaje--${aviso.tono} cliente__aviso`} role={aviso.tono === 'error' ? 'alert' : 'status'}>
            {aviso.texto}
          </p>
        )}
      </div>

      <div className="campo">
        <label htmlFor={`${id}-razonSocial`}>Nombre o razón social</label>
        <input
          id={`${id}-razonSocial`}
          autoComplete="off"
          value={cliente.razonSocial}
          onChange={(evento) => cambiar('razonSocial')(evento.target.value)}
          {...conError('razonSocial')}
        />
        {error('razonSocial')}
      </div>

      <div className="campo">
        <label htmlFor={`${id}-contacto`}>Contacto</label>
        <input
          id={`${id}-contacto`}
          autoComplete="off"
          value={cliente.contacto}
          onChange={(evento) => cambiar('contacto')(evento.target.value)}
          aria-describedby={`${id}-contacto-ayuda`}
          {...conError('contacto')}
        />
        <p className="campo__ayuda" id={`${id}-contacto-ayuda`}>
          Si es una empresa, se propone el representante legal que consta en el SRI.
        </p>
        {error('contacto')}
      </div>

      <div className="rejilla rejilla--2">
        <div className="campo">
          <label htmlFor={`${id}-direccion`}>Dirección</label>
          <input
            id={`${id}-direccion`}
            autoComplete="off"
            value={cliente.direccion}
            onChange={(evento) => cambiar('direccion')(evento.target.value)}
            {...conError('direccion')}
          />
          {error('direccion')}
        </div>
        <div className="campo">
          <label htmlFor={`${id}-ciudad`}>Ciudad</label>
          <input
            id={`${id}-ciudad`}
            autoComplete="off"
            value={cliente.ciudad}
            onChange={(evento) => cambiar('ciudad')(evento.target.value)}
            {...conError('ciudad')}
          />
          {error('ciudad')}
        </div>
        <div className="campo">
          <label htmlFor={`${id}-email`}>Correo</label>
          <input
            id={`${id}-email`}
            type="email"
            autoComplete="off"
            value={cliente.email}
            onChange={(evento) => cambiar('email')(evento.target.value)}
            aria-describedby={`${id}-email-ayuda`}
            {...conError('email')}
          />
          <p className="campo__ayuda" id={`${id}-email-ayuda`}>
            Obligatorio para guardar la cotización: ahí se envía la orden de pedido.
          </p>
          {error('email')}
        </div>
        <div className="campo">
          <label htmlFor={`${id}-telefono`}>Teléfono</label>
          <input
            id={`${id}-telefono`}
            type="tel"
            autoComplete="off"
            value={cliente.telefono}
            onChange={(evento) => cambiar('telefono')(evento.target.value)}
            aria-describedby={`${id}-telefono-ayuda`}
            {...conError('telefono')}
          />
          <p className="campo__ayuda" id={`${id}-telefono-ayuda`}>
            Obligatorio para guardar la cotización.
          </p>
          {error('telefono')}
        </div>
      </div>
    </section>
  )
}

const avisoDelSri = (contribuyente: Contribuyente) =>
  contribuyente.email
    ? 'Datos del SRI cargados. Revísalos y corrige lo que haga falta.'
    : 'Datos del SRI cargados. El SRI no publica correo ni teléfono: escríbelos.'
