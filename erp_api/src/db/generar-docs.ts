import type { Columna, Restriccion, Tabla } from './introspeccion.ts'

/** Áreas del modelo (PLAN §3). Toda tabla debe pertenecer a una. */
const AREAS: { titulo: string; descripcion: string; tablas: string[] }[] = [
  {
    titulo: 'Catálogo (esquema `catalogo`)',
    descripcion:
      'Datos de ejemplo en el prototipo. En producción vendrán del e-commerce propio; el ERP solo los **lee** a través de `CatalogoProvider`.',
    tablas: [
      'catalogo.proveedores',
      'catalogo.productos',
      'catalogo.posi_box_preestablecidas',
      'catalogo.posi_box_preestablecida_items',
    ],
  },
  {
    titulo: 'Seguridad',
    descripcion: 'Usuarios, roles y permisos. Un usuario puede tener varios roles (D20).',
    tablas: [
      'erp.roles',
      'erp.permisos',
      'erp.rol_permisos',
      'erp.usuarios',
      'erp.usuario_roles',
      'erp.sesiones',
    ],
  },
  {
    titulo: 'Maestros',
    descripcion: 'Tablas de referencia y clientes.',
    tablas: ['erp.tipos_cliente', 'erp.bodegas', 'erp.formas_pago', 'erp.clientes'],
  },
  {
    titulo: 'Ventas',
    descripcion:
      'Cotizaciones y órdenes de pedido. Las líneas de la orden son una copia inmutable de las de la cotización.',
    tablas: [
      'erp.cotizaciones',
      'erp.cotizacion_boxes',
      'erp.cotizacion_items',
      'erp.ordenes_pedido',
      'erp.orden_proveedor_documentos',
      'erp.orden_boxes',
      'erp.orden_items',
    ],
  },
  {
    titulo: 'Contabilidad, Finanzas y Bodega',
    descripcion: 'Registro del cliente, condición de pago, pagos, aprobación de despacho y despacho.',
    tablas: [
      'erp.revisiones_contables',
      'erp.orden_partes_pago',
      'erp.pagos',
      'erp.aprobaciones_despacho',
      'erp.despachos',
    ],
  },
  {
    titulo: 'Facturas de proveedor, correo y notificaciones',
    descripcion: 'Facturas recibidas por correo (XML + PDF), cola de correos y avisos en la app.',
    tablas: [
      'erp.correos_entrantes',
      'erp.facturas_proveedor',
      'erp.factura_proveedor_detalles',
      'erp.correos_salientes',
      'erp.plantillas_correo',
      'erp.notificaciones',
    ],
  },
  {
    titulo: 'Transversal',
    descripcion: 'Archivos, auditoría, numeración y parámetros.',
    tablas: ['erp.archivos', 'erp.auditoria', 'erp.secuencias', 'erp.parametros'],
  },
]

const TIPOS_DIAGRAMA: Record<string, string> = {
  int2: 'smallint',
  int4: 'integer',
  int8: 'bigint',
  numeric: 'numeric',
  text: 'text',
  varchar: 'varchar',
  bool: 'boolean',
  timestamptz: 'timestamptz',
  date: 'date',
  jsonb: 'jsonb',
}

interface Relacion {
  hija: Tabla
  padre: string
  columnas: string[]
  obligatoria: boolean
  unoAUno: boolean
  logica: boolean
}

function restriccionesDe(tabla: Tabla, tipo: Restriccion['tipo']): Restriccion[] {
  return tabla.restricciones.filter((r) => r.tipo === tipo)
}

function esUnica(tabla: Tabla, columnas: string[]): boolean {
  const clave = [...columnas].sort().join(',')
  return tabla.restricciones.some(
    (r) => (r.tipo === 'p' || r.tipo === 'u') && [...r.columnas].sort().join(',') === clave,
  )
}

