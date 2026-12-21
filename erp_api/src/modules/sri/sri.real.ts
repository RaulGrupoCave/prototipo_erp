import type { ValorJson } from '../../db/tipos.generado.ts'
import { type AdaptadorSri, SriNoDisponible } from './sri.adaptador.ts'

/**
 * Servicio público de consulta de RUC del SRI ("SRI en línea").
 *
 * Validado contra el servicio el 2026-12-21 (PLAN 0.3) con RUC de sociedades y de una
 * entidad pública. Es el servicio interno de la web del SRI, sin documentación ni garantía
 * de estabilidad: por eso la lectura es defensiva y el modo por defecto es `mock`.
 * Ojo al diagnosticar: a `curl` no le contesta (queda en espera); a Node y al navegador, sí.
 *
 * - Solo se consulta por RUC. Para una cédula se prueba el RUC de persona natural
 *   (cédula + `001`); si no tiene RUC, el vendedor escribe los datos a mano.
 * - En una sociedad trae al representante legal; en una persona natural, no.
 * - No devuelve teléfono ni correo: el vendedor siempre lo ingresa (D8).
 */
export function crearSriReal({ urlBase, timeoutMs }: { urlBase: string; timeoutMs: number }): AdaptadorSri {
  async function pedir(ruta: string, parametros: Record<string, string>): Promise<ValorJson | undefined> {
    const url = new URL(`${urlBase.replace(/\/+$/, '')}/${ruta}`)
    for (const [clave, valor] of Object.entries(parametros)) url.searchParams.set(clave, valor)

    let respuesta: Response
    try {
      respuesta = await fetch(url, { headers: { Accept: 'application/json' }, signal: AbortSignal.timeout(timeoutMs) })
    } catch {
      throw new SriNoDisponible('El SRI no respondió a tiempo')
    }
    // El servicio contesta 204 (se acepta también 404 o un cuerpo vacío) cuando el RUC no existe.
    if (respuesta.status === 404 || respuesta.status === 204) return undefined
    if (!respuesta.ok) throw new SriNoDisponible(`El SRI respondió ${respuesta.status}`)

    const texto = await respuesta.text()
    if (texto.trim() === '') return undefined
    try {
      return JSON.parse(texto) as ValorJson
    } catch {
      throw new SriNoDisponible('El SRI respondió algo que no es JSON')
    }
  }

  return {
    async consultar(identificacion, tipo) {
      const ruc = tipo === 'CEDULA' ? `${identificacion}001` : identificacion

      const contribuyentes = await pedir('ConsolidadoContribuyente/obtenerPorNumerosRuc', { ruc })
      const contribuyente = primerObjeto(contribuyentes)
      const razonSocial = texto(contribuyente?.razonSocial)
      if (!contribuyente || !razonSocial) return null

      // La dirección viene en otro servicio; si falla, se devuelve lo que ya se tiene.
      let establecimientos: ValorJson | undefined
      try {
        establecimientos = await pedir('Establecimiento/consultarPorNumeroRuc', { numeroRuc: ruc })
      } catch {
        establecimientos = undefined
      }
      const matriz = establecimientoMatriz(establecimientos)
      const { direccion, ciudad } = separarDireccion(texto(matriz?.direccionCompleta))

      return {
        tipoIdentificacion: tipo,
        identificacion,
        razonSocial,
        direccion,
        ciudad,
        email: null,
        representanteLegal: texto(primerObjeto(contribuyente.representantesLegales)?.nombre),
        respuesta: { origen: 'sri', contribuyente, establecimientos: establecimientos ?? null },
      }
    },
  }
}

type Objeto = { [clave: string]: ValorJson }

const esObjeto = (valor: ValorJson | undefined): valor is Objeto =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor)

const texto = (valor: ValorJson | undefined): string | null =>
  typeof valor === 'string' && valor.trim() !== '' ? valor.trim() : null

function primerObjeto(valor: ValorJson | undefined): Objeto | null {
  const primero = Array.isArray(valor) ? valor[0] : valor
  return esObjeto(primero) ? primero : null
}

function establecimientoMatriz(valor: ValorJson | undefined): Objeto | null {
  if (!Array.isArray(valor)) return null
  const lista = valor.filter(esObjeto)
  return lista.find((e) => texto(e.matriz)?.toUpperCase() === 'SI') ?? lista[0] ?? null
}

/**
 * `"PICHINCHA / QUITO / IÑAQUITO / AV. EJEMPLO S/N"` → ciudad `QUITO`, dirección `AV. EJEMPLO S/N`.
 * Solo separa la barra rodeada de espacios; la de "S/N" es parte de la dirección.
 */
export function separarDireccion(completa: string | null): { direccion: string | null; ciudad: string | null } {
  if (!completa) return { direccion: null, ciudad: null }
  const partes = completa.split(/\s+\/\s+/).map((parte) => parte.trim()).filter(Boolean)
  if (partes.length < 4) return { direccion: completa, ciudad: null }
  return { ciudad: partes[1] ?? null, direccion: partes.slice(3).join(' / ') }
}
