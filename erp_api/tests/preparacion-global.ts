import './entorno.ts'
import { rm } from 'node:fs/promises'
import pg from 'pg'
import { env } from '../src/config/env.ts'
import { configConexion, crearDb, crearPool } from '../src/db/conexion.ts'
import { migrar, vaciar } from '../src/db/migrador.ts'
import { directorioDeAlmacenamiento } from '../src/modules/archivos/almacen.ts'
import { sembrar } from '../src/seeds/index.ts'

/** Borra los archivos (PDF) que hayan dejado las pruebas. Solo toca la carpeta de pruebas. */
async function vaciarAlmacenamientoDePruebas(): Promise<void> {
  const carpeta = directorioDeAlmacenamiento()
  if (!/[\\/]almacenamiento[\\/]pruebas[\\/][a-z0-9_]+_test$/.test(carpeta)) {
    throw new Error(`Carpeta de almacenamiento de pruebas no válida: ${carpeta}`)
  }
  await rm(carpeta, { recursive: true, force: true })
}

/**
 * Crea (si falta) la base de pruebas y la deja recién migrada y con datos de ejemplo.
 * Devuelve la limpieza que Vitest ejecuta al terminar todas las pruebas.
 */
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

  await vaciarAlmacenamientoDePruebas()
  return vaciarAlmacenamientoDePruebas
}
