import type { CondicionPago, RegistroCliente } from '../../shared/tipos.ts'

/** Pantalla donde Contabilidad registra al cliente de una orden. */
export const rutaDeRegistro = (ordenId: number) => `/contabilidad/ordenes/${ordenId}`

export const claveDeRegistro = (ordenId: number) => ['orden', ordenId, 'registro-cliente'] as const

export const NOMBRE_CONDICION: Record<CondicionPago, string> = {
  COMPLETO: 'Pago completo',
  POR_PARTES: 'Por partes',
}

/**
 * Lo que Contabilidad tiene escrito en la pantalla. Aquí NO hay sumas ni repartos: cuánto
 * suman las partes y si cuadran con el total lo dice siempre la API.
 */
export interface FormularioDeRegistro {
  razonSocial: string
  direccion: string
  ciudad: string
  email: string
  telefono: string
  /** Valor del `<select>`: el id como texto, o vacío si no se ha elegido. */
  tipoClienteId: string
  vendedorId: string
  bodegaId: string
  condicionPago: CondicionPago | ''
  /** Monto de cada parte, tal como está escrito. */
  partes: string[]
  observacion: string
}

export function formularioDesde(registro: RegistroCliente): FormularioDeRegistro {
  const { cliente } = registro
  return {
    razonSocial: cliente.razonSocial,
    direccion: cliente.direccion ?? '',
    ciudad: cliente.ciudad ?? '',
    email: cliente.email,
    telefono: cliente.telefono ?? '',
    tipoClienteId: registro.tipoClienteId === null ? '' : String(registro.tipoClienteId),
    vendedorId: String(registro.vendedor.id),
    bodegaId: registro.bodegaId === null ? '' : String(registro.bodegaId),
    condicionPago: '',
    partes: [],
    observacion: '',
  }
}

/** Valor de un `<select>` → id; `null` si no se eligió nada (la API responde con el mensaje del campo). */
const idDe = (valor: string): number | null => (/^\d+$/.test(valor) ? Number(valor) : null)

/** Montos como los espera la API: acepta coma decimal (`"12,5"` → `"12.5"`). */
export const montosDe = (partes: readonly string[]): string[] => partes.map((parte) => parte.trim().replace(',', '.'))

export function cuerpoDe(formulario: FormularioDeRegistro) {
  return {
    cliente: {
      razonSocial: formulario.razonSocial,
      direccion: formulario.direccion,
      ciudad: formulario.ciudad,
      email: formulario.email,
      telefono: formulario.telefono,
    },
    tipoClienteId: idDe(formulario.tipoClienteId),
    vendedorId: idDe(formulario.vendedorId),
    bodegaId: idDe(formulario.bodegaId),
    condicionPago: formulario.condicionPago === '' ? null : formulario.condicionPago,
    partes: formulario.condicionPago === 'POR_PARTES' ? montosDe(formulario.partes) : [],
    observacion: formulario.observacion,
  }
}
