import { sql } from 'kysely'
import type { Db } from '../../db/conexion.ts'
import type { FiltrosHistorial } from './historial.esquemas.ts'

/** Los días del filtro son días de Ecuador, sin importar la zona horaria del servidor. */
const ZONA = 'America/Guayaquil'

/** Patrón de LIKE que busca el texto tal cual se escribió (con sus comodines escapados). */
const contiene = (texto: string) => `%${texto.replace(/[\\%_]/g, '\\$&')}%`

/** Órdenes que cumplen los filtros (sin paginar ni ordenar). */
function consultaFiltrada(db: Db, { numero, cliente, vendedorId, estado, desde, hasta }: Omit<FiltrosHistorial, 'pagina'>) {
  let consulta = db
    .selectFrom('erp.ordenes_pedido as o')
    .innerJoin('erp.clientes as cl', 'cl.id', 'o.cliente_id')
    .innerJoin('erp.usuarios as v', 'v.id', 'o.vendedor_id')

  if (numero !== undefined) consulta = consulta.where('o.numero', 'ilike', contiene(numero))
  if (cliente !== undefined) {
    const patron = contiene(cliente)
    consulta = consulta.where((eb) => eb.or([eb('cl.razon_social', 'ilike', patron), eb('cl.identificacion', 'ilike', patron)]))
  }
  if (vendedorId !== undefined) consulta = consulta.where('o.vendedor_id', '=', vendedorId)
  if (estado !== undefined) consulta = consulta.where('o.estado', '=', estado)
  if (desde !== undefined) {
    consulta = consulta.where(sql<boolean>`o.created_at >= (${desde}::date)::timestamp AT TIME ZONE ${ZONA}`)
  }
  if (hasta !== undefined) {
    consulta = consulta.where(sql<boolean>`o.created_at < (${hasta}::date + 1)::timestamp AT TIME ZONE ${ZONA}`)
  }
  return consulta
}

/** Una página de órdenes, de la más nueva a la más antigua, y cuántas hay en total. */
export async function buscarOrdenes(db: Db, { pagina, ...filtros }: FiltrosHistorial, porPagina: number) {
  const [filas, cuenta] = await Promise.all([
    consultaFiltrada(db, filtros)
      .select([
        'o.id',
        'o.numero',
        'o.estado',
        'o.total_pagar',
        'o.created_at',
        'o.cliente_id',
        'cl.identificacion as cliente_identificacion',
        'cl.razon_social as cliente_nombre',
        'o.vendedor_id',
        'v.nombre as vendedor_nombre',
      ])
      .orderBy('o.id', 'desc')
      .limit(porPagina)
      .offset((pagina - 1) * porPagina)
      .execute(),
    consultaFiltrada(db, filtros)
      .select((eb) => eb.fn.countAll<number>().as('total'))
      .executeTakeFirstOrThrow(),
  ])
  return { filas, total: cuenta.total }
}

/** Vendedores que tienen alguna orden (aunque ya no estén activos): las opciones del filtro. */
export function vendedoresConOrdenes(db: Db) {
  return db
    .selectFrom('erp.usuarios as u')
    .select(['u.id', 'u.nombre'])
    .where((eb) => eb.exists(eb.selectFrom('erp.ordenes_pedido as o').select('o.id').whereRef('o.vendedor_id', '=', 'u.id')))
    .orderBy('u.nombre')
    .orderBy('u.id')
    .execute()
}

/**
 * Todo lo que la auditoría sabe de una orden, en el orden en que ocurrió: la cotización de la
 * que salió, la orden, sus pagos, sus facturas de proveedor y sus correos. También los cambios
 * en los datos del cliente hechos EN LA MISMA transacción que un paso de esta orden (`now()`
 * es el inicio de la transacción, así que comparten `created_at`): los que se hicieron desde
 * otra orden del mismo cliente no son de este historial.
 */
