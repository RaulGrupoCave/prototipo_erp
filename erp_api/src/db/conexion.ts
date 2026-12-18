import { Kysely, PostgresDialect } from 'kysely'
import pg from 'pg'
import { env } from '../config/env.ts'
import type { Database } from './tipos.generado.ts'

// BIGINT (int8): los identificadores caben de sobra en un number de JS.
pg.types.setTypeParser(pg.types.builtins.INT8, (valor) => Number(valor))
// DATE: se entrega como texto 'AAAA-MM-DD' para evitar desfases de zona horaria.
pg.types.setTypeParser(pg.types.builtins.DATE, (valor) => valor)
// NUMERIC se deja como texto (comportamiento por defecto de pg): el dinero no se
// convierte a float; los cálculos se hacen con redondeo controlado en los services.

export function configConexion(baseDeDatos: string = env.DB_NAME): pg.PoolConfig {
  return {
    host: env.DB_HOST,
    port: env.DB_PORT,
    user: env.DB_USER,
    password: env.DB_PASSWORD,
    database: baseDeDatos,
  }
}

export function crearPool(baseDeDatos?: string): pg.Pool {
  return new pg.Pool({ ...configConexion(baseDeDatos), max: 10 })
}

export function crearDb(pool: pg.Pool): Kysely<Database> {
  return new Kysely<Database>({ dialect: new PostgresDialect({ pool }) })
}

export type Db = Kysely<Database>
