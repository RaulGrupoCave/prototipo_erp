import type pg from 'pg'

/**
 * Lee la estructura REAL de la base (esquemas `catalogo` y `erp`).
 * De aquí salen los tipos de Kysely y el diccionario de datos, para que
 * nunca se desincronicen de las migraciones.
 */

export const ESQUEMAS = ['catalogo', 'erp'] as const

export interface Columna {
  nombre: string
  /** Tipo tal como lo muestra PostgreSQL, p. ej. `numeric(12,2)`. */
  tipoSql: string
  /** Nombre interno del tipo, p. ej. `numeric`, `int8`, `timestamptz`. */
  tipoBase: string
  noNulo: boolean
  valorPorDefecto: string | null
  comentario: string | null
  /** Valores permitidos si la columna tiene un CHECK del tipo `col IN (...)`. */
  valoresPermitidos: string[] | null
  /** `esquema.tabla` del catálogo a la que apunta sin llave foránea. */
  referenciaLogica: string | null
}

export interface Restriccion {
  nombre: string
  /** p = llave primaria, u = única, f = foránea, c = check. */
  tipo: 'p' | 'u' | 'f' | 'c'
  definicion: string
  columnas: string[]
  /** Solo foráneas: `esquema.tabla` referenciada. */
  tablaReferenciada: string | null
  columnasReferenciadas: string[]
}

export interface Disparador {
  nombre: string
  definicion: string
}

export interface Tabla {
  esquema: string
  nombre: string
  /** `esquema.tabla`. */
  nombreCompleto: string
  comentario: string | null
  columnas: Columna[]
  restricciones: Restriccion[]
  indices: string[]
  disparadores: Disparador[]
}

interface FilaColumna {
  esquema: string
  tabla: string
  comentario_tabla: string | null
  columna: string
  tipo_sql: string
  tipo_base: string
  no_nulo: boolean
  valor_por_defecto: string | null
  comentario: string | null
}

interface FilaRestriccion {
  esquema: string
  tabla: string
  nombre: string
  tipo: Restriccion['tipo']
  definicion: string
  columnas: string[] | null
  tabla_referenciada: string | null
  columnas_referenciadas: string[] | null
}

/** Extrae `['A', 'B']` de `CHECK ((col = ANY (ARRAY['A'::text, 'B'::text])))`. */
function valoresDeCheck(restriccion: Restriccion): string[] | null {
  if (restriccion.tipo !== 'c' || restriccion.columnas.length !== 1) return null
  const columna = restriccion.columnas[0]
  const coincidencia = new RegExp(
    `^CHECK \\(\\(${columna} = ANY \\(ARRAY\\[(.+)\\]\\)\\)\\)$`,
  ).exec(restriccion.definicion)
  if (!coincidencia?.[1]) return null
  const valores = [...coincidencia[1].matchAll(/'([^']*)'::text/g)].map((m) => m[1] ?? '')
  return valores.length > 0 ? valores : null
}