export function leerEventos(db: Db, orden: { id: number; cotizacion_id: number }) {
  return db
    .selectFrom('erp.auditoria as a')
    .leftJoin('erp.usuarios as u', 'u.id', 'a.usuario_id')
    .select(['a.id', 'a.entidad', 'a.entidad_id', 'a.accion', 'a.datos_antes', 'a.datos_despues', 'a.created_at', 'u.nombre as usuario_nombre'])
    .where((eb) =>
      eb.or([
        eb.and([eb('a.entidad', '=', 'ordenes_pedido'), eb('a.entidad_id', '=', orden.id)]),
        eb.and([eb('a.entidad', '=', 'cotizaciones'), eb('a.entidad_id', '=', orden.cotizacion_id)]),
        eb.and([
          eb('a.entidad', '=', 'pagos'),
          eb('a.entidad_id', 'in', eb.selectFrom('erp.pagos as pa').select('pa.id').where('pa.orden_id', '=', orden.id)),
        ]),
        eb.and([
          eb('a.entidad', '=', 'facturas_proveedor'),
          eb('a.entidad_id', 'in', eb.selectFrom('erp.facturas_proveedor as f').select('f.id').where('f.orden_id', '=', orden.id)),
        ]),
        eb.and([
          eb('a.entidad', '=', 'correos_salientes'),
          eb('a.entidad_id', 'in', eb.selectFrom('erp.correos_salientes as c').select('c.id').where('c.orden_id', '=', orden.id)),
        ]),
        eb.and([
          eb('a.entidad', '=', 'clientes'),
          eb.exists(
            eb
              .selectFrom('erp.auditoria as p')
              .select('p.id')
              .whereRef('p.created_at', '=', 'a.created_at')
              .whereRef('p.usuario_id', '=', 'a.usuario_id')
              .where((e) =>
                e.or([
                  e.and([e('p.entidad', '=', 'ordenes_pedido'), e('p.entidad_id', '=', orden.id)]),
                  e.and([e('p.entidad', '=', 'cotizaciones'), e('p.entidad_id', '=', orden.cotizacion_id)]),
                ]),
              ),
          ),
        ]),
      ]),
    )
    .orderBy('a.id')
    .execute()
}

export type FilaEvento = Awaited<ReturnType<typeof leerEventos>>[number]

/** Nombres de lo que la auditoría guarda solo por su identificador. */
export interface Nombres {
  usuarios: Map<number, string>
  clientes: Map<number, string>
  bodegas: Map<number, string>
  tiposCliente: Map<number, string>
  /** Razón social por RUC. */
  proveedores: Map<string, string>
}

export async function leerNombres(db: Db, ordenId: number, ids: { usuarios: number[]; clientes: number[] }): Promise<Nombres> {
  const [usuarios, clientes, bodegas, tiposCliente, proveedores] = await Promise.all([
    ids.usuarios.length === 0 ? [] : db.selectFrom('erp.usuarios').select(['id', 'nombre']).where('id', 'in', ids.usuarios).execute(),
    ids.clientes.length === 0
      ? []
      : db.selectFrom('erp.clientes').select(['id', 'razon_social as nombre']).where('id', 'in', ids.clientes).execute(),
    db.selectFrom('erp.bodegas').select(['id', 'nombre']).execute(),
    db.selectFrom('erp.tipos_cliente').select(['id', 'nombre']).execute(),
    db.selectFrom('erp.orden_items').select(['proveedor_ruc', 'proveedor_nombre']).distinct().where('orden_id', '=', ordenId).execute(),
  ])
  const porId = (filas: { id: number; nombre: string }[]) => new Map(filas.map((fila) => [fila.id, fila.nombre]))
  return {
    usuarios: porId(usuarios),
    clientes: porId(clientes),
    bodegas: porId(bodegas),
    tiposCliente: porId(tiposCliente),
    proveedores: new Map(proveedores.map((fila) => [fila.proveedor_ruc, fila.proveedor_nombre])),
  }
}
