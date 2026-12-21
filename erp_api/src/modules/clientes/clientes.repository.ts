import { sql } from 'kysely'
import type { Db } from '../../db/conexion.ts'
import type { TipoIdentificacion } from '../../comun/identificacion.ts'
import type { ValorJson } from '../../db/tipos.generado.ts'

const COLUMNAS = [
  'id',
  'tipo_identificacion',
  'identificacion',
  'razon_social',
  'contacto',
  'direccion',
  'ciudad',
  'email',
  'telefono',
  'descuento_porcentaje',
  'estado',
  'sri_raw',
  'datos_corregidos',
] as const

export function buscarPorIdentificacion(db: Db, identificacion: string) {
  return db.selectFrom('erp.clientes').select(COLUMNAS).where('identificacion', '=', identificacion).executeTakeFirst()
}

/** Igual que `buscarPorIdentificacion`, pero bloquea la fila hasta el final de la transacción. */
export function bloquearPorIdentificacion(trx: Db, identificacion: string) {
  return trx
    .selectFrom('erp.clientes')
    .select(COLUMNAS)
    .where('identificacion', '=', identificacion)
    .forUpdate()
    .executeTakeFirst()
}

export type FilaCliente = NonNullable<Awaited<ReturnType<typeof buscarPorIdentificacion>>>

export interface ValoresCliente {
  razon_social: string
  contacto: string | null
  direccion: string | null
  ciudad: string | null
  email: string
  telefono: string | null
  sri_raw: ValorJson
  datos_corregidos: boolean
}

const paraGuardar = ({ sri_raw, ...resto }: ValoresCliente) => ({
  ...resto,
  sri_raw: sri_raw === null ? null : JSON.stringify(sri_raw),
})

/** Cliente nuevo: nace en PRE_REGISTRO con el vendedor que lo cotiza (Contabilidad lo registra después). */
export async function insertarCliente(
  trx: Db,
  datos: ValoresCliente & { tipo_identificacion: TipoIdentificacion; identificacion: string; vendedor_id: number },
): Promise<number> {
  const { tipo_identificacion, identificacion, vendedor_id, ...valores } = datos
  const fila = await trx
    .insertInto('erp.clientes')
    .values({ tipo_identificacion, identificacion, vendedor_id, ...paraGuardar(valores) })
    .returning('id')
    .executeTakeFirstOrThrow()
  return fila.id
}

export async function actualizarCliente(trx: Db, id: number, valores: ValoresCliente): Promise<void> {
  await trx.updateTable('erp.clientes').set(paraGuardar(valores)).where('id', '=', id).execute()
}

/** Guarda en el cliente el % de su última cotización aprobada (D23). */
export async function guardarDescuento(trx: Db, id: number, descuentoPorcentaje: string): Promise<void> {
  await trx.updateTable('erp.clientes').set({ descuento_porcentaje: descuentoPorcentaje }).where('id', '=', id).execute()
}

/** El cliente con lo que asigna Contabilidad, bloqueado hasta el final de la transacción. */
export function bloquearPorId(trx: Db, id: number) {
  return trx
    .selectFrom('erp.clientes')
    .select([...COLUMNAS, 'tipo_cliente_id', 'vendedor_id', 'bodega_id', 'registrado_por', 'registrado_en'])
    .where('id', '=', id)
    .forUpdate()
    .executeTakeFirst()
}

export interface AsignacionCliente {
  tipo_cliente_id: number
  vendedor_id: number
  bodega_id: number
}

/**
 * Deja al cliente REGISTRADO con sus datos revisados y lo que asignó Contabilidad. Quién y
 * cuándo lo registró se guarda solo la primera vez; cada revisión posterior queda en
 * `revisiones_contables` y en la auditoría.
 */
export async function marcarRegistrado(
  trx: Db,
  id: number,
  valores: ValoresCliente & AsignacionCliente,
  registradoPor: number,
): Promise<void> {
  const { tipo_cliente_id, vendedor_id, bodega_id, ...datos } = valores
  await trx
    .updateTable('erp.clientes')
    .set({
      ...paraGuardar(datos),
      tipo_cliente_id,
      vendedor_id,
      bodega_id,
      estado: 'REGISTRADO',
      registrado_por: sql<number>`COALESCE(registrado_por, ${registradoPor})`,
      registrado_en: sql<Date>`COALESCE(registrado_en, now())`,
    })
    .where('id', '=', id)
    .execute()
}
