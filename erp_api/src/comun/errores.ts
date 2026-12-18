/**
 * Errores que la API devuelve al cliente con un formato único:
 * `{ error: { codigo, mensaje, campos? } }`.
 */
export class ErrorApp extends Error {
  readonly estado: number
  readonly codigo: string
  /** Errores por campo (validación): `{ email: 'Correo no válido' }`. */
  readonly campos: Record<string, string> | undefined

  constructor(estado: number, codigo: string, mensaje: string, campos?: Record<string, string>) {
    super(mensaje)
    this.name = 'ErrorApp'
    this.estado = estado
    this.codigo = codigo
    this.campos = campos
  }
}

export const datosInvalidos = (campos: Record<string, string>, mensaje = 'Revisa los datos ingresados') =>
  new ErrorApp(400, 'DATOS_INVALIDOS', mensaje, campos)

export const noAutenticado = (mensaje = 'Debes iniciar sesión') => new ErrorApp(401, 'NO_AUTENTICADO', mensaje)

export const sinPermiso = (mensaje = 'No tienes permiso para realizar esta acción') =>
  new ErrorApp(403, 'SIN_PERMISO', mensaje)

export const noEncontrado = (que: string) => new ErrorApp(404, 'NO_ENCONTRADO', `No existe ${que}`)

export const conflicto = (mensaje: string, campos?: Record<string, string>) =>
  new ErrorApp(409, 'CONFLICTO', mensaje, campos)

export interface CuerpoError {
  error: { codigo: string; mensaje: string; campos?: Record<string, string> }
}

export function cuerpoDeError(error: ErrorApp): CuerpoError {
  return {
    error: {
      codigo: error.codigo,
      mensaje: error.message,
      ...(error.campos ? { campos: error.campos } : {}),
    },
  }
}