export async function leerEstructura(pool: pg.Pool): Promise<Tabla[]> {
  const esquemas = [...ESQUEMAS]

  const columnas = await pool.query<FilaColumna>(
    `SELECT n.nspname                             AS esquema,
            c.relname                             AS tabla,
            obj_description(c.oid, 'pg_class')    AS comentario_tabla,
            a.attname                             AS columna,
            format_type(a.atttypid, a.atttypmod)  AS tipo_sql,
            t.typname                             AS tipo_base,
            a.attnotnull                          AS no_nulo,
            pg_get_expr(d.adbin, d.adrelid)       AS valor_por_defecto,
            col_description(c.oid, a.attnum)      AS comentario
     FROM pg_class c
     JOIN pg_namespace n ON n.oid = c.relnamespace
     JOIN pg_attribute a ON a.attrelid = c.oid AND a.attnum > 0 AND NOT a.attisdropped
     JOIN pg_type t ON t.oid = a.atttypid
     LEFT JOIN pg_attrdef d ON d.adrelid = c.oid AND d.adnum = a.attnum
     WHERE c.relkind = 'r' AND n.nspname = ANY ($1)
     ORDER BY n.nspname, c.relname, a.attnum`,
    [esquemas],
  )

  const restricciones = await pool.query<FilaRestriccion>(
    `SELECT n.nspname AS esquema,
            c.relname AS tabla,
            con.conname AS nombre,
            con.contype AS tipo,
            pg_get_constraintdef(con.oid) AS definicion,
            (SELECT array_agg(att.attname::text ORDER BY k.ord)
               FROM unnest(con.conkey) WITH ORDINALITY AS k(attnum, ord)
               JOIN pg_attribute att ON att.attrelid = con.conrelid AND att.attnum = k.attnum) AS columnas,
            CASE WHEN fc.oid IS NULL THEN NULL ELSE fn.nspname || '.' || fc.relname END AS tabla_referenciada,
            (SELECT array_agg(att.attname::text ORDER BY k.ord)
               FROM unnest(con.confkey) WITH ORDINALITY AS k(attnum, ord)
               JOIN pg_attribute att ON att.attrelid = con.confrelid AND att.attnum = k.attnum) AS columnas_referenciadas
     FROM pg_constraint con
     JOIN pg_class c ON c.oid = con.conrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     LEFT JOIN pg_class fc ON fc.oid = con.confrelid
     LEFT JOIN pg_namespace fn ON fn.oid = fc.relnamespace
     WHERE n.nspname = ANY ($1) AND con.contype IN ('p', 'u', 'f', 'c')
     ORDER BY n.nspname, c.relname,
              array_position(ARRAY['p', 'u', 'f', 'c'], con.contype::text), con.conname`,
    [esquemas],
  )

  const indices = await pool.query<{ esquema: string; tabla: string; definicion: string }>(
    `SELECT schemaname AS esquema, tablename AS tabla, indexdef AS definicion
     FROM pg_indexes i
     WHERE schemaname = ANY ($1)
       AND NOT EXISTS (SELECT 1 FROM pg_constraint con
                       JOIN pg_namespace n ON n.oid = con.connamespace
                       WHERE n.nspname = i.schemaname AND con.conname = i.indexname)
     ORDER BY schemaname, tablename, indexname`,
    [esquemas],
  )

  const disparadores = await pool.query<{
    esquema: string
    tabla: string
    nombre: string
    definicion: string
  }>(
    `SELECT n.nspname AS esquema, c.relname AS tabla, tg.tgname AS nombre,
            pg_get_triggerdef(tg.oid) AS definicion
     FROM pg_trigger tg
     JOIN pg_class c ON c.oid = tg.tgrelid
     JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = ANY ($1) AND NOT tg.tgisinternal
     ORDER BY n.nspname, c.relname, tg.tgname`,
    [esquemas],
  )

  const tablas = new Map<string, Tabla>()
  for (const fila of columnas.rows) {
    const nombreCompleto = `${fila.esquema}.${fila.tabla}`
    let tabla = tablas.get(nombreCompleto)
    if (!tabla) {
      tabla = {
        esquema: fila.esquema,
        nombre: fila.tabla,
        nombreCompleto,
        comentario: fila.comentario_tabla,
        columnas: [],
        restricciones: [],
        indices: [],
        disparadores: [],
      }
      tablas.set(nombreCompleto, tabla)
    }
    const referencia = /Referencia lógica a (catalogo\.\w+)/.exec(fila.comentario ?? '')
    tabla.columnas.push({
      nombre: fila.columna,
      tipoSql: fila.tipo_sql,
      tipoBase: fila.tipo_base,
      noNulo: fila.no_nulo,
      valorPorDefecto: fila.valor_por_defecto,
      comentario: fila.comentario,
      valoresPermitidos: null,
      referenciaLogica: referencia?.[1] ?? null,
    })
  }

  for (const fila of restricciones.rows) {
    const tabla = tablas.get(`${fila.esquema}.${fila.tabla}`)
    if (!tabla) continue
    const restriccion: Restriccion = {
      nombre: fila.nombre,
      tipo: fila.tipo,
      definicion: fila.definicion,
      columnas: fila.columnas ?? [],
      tablaReferenciada: fila.tabla_referenciada,
      columnasReferenciadas: fila.columnas_referenciadas ?? [],
    }
    tabla.restricciones.push(restriccion)

    const valores = valoresDeCheck(restriccion)
    if (valores) {
      const columna = tabla.columnas.find((c) => c.nombre === restriccion.columnas[0])
      if (columna) columna.valoresPermitidos = valores
    }
  }

  for (const fila of indices.rows) {
    tablas.get(`${fila.esquema}.${fila.tabla}`)?.indices.push(fila.definicion)
  }
  for (const fila of disparadores.rows) {
    tablas
      .get(`${fila.esquema}.${fila.tabla}`)
      ?.disparadores.push({ nombre: fila.nombre, definicion: fila.definicion })
  }

  return [...tablas.values()]
}