function relacionesDe(tabla: Tabla): Relacion[] {
  const relaciones: Relacion[] = []
  for (const fk of restriccionesDe(tabla, 'f')) {
    if (!fk.tablaReferenciada) continue
    const columnas = tabla.columnas.filter((c) => fk.columnas.includes(c.nombre))
    relaciones.push({
      hija: tabla,
      padre: fk.tablaReferenciada,
      columnas: fk.columnas,
      obligatoria: columnas.every((c) => c.noNulo),
      unoAUno: esUnica(tabla, fk.columnas),
      logica: false,
    })
  }
  for (const columna of tabla.columnas) {
    if (!columna.referenciaLogica) continue
    relaciones.push({
      hija: tabla,
      padre: columna.referenciaLogica,
      columnas: [columna.nombre],
      obligatoria: columna.noNulo,
      unoAUno: false,
      logica: true,
    })
  }
  return relaciones
}

/** Nombre de la entidad en Mermaid: la tabla sin esquema (los nombres no se repiten). */
function entidad(nombreCompleto: string): string {
  return nombreCompleto.split('.')[1] ?? nombreCompleto
}

function lineaRelacion(relacion: Relacion): string {
  const ladoPadre = relacion.obligatoria ? '||' : '|o'
  const ladoHija = relacion.unoAUno ? 'o|' : 'o{'
  const linea = relacion.logica ? '..' : '--'
  return `  ${entidad(relacion.padre)} ${ladoPadre}${linea}${ladoHija} ${entidad(relacion.hija.nombreCompleto)} : "${relacion.columnas.join(', ')}"`
}

function marcasColumna(tabla: Tabla, columna: Columna): string {
  const marcas: string[] = []
  if (restriccionesDe(tabla, 'p').some((r) => r.columnas.includes(columna.nombre))) marcas.push('PK')
  if (
    restriccionesDe(tabla, 'f').some((r) => r.columnas.includes(columna.nombre)) ||
    columna.referenciaLogica
  ) {
    marcas.push('FK')
  }
  if (restriccionesDe(tabla, 'u').some((r) => r.columnas.length === 1 && r.columnas[0] === columna.nombre)) {
    marcas.push('UK')
  }
  return marcas.length > 0 ? ` ${marcas.join(', ')}` : ''
}

function diagramaArea(tablas: Tabla[]): string {
  const lineas = ['```mermaid', 'erDiagram']
  for (const tabla of tablas) {
    lineas.push(`  ${tabla.nombre} {`)
    for (const columna of tabla.columnas) {
      const tipo = TIPOS_DIAGRAMA[columna.tipoBase] ?? columna.tipoBase
      lineas.push(`    ${tipo} ${columna.nombre}${marcasColumna(tabla, columna)}`)
    }
    lineas.push('  }')
  }
  for (const tabla of tablas) {
    for (const relacion of relacionesDe(tabla)) lineas.push(lineaRelacion(relacion))
  }
  lineas.push('```')
  return lineas.join('\n')
}

function diagramaGeneral(tablas: Tabla[]): string {
  const lineas = ['```mermaid', 'erDiagram']
  for (const tabla of tablas) {
    for (const relacion of relacionesDe(tabla)) lineas.push(lineaRelacion(relacion))
  }
  lineas.push('```')
  return lineas.join('\n')
}

/** Escapa el texto para que no rompa una celda de tabla Markdown. */
function celda(texto: string | null): string {
  if (!texto) return ''
  return texto.replace(/\|/g, '\\|').replace(/\s*\n\s*/g, ' ')
}

