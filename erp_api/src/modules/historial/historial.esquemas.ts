import { z } from 'zod'
import { ESTADOS_ORDEN } from '../ordenes/ordenes.repository.ts'

/** Un filtro vacío (`?cliente=`) es lo mismo que no filtrar. */
const vacioComoAusente = (valor: unknown) => (typeof valor === 'string' && valor.trim() === '' ? undefined : valor)

const texto = z.preprocess(vacioComoAusente, z.string('Texto no válido').trim().max(100, 'Máximo 100 caracteres').optional())
const dia = z.preprocess(vacioComoAusente, z.iso.date('Fecha no válida').optional())
const entero = (mensaje: string) => z.coerce.number(mensaje).int(mensaje).min(1, mensaje).max(1_000_000_000, mensaje)

/** Filtros del historial (PLAN 10.2). Todos son opcionales y se combinan entre sí. */
export const esquemaFiltrosHistorial = z
  .object({
    /** N.º de orden, completo o una parte (`OP-2026-000012`, `12`). */
    numero: texto,
    /** Nombre o cédula / RUC del cliente, completo o una parte. */
    cliente: texto,
    vendedorId: z.preprocess(vacioComoAusente, entero('Vendedor no válido').optional()),
    estado: z.preprocess(vacioComoAusente, z.enum(ESTADOS_ORDEN, 'Estado de orden no válido').optional()),
    /** Días de creación de la orden, ambos incluidos (`AAAA-MM-DD`, hora de Ecuador). */
    desde: dia,
    hasta: dia,
    pagina: z.preprocess(vacioComoAusente, entero('Página no válida').default(1)),
  })
  .refine(({ desde, hasta }) => desde === undefined || hasta === undefined || desde <= hasta, {
    path: ['hasta'],
    message: 'La fecha final no puede ser anterior a la inicial',
  })

export type FiltrosHistorial = z.infer<typeof esquemaFiltrosHistorial>
