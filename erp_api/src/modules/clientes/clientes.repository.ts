import type { Db } from '../../db/conexion.ts'
import type { TipoIdentificacion } from '../../comun/identificacion.ts'
import type { ValorJson } from '../../db/tipos.generado.ts'

const COLUMNAS = [
  'id',
  'tipo_identificacion',
  'identificacion',
  'razon_social',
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
