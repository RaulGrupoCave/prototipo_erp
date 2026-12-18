import type { Columna, Tabla } from './introspeccion.ts'

/** Tipo de TypeScript para cada tipo base de PostgreSQL usado en el esquema. */
const TIPOS: Record<string, string> = {
  int2: 'number',
  int4: 'number',
  int8: 'number',
  numeric: 'Numerico',
  text: 'string',
  varchar: 'string',
  bool: 'boolean',
  timestamptz: 'Marca',
  date: 'string',
  jsonb: 'Json',
}

function pascal(texto: string): string {
  return texto
    .split(/[._]/)
    .map((parte) => parte.charAt(0).toUpperCase() + parte.slice(1))
    .join('')
}

export function nombreInterfaz(tabla: Tabla): string {
  return pascal(tabla.nombreCompleto)
}

function tipoColumna(tabla: Tabla, columna: Columna): string {
  let tipo = TIPOS[columna.tipoBase]
  if (!tipo) {
    throw new Error(
      `Tipo de PostgreSQL sin equivalencia: ${columna.tipoBase} ` +
        `(${tabla.nombreCompleto}.${columna.nombre}). Agrégalo en generar-tipos.ts.`,
    )
  }
  if (columna.valoresPermitidos && tipo === 'string') {
    tipo = columna.valoresPermitidos.map((valor) => `'${valor}'`).join(' | ')
  }
  if (!columna.noNulo) tipo = `${tipo} | null`
  if (columna.valorPorDefecto !== null) tipo = `ConDefecto<${tipo}>`
  return tipo
}

/** Genera el contenido de `tipos.generado.ts` (interfaz `Database` de Kysely). */
export function generarTipos(tablas: Tabla[]): string {
  const lineas: string[] = [
    '// ARCHIVO GENERADO — NO EDITAR A MANO.',
    '// Sale de la estructura real de la base de datos. Después de agregar o cambiar',
    '// una migración ejecuta: pnpm db:migrate && pnpm db:docs',
    '',
    "import type { ColumnType } from 'kysely'",
    '',
    '/** Columna con valor por defecto: opcional al insertar. */',
    'export type ConDefecto<T> =',
    '  T extends ColumnType<infer S, infer I, infer U>',
    '    ? ColumnType<S, I | undefined, U>',
    '    : ColumnType<T, T | undefined, T>',
    '',
    '/** NUMERIC: se lee como texto (sin pasar por float); se puede escribir como texto o número. */',
    'export type Numerico = ColumnType<string, string | number, string | number>',
    '',
    '/** TIMESTAMPTZ: se lee como Date. */',
    'export type Marca = ColumnType<Date, Date | string, Date | string>',
    '',
    'export type ValorJson =',
    '  | null',
    '  | boolean',
    '  | number',
    '  | string',
    '  | ValorJson[]',
    '  | { [clave: string]: ValorJson }',
    '',
    '/** JSONB: se lee ya convertido; se escribe como texto JSON (JSON.stringify). */',
    'export type Json = ColumnType<ValorJson, string, string>',
    '',
  ]

  for (const tabla of tablas) {
    if (tabla.comentario) lineas.push(`/** ${tabla.comentario} */`)
    lineas.push(`export interface ${nombreInterfaz(tabla)} {`)
    for (const columna of tabla.columnas) {
      if (columna.comentario) lineas.push(`  /** ${columna.comentario} */`)
      lineas.push(`  ${columna.nombre}: ${tipoColumna(tabla, columna)}`)
    }
    lineas.push('}', '')
  }

  lineas.push('export interface Database {')
  for (const tabla of tablas) {
    lineas.push(`  '${tabla.nombreCompleto}': ${nombreInterfaz(tabla)}`)
  }
  lineas.push('}', '')

  return lineas.join('\n')
}
