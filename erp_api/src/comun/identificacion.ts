/**
 * Validación de cédula y RUC del Ecuador por dígito verificador (PLAN 4.1).
 *
 * - Cédula (10 dígitos) y RUC de persona natural (cédula + establecimiento): módulo 10.
 * - RUC de sociedad privada (tercer dígito 9): módulo 11 sobre los 9 primeros dígitos.
 * - RUC de entidad pública (tercer dígito 6): módulo 11 sobre los 8 primeros dígitos.
 */

export type TipoIdentificacion = 'RUC' | 'CEDULA'

const digitos = (texto: string) => [...texto].map(Number)

function provinciaValida(identificacion: string): boolean {
  const provincia = Number(identificacion.slice(0, 2))
  // 01–24: provincias; 30: ecuatorianos registrados en el exterior.
  return (provincia >= 1 && provincia <= 24) || provincia === 30
}

function cedulaValida(cedula: string): boolean {
  if (!/^\d{10}$/.test(cedula) || !provinciaValida(cedula)) return false
  const d = digitos(cedula)
  if ((d[2] ?? 9) > 5) return false

  const suma = d.slice(0, 9).reduce((total, digito, indice) => {
    const producto = digito * (indice % 2 === 0 ? 2 : 1)
    return total + (producto > 9 ? producto - 9 : producto)
  }, 0)
  return (10 - (suma % 10)) % 10 === d[9]
}

function modulo11(base: number[], coeficientes: number[], verificador: number | undefined): boolean {
  const suma = base.reduce((total, digito, indice) => total + digito * (coeficientes[indice] ?? 0), 0)
  const residuo = suma % 11
  // Residuo 1 daría un verificador de dos cifras: no existe.
  if (residuo === 1) return false
  return (residuo === 0 ? 0 : 11 - residuo) === verificador
}

function rucValido(ruc: string): boolean {
  if (!/^\d{13}$/.test(ruc) || !provinciaValida(ruc)) return false
  const d = digitos(ruc)
  const tercero = d[2] ?? -1

  if (tercero <= 5) return cedulaValida(ruc.slice(0, 10)) && ruc.slice(10) !== '000'
  if (tercero === 9) {
    return modulo11(d.slice(0, 9), [4, 3, 2, 7, 6, 5, 4, 3, 2], d[9]) && ruc.slice(10) !== '000'
  }
  if (tercero === 6) {
    return modulo11(d.slice(0, 8), [3, 2, 7, 6, 5, 4, 3, 2], d[8]) && ruc.slice(9) !== '0000'
  }
  return false
}

/** Tipo de la identificación si es válida (10 dígitos = cédula, 13 = RUC); `null` si no lo es. */
export function tipoDeIdentificacion(identificacion: string): TipoIdentificacion | null {
  if (cedulaValida(identificacion)) return 'CEDULA'
  if (rucValido(identificacion)) return 'RUC'
  return null
}
