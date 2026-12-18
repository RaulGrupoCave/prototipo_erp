import { createHash } from 'node:crypto'
import { readdirSync, readFileSync } from 'node:fs'
import path from 'node:path'
import type pg from 'pg'
import { env, RAIZ_API } from '../config/env.ts'

export const DIRECTORIO_MIGRACIONES = path.join(RAIZ_API, 'src', 'migrations')

/** Clave arbitraria del candado: evita que dos procesos migren a la vez. */
const CANDADO_MIGRACIONES = 7_215_001

interface Migracion {
  nombre: string
  sql: string
  sha256: string
}

function leerMigraciones(): Migracion[] {
  return readdirSync(DIRECTORIO_MIGRACIONES)
    .filter((archivo) => /^\d{4}_.+\.sql$/.test(archivo))
    .sort()
    .map((nombre) => {
      // Se normalizan los saltos de línea para que el hash no dependa del SO.
      const sql = readFileSync(path.join(DIRECTORIO_MIGRACIONES, nombre), 'utf8').replace(
        /\r\n/g,
        '\n',
      )
      return { nombre, sql, sha256: createHash('sha256').update(sql).digest('hex') }
    })
}

/**
 * Aplica, en orden, los archivos `src/migrations/NNNN_*.sql` que falten.
 * Cada migración corre en su propia transacción. Devuelve las aplicadas.
 */
export async function migrar(pool: pg.Pool): Promise<string[]> {
  const cliente = await pool.connect()
  const aplicadasAhora: string[] = []
  try {
    await cliente.query('SELECT pg_advisory_lock($1)', [CANDADO_MIGRACIONES])
    await cliente.query(`
      CREATE TABLE IF NOT EXISTS public.migraciones (
        nombre      TEXT PRIMARY KEY,
        sha256      TEXT NOT NULL,
        aplicada_en TIMESTAMPTZ NOT NULL DEFAULT now()
      )`)
    const { rows } = await cliente.query<{ nombre: string; sha256: string }>(
      'SELECT nombre, sha256 FROM public.migraciones',
    )
    const yaAplicadas = new Map(rows.map((fila) => [fila.nombre, fila.sha256]))

    for (const migracion of leerMigraciones()) {
      const hashAplicado = yaAplicadas.get(migracion.nombre)
      if (hashAplicado !== undefined) {
        if (hashAplicado !== migracion.sha256) {
          throw new Error(
            `La migración ${migracion.nombre} cambió después de aplicarse. ` +
              'Crea una migración nueva o, en desarrollo, ejecuta `pnpm db:reset`.',
          )
        }
        continue
      }
      try {
        await cliente.query('BEGIN')
        await cliente.query(migracion.sql)
        await cliente.query('INSERT INTO public.migraciones (nombre, sha256) VALUES ($1, $2)', [
          migracion.nombre,
          migracion.sha256,
        ])
        await cliente.query('COMMIT')
      } catch (error) {
        await cliente.query('ROLLBACK')
        throw new Error(`Falló la migración ${migracion.nombre}`, { cause: error })
      }
      aplicadasAhora.push(migracion.nombre)
    }
    return aplicadasAhora
  } finally {
    await cliente.query('SELECT pg_advisory_unlock($1)', [CANDADO_MIGRACIONES]).catch(() => {})
    cliente.release()
  }
}

/**
 * Borra TODO lo creado por las migraciones (esquemas `catalogo` y `erp`).
 * Solo para desarrollo y pruebas.
 */
export async function vaciar(pool: pg.Pool): Promise<void> {
  if (env.NODE_ENV === 'production') {
    throw new Error('db:reset está deshabilitado con NODE_ENV=production.')
  }
  await pool.query(`
    DROP SCHEMA IF EXISTS erp CASCADE;
    DROP SCHEMA IF EXISTS catalogo CASCADE;
    DROP TABLE IF EXISTS public.migraciones;
  `)
}
