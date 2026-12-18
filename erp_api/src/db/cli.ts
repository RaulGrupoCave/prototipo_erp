import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { env, RAIZ_API } from '../config/env.ts'
import { sembrar } from '../seeds/index.ts'
import { crearDb, crearPool } from './conexion.ts'
import { generarDocs } from './generar-docs.ts'
import { generarTipos } from './generar-tipos.ts'
import { leerEstructura } from './introspeccion.ts'
import { migrar, vaciar } from './migrador.ts'

export const ARCHIVO_TIPOS = path.join(RAIZ_API, 'src', 'db', 'tipos.generado.ts')
export const ARCHIVO_DOCS = path.join(RAIZ_API, 'docs', 'base-de-datos.md')

const relativo = (archivo: string) => path.relative(RAIZ_API, archivo).replaceAll('\\', '/')

const COMANDOS = {
  /** Aplica las migraciones pendientes. */
  async migrate() {
    const pool = crearPool()
    try {
      const aplicadas = await migrar(pool)
      if (aplicadas.length === 0) console.log('Sin migraciones pendientes.')
      for (const nombre of aplicadas) console.log(`Migración aplicada: ${nombre}`)
    } finally {
      await pool.end()
    }
  },

  /** Carga los datos de ejemplo. */
  async seed() {
    const pool = crearPool()
    const db = crearDb(pool)
    try {
      const r = await sembrar(db)
      console.log(
        `Datos de ejemplo cargados: ${r.usuarios} usuarios, ${r.proveedores} proveedores, ` +
          `${r.productos} productos, ${r.posiBox} Posi Box, ${r.clientes} clientes.`,
      )
      if (r.archivoCredenciales) {
        console.log(`Contraseñas de los usuarios de ejemplo: erp_api/${relativo(r.archivoCredenciales)} (archivo local, no versionado).`)
      }
    } finally {
      await db.destroy()
    }
  },

  /** Borra todo, vuelve a migrar y carga los datos de ejemplo. Solo desarrollo. */
  async reset() {
    const pool = crearPool()
    try {
      await vaciar(pool)
      console.log(`Base "${env.DB_NAME}" vaciada (esquemas catalogo y erp).`)
    } finally {
      await pool.end()
    }
    await COMANDOS.migrate()
    await COMANDOS.seed()
  },

  /** Regenera los tipos de Kysely y el diccionario de datos desde la base. */
  async docs() {
    const pool = crearPool()
    try {
      const tablas = await leerEstructura(pool)
      if (tablas.length === 0) throw new Error('La base no tiene tablas. Ejecuta primero `pnpm db:migrate`.')
      writeFileSync(ARCHIVO_TIPOS, generarTipos(tablas), 'utf8')
      mkdirSync(path.dirname(ARCHIVO_DOCS), { recursive: true })
      writeFileSync(ARCHIVO_DOCS, generarDocs(tablas), 'utf8')
      console.log(`Generados (${tablas.length} tablas): ${relativo(ARCHIVO_TIPOS)} y ${relativo(ARCHIVO_DOCS)}`)
    } finally {
      await pool.end()
    }
  },
}

async function principal() {
  const comando = process.argv[2] ?? ''
  if (!Object.hasOwn(COMANDOS, comando)) {
    console.error(`Uso: tsx src/db/cli.ts <${Object.keys(COMANDOS).join(' | ')}>`)
    process.exitCode = 1
    return
  }
  await COMANDOS[comando as keyof typeof COMANDOS]()
}

principal().catch((error: unknown) => {
  console.error(error)
  process.exitCode = 1
})
