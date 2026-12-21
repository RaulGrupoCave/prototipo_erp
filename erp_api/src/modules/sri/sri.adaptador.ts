import type { TipoIdentificacion } from '../../comun/identificacion.ts'
import type { ValorJson } from '../../db/tipos.generado.ts'

/** Datos de un contribuyente, ya en el formato del ERP. */
export interface DatosSri {
  tipoIdentificacion: TipoIdentificacion
  identificacion: string
  razonSocial: string
  direccion: string | null
  ciudad: string | null
  /** El servicio público del SRI normalmente NO devuelve correo: el vendedor lo ingresa (D8). */
  email: string | null
  /** Representante legal (solo sociedades): se propone como persona de contacto. */
  representanteLegal: string | null
  /** Respuesta original, tal como llegó; se guarda en `clientes.sri_raw`. */
  respuesta: ValorJson
}

/** El SRI no respondió o respondió algo que no se pudo leer. */
export class SriNoDisponible extends Error {
  constructor(motivo: string) {
    super(motivo)
    this.name = 'SriNoDisponible'
  }
}

/**
 * Única puerta de acceso al SRI (AGENTS §6). Hay dos implementaciones, elegidas con la
 * variable `SRI_MODO`: `mock` (datos de ejemplo) y `real` (servicio público del SRI).
 */
export interface AdaptadorSri {
  /**
   * Datos del contribuyente, o `null` si el SRI no lo conoce.
   * Lanza `SriNoDisponible` si el servicio no responde.
   */
  consultar(identificacion: string, tipo: TipoIdentificacion): Promise<DatosSri | null>
}
