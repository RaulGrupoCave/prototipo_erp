import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { api, mensajeDe } from '../../shared/api.ts'
import { formatoPorcentaje } from '../../shared/formato.ts'
import type { ClienteEncontrado, Contribuyente } from '../../shared/tipos.ts'
import { puede, useUsuario } from '../auth/sesion.ts'
import type { ClienteBorrador } from './borrador.ts'

interface Props {
  cliente: ClienteBorrador
  alCambiar: (cliente: ClienteBorrador) => void
  /** Se encontró un cliente que ya existe: trae el % de su última cotización aprobada (D23). */
  alEncontrar: (cliente: ClienteEncontrado) => void
  /** Errores de la API por campo: `cliente.email`, `cliente.identificacion`… */
  errores: Record<string, string>
}

type Aviso = { tono: 'ok' | 'error' | 'neutro'; texto: string } | null

/**
 * Datos del cliente (PLAN 4.1–4.3). "Buscar" trae al cliente si ya existe; "Consultar SRI"
 * autocompleta nombre, dirección y ciudad. Todo se puede corregir, y el correo es
 * obligatorio porque el SRI casi nunca lo devuelve (D8).
 */
export function SeccionCliente({ cliente, alCambiar, alEncontrar, errores }: Props) {
  const id = useId()
  const usuario = useUsuario()
  const [aviso, setAviso] = useState<Aviso>(null)

  const cambiar = (campo: keyof ClienteBorrador) => (valor: string) => alCambiar({ ...cliente, [campo]: valor })
  const identificacion = cliente.identificacion.trim()

  const buscar = useMutation({
    mutationFn: () =>
      api<{ cliente: ClienteEncontrado | null }>('/clientes/buscar', { metodo: 'POST', cuerpo: { identificacion } }),
    onSuccess: ({ cliente: encontrado }) => {
      if (!encontrado) {
        setAviso({ tono: 'neutro', texto: 'Todavía no es cliente. Consulta el SRI o escribe sus datos.' })
        return
      }
      alCambiar({
        identificacion: encontrado.identificacion,
        razonSocial: encontrado.razonSocial,
        direccion: encontrado.direccion ?? '',
        ciudad: encontrado.ciudad ?? '',
        email: encontrado.email,
        telefono: encontrado.telefono ?? '',
      })
      alEncontrar(encontrado)
      setAviso({
        tono: 'ok',
        texto:
          Number(encontrado.descuentoPorcentaje) > 0
            ? `Cliente existente: se cargaron sus datos. Su última cotización aprobada tuvo ${formatoPorcentaje(encontrado.descuentoPorcentaje)} de descuento.`
            : 'Cliente existente: se cargaron sus datos.',
      })
    },
    onError: (error) => setAviso({ tono: 'error', texto: mensajeDe(error) }),
  })

  const consultarSri = useMutation({
    mutationFn: () =>
      api<{ contribuyente: Contribuyente }>('/sri/consultar', { metodo: 'POST', cuerpo: { identificacion } }),
    onSuccess: ({ contribuyente }) => {
      alCambiar({
        ...cliente,
        identificacion: contribuyente.identificacion,
        razonSocial: contribuyente.razonSocial,
        direccion: contribuyente.direccion ?? cliente.direccion,
        ciudad: contribuyente.ciudad ?? cliente.ciudad,
        // El SRI casi nunca trae correo: no se pisa el que ya esté escrito.
        email: cliente.email.trim() === '' ? (contribuyente.email ?? '') : cliente.email,
      })
      setAviso({
        tono: 'ok',
        texto: contribuyente.email
          ? 'Datos del SRI cargados. Revísalos y corrige lo que haga falta.'
          : 'Datos del SRI cargados. El SRI no tiene su correo: escríbelo.',
      })
    },
    onError: (error) => setAviso({ tono: 'error', texto: mensajeDe(error) }),
  })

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
                if (identificacion !== '' && !ocupado) buscar.mutate()
              }
            }}
            {...conError('identificacion')}
          />
          <button type="button" className="boton" disabled={identificacion === '' || ocupado} onClick={() => buscar.mutate()}>
            {buscar.isPending ? 'Buscando…' : 'Buscar'}
          </button>
          {puede(usuario, 'sri.consultar') && (
            <button
              type="button"
              className="boton"
              disabled={identificacion === '' || ocupado}
              onClick={() => consultarSri.mutate()}
            >
              {consultarSri.isPending ? 'Consultando…' : 'Consultar SRI'}
            </button>
          )}
        </div>
        <p className="campo__ayuda">10 dígitos si es cédula, 13 si es RUC.</p>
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
            Obligatorio: ahí se envía la orden de pedido.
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
            {...conError('telefono')}
          />
          {error('telefono')}
        </div>
      </div>
    </section>
  )
}
