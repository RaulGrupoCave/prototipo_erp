import { aCentavos, aTexto, dineroLegible } from '../../comun/dinero.ts'
import type { CondicionPago } from '../contabilidad/partes-pago.ts'

/**
 * Pagos de una orden frente a su condición de pago (D15, D28, PLAN §1.9). Aquí solo se
 * hacen las cuentas —cuánto se ha pagado, cuánto falta, qué parte cubre cada pago—, en
 * centavos (enteros) y sin base de datos. El saldo es INFORMATIVO: nunca decide si
 * Finanzas puede aprobar el despacho (D34).
 */

/** Cómo va el pago de la orden completa. */
export type EstadoPago = 'SIN_PAGOS' | 'PARCIAL' | 'PAGADO'
/** Cómo va una parte de un pago POR_PARTES. */
export type EstadoParte = 'PENDIENTE' | 'PARCIAL' | 'PAGADA'

/** Una parte definida por Contabilidad. */
export interface ParteDefinida {
  id: number
  numero: number
  monto: string
}

/** Un pago ya registrado: a qué parte fue (si la orden es por partes) y cuánto. */
export interface PagoRecibido {
  parteId: number | null
  monto: string
}

export interface ParteConPagos extends ParteDefinida {
  pagado: string
  pendiente: string
  estado: EstadoParte
}

export interface ResumenPagos {
  total: string
  totalPagado: string
  saldoPendiente: string
  estado: EstadoPago
  /** Vacío en un pago COMPLETO. */
  partes: ParteConPagos[]
}

const resta = (a: bigint, b: bigint) => (a > b ? a - b : 0n)

/** Total pagado, saldo pendiente y el avance de cada parte. */
export function resumenDePagos(
  total: string,
  partes: readonly ParteDefinida[],
  pagos: readonly PagoRecibido[],
): ResumenPagos {
  const esperado = aCentavos(total)
  const pagado = pagos.reduce((suma, pago) => suma + aCentavos(pago.monto), 0n)

  return {
    total: aTexto(esperado),
    totalPagado: aTexto(pagado),
    saldoPendiente: aTexto(resta(esperado, pagado)),
    estado: pagado === 0n ? 'SIN_PAGOS' : pagado >= esperado ? 'PAGADO' : 'PARCIAL',
    partes: partes.map((parte) => {
      const monto = aCentavos(parte.monto)
      const abonado = pagos
        .filter((pago) => pago.parteId === parte.id)
        .reduce((suma, pago) => suma + aCentavos(pago.monto), 0n)
      return {
        ...parte,
        monto: aTexto(monto),
        pagado: aTexto(abonado),
        pendiente: aTexto(resta(monto, abonado)),
        estado: abonado === 0n ? 'PENDIENTE' : abonado >= monto ? 'PAGADA' : 'PARCIAL',
      }
    }),
  }
}

export type PagoValidado =
  | { valido: true }
  /** Mensajes por campo del formulario: `monto` o `partePagoId`. */
  | { valido: false; campos: Record<string, string> }

const invalido = (campo: 'monto' | 'partePagoId', mensaje: string): PagoValidado => ({
  valido: false,
  campos: { [campo]: mensaje },
})

/**
 * Revisa un pago nuevo contra la condición que definió Contabilidad:
 * - `COMPLETO`: no va a ninguna parte y no puede superar el saldo de la orden.
 * - `POR_PARTES`: va a UNA parte de la orden y no puede superar lo que le falta a esa parte.
 * Se admiten abonos (pagos menores que lo pendiente); lo que no se admite es registrar
 * más dinero del que la orden o la parte tienen por cobrar.
 */
export function validarPago(
  resumen: ResumenPagos,
  condicion: CondicionPago,
  pago: { parteId: number | null; monto: string },
): PagoValidado {
  const monto = aCentavos(pago.monto)
  if (monto === 0n) return invalido('monto', 'El monto debe ser mayor que cero')

  if (condicion === 'COMPLETO') {
    if (pago.parteId !== null) {
      return invalido('partePagoId', 'Esta orden es de pago completo: el pago no corresponde a una parte')
    }
    const saldo = aCentavos(resumen.saldoPendiente)
    if (saldo === 0n) return invalido('monto', 'La orden ya está pagada por completo')
    if (monto > saldo) {
      return invalido('monto', `El monto supera el saldo pendiente de la orden: ${dineroLegible(resumen.saldoPendiente)}`)
    }
    return { valido: true }
  }

  if (pago.parteId === null) return invalido('partePagoId', 'Elige la parte que cubre este pago')
  const parte = resumen.partes.find((candidata) => candidata.id === pago.parteId)
  if (!parte) return invalido('partePagoId', 'Elige una parte de esta orden')

  const pendiente = aCentavos(parte.pendiente)
  if (pendiente === 0n) return invalido('partePagoId', `La parte ${parte.numero} ya está pagada`)
  if (monto > pendiente) {
    return invalido('monto', `El monto supera lo pendiente de la parte ${parte.numero}: ${dineroLegible(parte.pendiente)}`)
  }
  return { valido: true }
}
