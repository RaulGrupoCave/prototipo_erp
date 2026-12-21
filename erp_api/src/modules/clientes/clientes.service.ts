import pg from 'pg'
import { conflicto, datosInvalidos, noEncontrado } from '../../comun/errores.ts'
import { tipoDeIdentificacion } from '../../comun/identificacion.ts'
import type { Db } from '../../db/conexion.ts'
import type { ValorJson } from '../../db/tipos.generado.ts'
import { registrarAuditoria } from '../auditoria/auditoria.repository.ts'
import type { UsuarioSesion } from '../auth/permisos.ts'
import type { DatosSri } from '../sri/sri.adaptador.ts'
import type { ServicioSri } from '../sri/sri.service.ts'
import type { DatosCliente, DatosRegistroCliente } from './clientes.esquemas.ts'
import * as repo from './clientes.repository.ts'

/** Lo que el SRI dijo del cliente: sus datos ya leídos + la respuesta original (`clientes.sri_raw`). */
interface SriGuardado {
  datos: {
    razonSocial: string
    direccion: string | null
    ciudad: string | null
    email: string | null
    representanteLegal: string | null
  }
  respuesta: ValorJson
}

const aSriGuardado = (sri: DatosSri): SriGuardado => ({
  datos: { razonSocial: sri.razonSocial, direccion: sri.direccion, ciudad: sri.ciudad, email: sri.email, representanteLegal: sri.representanteLegal },
  respuesta: sri.respuesta,
})

function leerSriGuardado(valor: ValorJson): SriGuardado | null {
  if (typeof valor !== 'object' || valor === null || Array.isArray(valor)) return null
  const datos = valor.datos
  if (typeof datos !== 'object' || datos === null || Array.isArray(datos)) return null
  if (typeof datos.razonSocial !== 'string') return null
  const texto = (campo: ValorJson | undefined) => (typeof campo === 'string' ? campo : null)
  return {
    datos: {
      razonSocial: datos.razonSocial,
      direccion: texto(datos.direccion),
      ciudad: texto(datos.ciudad),
      email: texto(datos.email),
      representanteLegal: texto(datos.representanteLegal),
    },
    respuesta: valor.respuesta ?? null,
  }
}

