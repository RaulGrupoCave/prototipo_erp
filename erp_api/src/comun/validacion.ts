import { z } from 'zod'
import { datosInvalidos, noEncontrado } from './errores.ts'

/**
 * Valida datos de entrada con un esquema. Si fallan, lanza un 400 con el primer
 * mensaje de cada campo (`campos.email`, `campos.roles`…).
 *
 * Con `rutaCompleta`, la clave es la ruta entera del dato (`cliente.email`,
 * `boxes.1.precioUnitario`): la usan los formularios con listas, como la cotización.
 */
export function validar<T>(esquema: z.ZodType<T>, datos: unknown, { rutaCompleta = false } = {}): T {
  const resultado = esquema.safeParse(datos ?? {})
  if (resultado.success) return resultado.data

  const campos: Record<string, string> = {}
  for (const problema of resultado.error.issues) {
    const campo =
      problema.path.length === 0 ? '_' : rutaCompleta ? problema.path.join('.') : String(problema.path[0])
    campos[campo] ??= problema.message
  }
  throw datosInvalidos(campos)
}

/**
 * Identificador numérico de la ruta (`/usuarios/:id`). Si no es válido, el recurso no existe.
 * `nombre` es el del parámetro cuando la ruta lleva más de uno (`/ordenes/:id/correos/:correoId`).
 */
export function idDeRuta(parametros: unknown, que: string, nombre = 'id'): number {
  const valor = (parametros as Record<string, unknown> | null)?.[nombre]
  const id = typeof valor === 'string' && /^[1-9]\d{0,14}$/.test(valor) ? Number(valor) : Number.NaN
  if (!Number.isSafeInteger(id)) throw noEncontrado(que)
  return id
}
