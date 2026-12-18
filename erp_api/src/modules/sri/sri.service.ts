import { datosInvalidos, ErrorApp } from '../../comun/errores.ts'
import { tipoDeIdentificacion } from '../../comun/identificacion.ts'
import { env } from '../../config/env.ts'
import { type AdaptadorSri, type DatosSri, SriNoDisponible } from './sri.adaptador.ts'
import { crearSriMock } from './sri.mock.ts'
import { crearSriReal } from './sri.real.ts'

/** Adaptador según `SRI_MODO` (`mock` por defecto). */
export function adaptadorSriDesdeEnv(): AdaptadorSri {
  return env.SRI_MODO === 'real'
    ? crearSriReal({ urlBase: env.SRI_URL_BASE, timeoutMs: env.SRI_TIMEOUT_SEGUNDOS * 1000 })
    : crearSriMock()
}

interface Opciones {
  adaptador: AdaptadorSri
  reloj?: () => Date
  /** Minutos que se recuerda cada respuesta; 0 = sin caché. */
  cacheMinutos?: number
}

/** Máximo de respuestas recordadas; al llenarse se descarta la más antigua. */
const MAXIMO_EN_CACHE = 2000

/**
 * Consulta de contribuyentes con caché en memoria (PLAN 4.4): la misma identificación
 * no vuelve a consultarse mientras la respuesta siga vigente. También se recuerda que
 * "no existe", para no insistir. Los fallos del SRI no se guardan.
 */
export function crearServicioSri({ adaptador, reloj = () => new Date(), cacheMinutos = env.SRI_CACHE_MINUTOS }: Opciones) {
  const cache = new Map<string, { datos: DatosSri | null; vence: number }>()

  function vigente(identificacion: string) {
    const entrada = cache.get(identificacion)
    if (!entrada) return undefined
    if (entrada.vence > reloj().getTime()) return entrada
    cache.delete(identificacion)
    return undefined
  }

  return {
    /** Datos del contribuyente. 400 si la identificación no es válida, 404 si el SRI no la conoce, 503 si no responde. */
    async consultar(identificacion: string): Promise<DatosSri> {
      const tipo = tipoDeIdentificacion(identificacion)
      if (!tipo) throw datosInvalidos({ identificacion: 'No es una cédula ni un RUC válido' })

      let entrada = vigente(identificacion)
      if (!entrada) {
        let datos: DatosSri | null
        try {
          datos = await adaptador.consultar(identificacion, tipo)
        } catch (error) {
          if (!(error instanceof SriNoDisponible)) throw error
          throw new ErrorApp(
            503,
            'SRI_NO_DISPONIBLE',
            'El SRI no está respondiendo. Ingresa los datos del cliente a mano o intenta más tarde.',
          )
        }
        entrada = { datos, vence: reloj().getTime() + cacheMinutos * 60_000 }
        if (cacheMinutos > 0) {
          if (cache.size >= MAXIMO_EN_CACHE) {
            const masAntigua = cache.keys().next().value
            if (masAntigua !== undefined) cache.delete(masAntigua)
          }
          cache.set(identificacion, entrada)
        }
      }

      if (!entrada.datos) {
        throw new ErrorApp(
          404,
          'SRI_SIN_DATOS',
          'El SRI no tiene datos de esa identificación. Ingresa los datos del cliente a mano.',
        )
      }
      return entrada.datos
    },

    /** Lo que el SRI respondió hace poco para esa identificación, SIN volver a consultarlo. */
    recordado(identificacion: string): DatosSri | null {
      return vigente(identificacion)?.datos ?? null
    },
  }
}

export type ServicioSri = ReturnType<typeof crearServicioSri>