function descripcionColumna(columna: Columna): string {
  const partes: string[] = []
  if (columna.comentario) partes.push(columna.comentario)
  if (columna.valoresPermitidos) {
    partes.push(`Valores: ${columna.valoresPermitidos.map((v) => `\`${v}\``).join(', ')}.`)
  }
  return celda(partes.join(' '))
}

function seccionTabla(tabla: Tabla): string {
  const lineas: string[] = [`### \`${tabla.nombreCompleto}\``, '']
  if (tabla.comentario) lineas.push(tabla.comentario, '')

  lineas.push('| Columna | Tipo | Nulo | Por defecto | Descripción |', '|---|---|:-:|---|---|')
  for (const columna of tabla.columnas) {
    lineas.push(
      `| \`${columna.nombre}\` | \`${columna.tipoSql}\` | ${columna.noNulo ? 'No' : 'Sí'} | ${
        columna.valorPorDefecto ? `\`${celda(columna.valorPorDefecto)}\`` : ''
      } | ${descripcionColumna(columna)} |`,
    )
  }
  lineas.push('')

  const pk = restriccionesDe(tabla, 'p')[0]
  if (pk) lineas.push(`- **Llave primaria:** ${pk.columnas.map((c) => `\`${c}\``).join(', ')}`)

  for (const unica of restriccionesDe(tabla, 'u')) {
    lineas.push(`- **Única** \`${unica.nombre}\`: ${unica.columnas.map((c) => `\`${c}\``).join(', ')}`)
  }
  for (const fk of restriccionesDe(tabla, 'f')) {
    const borrado = /ON DELETE (\w+( \w+)?)/.exec(fk.definicion)?.[1]
    lineas.push(
      `- **Llave foránea:** ${fk.columnas.map((c) => `\`${c}\``).join(', ')} → \`${fk.tablaReferenciada}\` (${fk.columnasReferenciadas
        .map((c) => `\`${c}\``)
        .join(', ')})${borrado ? ` — al borrar: ${borrado}` : ''}`,
    )
  }
  for (const columna of tabla.columnas) {
    if (columna.referenciaLogica) {
      lineas.push(
        `- **Referencia lógica (sin llave foránea):** \`${columna.nombre}\` → \`${columna.referenciaLogica}\``,
      )
    }
  }
  for (const check of restriccionesDe(tabla, 'c')) {
    lineas.push(`- **Regla** \`${check.nombre}\`: \`${check.definicion.replace(/\s+/g, ' ')}\``)
  }
  for (const indice of tabla.indices) {
    const unico = indice.startsWith('CREATE UNIQUE')
    const detalle = indice.replace(/^CREATE (UNIQUE )?INDEX (\S+) ON \S+ USING btree /, '$2 ')
    lineas.push(`- **Índice${unico ? ' único' : ''}:** \`${detalle}\``)
  }
  const disparadores = tabla.disparadores.filter((d) => !d.nombre.endsWith('_set_updated_at'))
  for (const disparador of disparadores) {
    const funcion = /EXECUTE FUNCTION (\S+)\(/.exec(disparador.definicion)?.[1]
    const momento = /(BEFORE|AFTER) (.+?) ON /.exec(disparador.definicion)
    lineas.push(
      `- **Disparador** \`${disparador.nombre}\`: ${momento ? `${momento[1]} ${momento[2]}` : ''} → \`${funcion}()\``,
    )
  }
  lineas.push('')
  return lineas.join('\n')
}

