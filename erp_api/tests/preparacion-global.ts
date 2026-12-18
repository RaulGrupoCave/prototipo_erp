import './entorno.ts'
import pg from 'pg'
import { env } from '../src/config/env.ts'
import { configConexion, crearDb, crearPool } from '../src/db/conexion.ts'
import { migrar, vaciar } from '../src/db/migrador.ts'
import { sembrar } from '../src/seeds/index.ts'

/** Crea (si falta) la base de pruebas y la deja recién migrada y con datos de ejemplo. */
export default async function prepararBaseDePruebas() {
  if (!/^[a-z0-9_]+_test$/.test(env.DB_NAME)) {
    throw new Error(`Nombre de base de pruebas no válido: ${env.DB_NAME}`)
  }

  const admin = new pg.Client(configConexion('postgres'))
  await admin.connect()
  try {
    const existe = await admin.query('SELECT 1 FROM pg_database WHERE datname = $1', [env.DB_NAME])
    if (existe.rowCount === 0) await admin.query(`CREATE DATABASE "${env.DB_NAME}"`)
  } finally {
    await admin.end()
  }

  const pool = crearPool()
  const db = crearDb(pool)
  try {
    await vaciar(pool)
    await migrar(pool)
    await sembrar(db, { archivoCredenciales: null })
  } finally {
    await db.destroy()
  }
}
