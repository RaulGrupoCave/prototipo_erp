import { createHash, randomBytes } from 'node:crypto'
import { mkdir, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { env, RAIZ_API } from '../../config/env.ts'
import type { Db } from '../../db/conexion.ts'

/** Tipos de archivo que el ERP guarda (PLAN §8), con la extensión que llevan en disco. */
const EXTENSIONES: Record<string, string> = {
  'application/pdf': '.pdf',
  'application/xml': '.xml',
  'text/xml': '.xml',
  'image/png': '.png',
  'image/jpeg': '.jpg',
}

export interface ArchivoNuevo {
  /** Nombre con el que se descarga o se adjunta; en disco NUNCA se usa. */
  nombre: string
  mime: string
  contenido: Buffer
  /** Usuario que lo subió; `null` si lo generó el sistema (PDF de la orden). */
  creadoPor?: number | null
}

export interface ArchivoGuardado {
  id: number
  nombre: string
  mime: string
  contenido: Buffer
}

/** Carpeta de almacenamiento según `ALMACENAMIENTO_DIR`. */
export function directorioDeAlmacenamiento(): string {
  return path.resolve(RAIZ_API, env.ALMACENAMIENTO_DIR)
}

/**
 * Archivos en disco + su ficha en `erp.archivos`. En disco llevan un nombre aleatorio
 * (PLAN §8); el nombre original solo vive en la base. El mismo contenido (SHA-256) no
 * se guarda dos veces: se devuelve el archivo que ya existía.
 */
export function crearAlmacen(directorio: string = directorioDeAlmacenamiento()) {
  /** Ruta absoluta de un archivo guardado; se niega a salir de la carpeta de almacenamiento. */
  function rutaAbsoluta(rutaRelativa: string): string {
    const ruta = path.resolve(directorio, rutaRelativa)
    if (!ruta.startsWith(path.resolve(directorio) + path.sep)) {
      throw new Error('Ruta de archivo fuera del almacenamiento')
    }
    return ruta
  }

  return {
    /** Guarda el archivo y devuelve su id. Se puede llamar dentro de una transacción. */
    async guardar(db: Db, archivo: ArchivoNuevo): Promise<number> {
      const extension = EXTENSIONES[archivo.mime]
      if (!extension) throw new Error(`Tipo de archivo no admitido: ${archivo.mime}`)

      const sha256 = createHash('sha256').update(archivo.contenido).digest('hex')
      const existente = await db.selectFrom('erp.archivos').select('id').where('sha256', '=', sha256).executeTakeFirst()
      if (existente) return existente.id

      const carpeta = new Date().toISOString().slice(0, 7) // AAAA-MM
      const rutaRelativa = `${carpeta}/${randomBytes(16).toString('hex')}${extension}`
      await mkdir(path.join(directorio, carpeta), { recursive: true })
      await writeFile(rutaAbsoluta(rutaRelativa), archivo.contenido, { flag: 'wx' })

      const creado = await db
        .insertInto('erp.archivos')
        .values({
          nombre_original: archivo.nombre,
          mime: archivo.mime,
          tamano: archivo.contenido.length,
          sha256,
          ruta_almacenamiento: rutaRelativa,
          creado_por: archivo.creadoPor ?? null,
        })
        // Otra petición guardó el mismo contenido a la vez: vale el suyo.
        .onConflict((oc) => oc.column('sha256').doNothing())
        .returning('id')
        .executeTakeFirst()
      if (creado) return creado.id

      return (await db.selectFrom('erp.archivos').select('id').where('sha256', '=', sha256).executeTakeFirstOrThrow()).id
    },

    /** `undefined` si no existe esa ficha. */
    async leer(db: Db, id: number): Promise<ArchivoGuardado | undefined> {
      const fila = await db
        .selectFrom('erp.archivos')
        .select(['id', 'nombre_original', 'mime', 'ruta_almacenamiento'])
        .where('id', '=', id)
        .executeTakeFirst()
      if (!fila) return undefined
      return {
        id: fila.id,
        nombre: fila.nombre_original,
        mime: fila.mime,
        contenido: await readFile(rutaAbsoluta(fila.ruta_almacenamiento)),
      }
    },
  }
}

export type Almacen = ReturnType<typeof crearAlmacen>