/** Genera `docs/base-de-datos.md`: diagramas ER + diccionario de datos. */
export function generarDocs(tablas: Tabla[]): string {
  const porNombre = new Map(tablas.map((t) => [t.nombreCompleto, t]))
  const asignadas = new Set(AREAS.flatMap((a) => a.tablas))

  const sinArea = tablas.filter((t) => !asignadas.has(t.nombreCompleto))
  if (sinArea.length > 0) {
    throw new Error(
      `Tablas sin área en generar-docs.ts: ${sinArea.map((t) => t.nombreCompleto).join(', ')}`,
    )
  }
  const inexistentes = [...asignadas].filter((nombre) => !porNombre.has(nombre))
  if (inexistentes.length > 0) {
    throw new Error(`generar-docs.ts menciona tablas que no existen: ${inexistentes.join(', ')}`)
  }

  const totalColumnas = tablas.reduce((suma, t) => suma + t.columnas.length, 0)

  const lineas: string[] = [
    '# Base de datos — diagrama entidad-relación y diccionario de datos',
    '',
    '> **Archivo generado** a partir de la estructura real de PostgreSQL. No lo edites a mano:',
    '> cambia una migración en `erp_api/src/migrations/` y ejecuta `pnpm db:migrate && pnpm db:docs`.',
    '> Las descripciones salen de los `COMMENT ON` de las migraciones.',
    '',
    `Motor: **PostgreSQL**. Esquemas: \`catalogo\` y \`erp\`. **${tablas.length} tablas**, ${totalColumnas} columnas.`,
    '',
    '## Convenciones',
    '',
    '- Llave primaria `id BIGSERIAL`, salvo tablas de relación (llave compuesta), `secuencias` y `parametros`.',
    '- `created_at` y `updated_at` en todas las tablas (`updated_at` se actualiza solo, por disparador). Excepción: `erp.auditoria`, que es de solo inserción y solo tiene `created_at`. Donde el plan decía `creado_en` / `creada_en`, es `created_at`.',
    '- Dinero `NUMERIC(12,2)`; porcentajes `NUMERIC(5,2)`. Todos los precios y costos incluyen IVA.',
    '- Los valores fijos (estados, tipos) se validan con `CHECK`, no con tipos `ENUM`.',
    '- **Referencias lógicas:** las columnas del esquema `erp` que apuntan al catálogo (`producto_id`, `proveedor_id`, `posi_box_origen_id`) **no tienen llave foránea**, porque en producción el catálogo vendrá del e-commerce. Por eso se guarda además un *snapshot* (SKU, nombre, proveedor, precio y costo).',
    '- En los diagramas: línea continua = llave foránea; línea punteada = referencia lógica.',
    '',
    '## Reglas de negocio reforzadas en la base',
    '',
    '| Regla | Dónde |',
    '|---|---|',
    '| Máximo 4 unidades por Posi Box (D6) | Disparadores `*_max_unidades` en `catalogo.posi_box_preestablecida_items`, `erp.cotizacion_items` y `erp.orden_items` |',
    '| No se despacha sin aprobación de Finanzas (D34) | Disparador `despachos_exigir_aprobacion` + máquina de estados de `erp.ordenes_pedido` |',
    '| Estados de la orden solo avanzan por las transiciones del plan (§1.4) | Disparador `ordenes_pedido_validar_estado` |',
    '| Una cotización aprobada o anulada ya no cambia de estado | Disparador `cotizaciones_validar_estado` |',
    '| Las líneas de la orden son inmutables | Disparadores `orden_boxes_inmutable` y `orden_items_inmutable` |',
    '| La auditoría no se edita ni se borra | Disparador `auditoria_solo_insercion` |',
    '| Descuento entre 0 y 100 %; cantidades mayores a 0 | `CHECK` en clientes, cotizaciones, órdenes e ítems |',
    '| Total a pagar = productos − descuento = base imponible + IVA (§1.5) | `CHECK` en cotizaciones, órdenes y líneas |',
    '| Una sola bodega por defecto | Índice único parcial `bodegas_una_default_uk` |',
    '| Una factura no se carga dos veces | `clave_acceso` única; `message_id` único en correos entrantes |',
    '| Numeración `COT-AAAA-NNNNNN` / `OP-AAAA-NNNNNN` sin repetidos | Función `erp.siguiente_numero(codigo)` |',
    '',
    '## Vista general de relaciones',
    '',
    diagramaGeneral(tablas),
    '',
  ]

  for (const area of AREAS) {
    const tablasArea = area.tablas.map((nombre) => porNombre.get(nombre)).filter((t) => !!t)
    lineas.push(`## ${area.titulo}`, '', area.descripcion, '', diagramaArea(tablasArea), '')
    for (const tabla of tablasArea) lineas.push(seccionTabla(tabla))
  }

  return lineas.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n'
}