/** Compara sin fijarse en mayúsculas ni en espacios de más. */
const igual = (a: string | null, b: string | null) =>
  (a ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === (b ?? '').trim().replace(/\s+/g, ' ').toLowerCase()

/** ¿El vendedor cambió algo de lo que trajo el SRI? Lo que el SRI no trajo no cuenta (D8), ni el contacto: puede ser otra persona. */
function corrigioAlSri(
  sri: SriGuardado['datos'],
  datos: Pick<DatosCliente, 'razonSocial' | 'direccion' | 'ciudad' | 'email'>,
): boolean {
  return (
    !igual(sri.razonSocial, datos.razonSocial) ||
    (sri.direccion !== null && !igual(sri.direccion, datos.direccion)) ||
    (sri.ciudad !== null && !igual(sri.ciudad, datos.ciudad)) ||
    (sri.email !== null && !igual(sri.email, datos.email))
  )
}

function aCliente(fila: repo.FilaCliente) {
  return {
    id: fila.id,
    tipoIdentificacion: fila.tipo_identificacion,
    identificacion: fila.identificacion,
    razonSocial: fila.razon_social,
    contacto: fila.contacto,
    direccion: fila.direccion,
    ciudad: fila.ciudad,
    email: fila.email,
    telefono: fila.telefono,
    /** PRE_REGISTRO (aún no lo revisa Contabilidad) o REGISTRADO. */
    estado: fila.estado,
    /** % de su última cotización aprobada: se precarga en la siguiente (D23). */
    descuentoPorcentaje: fila.descuento_porcentaje,
  }
}

const paraAuditoria = (fila: {
  razon_social: string
  contacto: string | null
  direccion: string | null
  ciudad: string | null
  email: string
  telefono: string | null
  datos_corregidos: boolean
}) => ({
  razonSocial: fila.razon_social,
  contacto: fila.contacto,
  direccion: fila.direccion,
  ciudad: fila.ciudad,
  email: fila.email,
  telefono: fila.telefono,
  datosCorregidos: fila.datos_corregidos,
})

export function crearServicioClientes({ db, sri }: { db: Db; sri: ServicioSri }) {
  return {
    /** Cliente ya existente con esa identificación, o `null` (PLAN 4.3). */
    async buscar(identificacion: string) {
      const fila = await repo.buscarPorIdentificacion(db, identificacion)
      return fila ? aCliente(fila) : null
    },

    /**
     * Crea o actualiza el cliente con lo que el vendedor dejó en la cotización (D8), dentro
     * de la transacción que guarda la cotización. Marca `datos_corregidos` si lo guardado
     * difiere de lo que respondió el SRI. No toca tipo de cliente, vendedor, bodega ni
     * estado: eso es de Contabilidad (Fase 6).
     */
    async guardarDesdeCotizacion(trx: Db, datos: DatosCliente, actor: UsuarioSesion): Promise<{ id: number }> {
      const tipo = tipoDeIdentificacion(datos.identificacion)
      if (!tipo) throw datosInvalidos({ 'cliente.identificacion': 'No es una cédula ni un RUC válido' })

      const existente = await repo.bloquearPorIdentificacion(trx, datos.identificacion)
      // Lo más reciente que se sepa del SRI: la consulta de esta sesión o lo ya guardado.
      const recordado = sri.recordado(datos.identificacion)
      const delSri = recordado ? aSriGuardado(recordado) : existente ? leerSriGuardado(existente.sri_raw) : null

      const valores: repo.ValoresCliente = {
        razon_social: datos.razonSocial,
        contacto: datos.contacto,
        direccion: datos.direccion,
        ciudad: datos.ciudad,
        email: datos.email,
        telefono: datos.telefono,
        sri_raw: delSri ? { datos: delSri.datos, respuesta: delSri.respuesta } : null,
        datos_corregidos: delSri ? corrigioAlSri(delSri.datos, datos) : false,
      }

      if (!existente) {
        let id: number
        try {
          id = await repo.insertarCliente(trx, {
            ...valores,
            tipo_identificacion: tipo,
            identificacion: datos.identificacion,
            vendedor_id: actor.id,
          })
        } catch (error) {
          // Dos vendedores dieron de alta al mismo cliente a la vez: el segundo reintenta y lo encuentra.
          if (error instanceof pg.DatabaseError && error.code === '23505') {
            throw conflicto('Otro usuario acaba de registrar a este cliente. Vuelve a guardar la cotización.')
          }
          throw error
        }
        await registrarAuditoria(trx, {
          usuarioId: actor.id,
          entidad: 'clientes',
          entidadId: id,
          accion: 'CREAR',
          despues: { identificacion: datos.identificacion, ...paraAuditoria(valores) },
        })
        return { id }
      }

      const cambio =
        existente.razon_social !== valores.razon_social ||
        existente.contacto !== valores.contacto ||
        existente.direccion !== valores.direccion ||
        existente.ciudad !== valores.ciudad ||
        existente.email !== valores.email ||
        existente.telefono !== valores.telefono ||
        existente.datos_corregidos !== valores.datos_corregidos
      const sriNuevo = recordado !== null

      if (cambio || sriNuevo) await repo.actualizarCliente(trx, existente.id, valores)
      if (cambio) {
        await registrarAuditoria(trx, {
          usuarioId: actor.id,
          entidad: 'clientes',
          entidadId: existente.id,
          accion: 'EDITAR',
          antes: paraAuditoria(existente),
          despues: paraAuditoria(valores),
        })
      }
      return { id: existente.id }
    },

    /**
     * Guarda en el cliente el % de la cotización que se está aprobando, para precargarlo en
     * la siguiente (D23). Solo deja auditoría si el % cambió.
     */
    async recordarDescuento(trx: Db, clienteId: number, descuentoPorcentaje: string, actor: UsuarioSesion): Promise<void> {
      const existente = await repo.bloquearPorId(trx, clienteId)
      if (!existente) throw noEncontrado('el cliente')
      if (existente.descuento_porcentaje === descuentoPorcentaje) return

      await repo.guardarDescuento(trx, clienteId, descuentoPorcentaje)
      await registrarAuditoria(trx, {
        usuarioId: actor.id,
        entidad: 'clientes',
        entidadId: clienteId,
        accion: 'ACTUALIZAR_DESCUENTO',
        antes: { descuentoPorcentaje: existente.descuento_porcentaje },
        despues: { descuentoPorcentaje },
      })
    },

    /**
     * Lo que el SRI dijo de un cliente (lo guardado al cotizar), para que Contabilidad lo
     * compare con lo que escribió el vendedor. `null` si nunca se consultó.
     */
    datosDelSri(sriRaw: ValorJson): SriGuardado['datos'] | null {
      return leerSriGuardado(sriRaw)?.datos ?? null
    },

    /**
     * Contabilidad registra al cliente (PLAN 6.2, 6.4), dentro de la transacción que
     * registra la orden: guarda los datos revisados, el tipo de cliente, el vendedor
     * asignado y la bodega, y lo deja REGISTRADO.
     */
    async registrar(
      trx: Db,
      clienteId: number,
      datos: DatosRegistroCliente,
      asignacion: repo.AsignacionCliente,
      actor: UsuarioSesion,
    ): Promise<void> {
      const existente = await repo.bloquearPorId(trx, clienteId)
      if (!existente) throw noEncontrado('el cliente')

      const recordado = sri.recordado(existente.identificacion)
      const delSri = recordado ? aSriGuardado(recordado) : leerSriGuardado(existente.sri_raw)

      const valores: repo.ValoresCliente = {
        razon_social: datos.razonSocial,
        contacto: datos.contacto,
        direccion: datos.direccion,
        ciudad: datos.ciudad,
        email: datos.email,
        telefono: datos.telefono,
        sri_raw: delSri ? { datos: delSri.datos, respuesta: delSri.respuesta } : null,
        datos_corregidos: delSri ? corrigioAlSri(delSri.datos, datos) : false,
      }
      await repo.marcarRegistrado(trx, clienteId, { ...valores, ...asignacion }, actor.id)

      await registrarAuditoria(trx, {
        usuarioId: actor.id,
        entidad: 'clientes',
        entidadId: clienteId,
        // La primera vez es el registro; en las órdenes siguientes, una revisión de sus datos.
        accion: existente.estado === 'REGISTRADO' ? 'EDITAR' : 'REGISTRAR',
        antes: {
          ...paraAuditoria(existente),
          estado: existente.estado,
          tipoClienteId: existente.tipo_cliente_id,
          vendedorId: existente.vendedor_id,
          bodegaId: existente.bodega_id,
        },
        despues: {
          ...paraAuditoria(valores),
          estado: 'REGISTRADO',
          tipoClienteId: asignacion.tipo_cliente_id,
          vendedorId: asignacion.vendedor_id,
          bodegaId: asignacion.bodega_id,
        },
      })
    },
  }
}

export type ServicioClientes = ReturnType<typeof crearServicioClientes>
