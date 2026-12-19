import type { Db } from '../../db/conexion.ts'
import type { Totales } from '../cotizaciones/calculo.ts'

/** Producto de la orden con lo que necesitan los PDF: precio de venta, costo acordado y proveedor. */
export interface ProductoDeOrden {
  productoId: number
  sku: string
  nombre: string
  /** Unidades; dentro de una box, unidades por cada box. */
  cantidad: number
  /** Precio de venta con IVA. */
  precioUnitario: string
  /** Costo acordado con el proveedor, con IVA. Solo va en el PDF del proveedor (D27). */
  costoUnitario: string
  proveedor: { id: number; ruc: string; nombre: string; email: string }
}

export interface LineaItemDeOrden extends ProductoDeOrden {
  totalLinea: string
  descuentoLinea: string
}

export interface LineaBoxDeOrden {
  tipo: 'PREESTABLECIDA' | 'PERSONALIZADA'
  nombre: string
  /** N.º de boxes iguales. */
  cantidad: number
  precioUnitario: string
  totalLinea: string
  descuentoLinea: string
  items: ProductoDeOrden[]
}

/** Todo lo que llevan los PDF de una orden de pedido. */
export interface DatosOrden {
  id: number
  numero: string
  fecha: Date
  cotizacionNumero: string
  observacion: string | null
  descuentoPorcentaje: string
  ivaPorcentaje: string
  totales: Totales
  cliente: {
    tipoIdentificacion: string
    identificacion: string
    nombre: string
    direccion: string | null
    ciudad: string | null
    email: string
    telefono: string | null
  }
  vendedor: { id: number; nombre: string; email: string }
  items: LineaItemDeOrden[]
  boxes: LineaBoxDeOrden[]
  /** PDF de cliente / vendedor ya generado, si lo hay. */
  archivoPdfId: number | null
  /** Una fila por proveedor de la orden (se crean al aprobar la cotización). */
  documentosDeProveedor: { proveedorId: number; archivoPdfId: number | null; totalCostoEsperado: string }[]
}

/** Lee la orden completa SIN filtro de visibilidad: quien llama ya comprobó que el usuario puede verla. */
export async function leerOrden(db: Db, ordenId: number): Promise<DatosOrden | undefined> {
  const cabecera = await db
    .selectFrom('erp.ordenes_pedido as o')
    .innerJoin('erp.clientes as cl', 'cl.id', 'o.cliente_id')
    .innerJoin('erp.usuarios as v', 'v.id', 'o.vendedor_id')
    .innerJoin('erp.cotizaciones as c', 'c.id', 'o.cotizacion_id')
    .select([
      'o.id',
      'o.numero',
      'o.created_at',
      'o.descuento_porcentaje',
      'o.iva_porcentaje',
      'o.total_productos',
      'o.descuento_total',
      'o.base_imponible',
      'o.iva_total',
      'o.total_pagar',
      'o.archivo_pdf_id',
      'c.numero as cotizacion_numero',
      'c.observacion',
      'cl.tipo_identificacion',
      'cl.identificacion',
      'cl.razon_social',
      'cl.direccion',
      'cl.ciudad',
      'cl.email as cliente_email',
      'cl.telefono',
      'v.id as vendedor_id',
      'v.nombre as vendedor_nombre',
      'v.email as vendedor_email',
    ])
    .where('o.id', '=', ordenId)
    .executeTakeFirst()
  if (!cabecera) return undefined

  const [boxes, items, documentos] = await Promise.all([
    db
      .selectFrom('erp.orden_boxes')
      .select(['id', 'tipo', 'nombre', 'cantidad', 'precio_unitario', 'total_linea', 'descuento_linea'])
      .where('orden_id', '=', ordenId)
      .orderBy('posicion')
      .orderBy('id')
      .execute(),
    db
      .selectFrom('erp.orden_items')
      .select([
        'box_id',
        'producto_id',
        'sku',
        'nombre',
        'cantidad',
        'precio_unitario',
        'costo_unitario',
        'proveedor_id',
        'proveedor_ruc',
        'proveedor_nombre',
        'proveedor_email',
        'total_linea',
        'descuento_linea',
      ])
      .where('orden_id', '=', ordenId)
      .orderBy('id')
      .execute(),
    db
      .selectFrom('erp.orden_proveedor_documentos')
      .select(['proveedor_id', 'archivo_pdf_id', 'total_costo_esperado'])
      .where('orden_id', '=', ordenId)
      .orderBy('id')
      .execute(),
  ])

  const aProducto = (fila: (typeof items)[number]): ProductoDeOrden => ({
    productoId: fila.producto_id,
    sku: fila.sku,
    nombre: fila.nombre,
    cantidad: fila.cantidad,
    precioUnitario: fila.precio_unitario,
    costoUnitario: fila.costo_unitario,
    proveedor: {
      id: fila.proveedor_id,
      ruc: fila.proveedor_ruc,
      nombre: fila.proveedor_nombre,
      email: fila.proveedor_email,
    },
  })

  return {
    id: cabecera.id,
    numero: cabecera.numero,
    fecha: cabecera.created_at,
    cotizacionNumero: cabecera.cotizacion_numero,
    observacion: cabecera.observacion,
    descuentoPorcentaje: cabecera.descuento_porcentaje,
    ivaPorcentaje: cabecera.iva_porcentaje,
    totales: {
      totalProductos: cabecera.total_productos,
      descuentoTotal: cabecera.descuento_total,
      baseImponible: cabecera.base_imponible,
      ivaTotal: cabecera.iva_total,
      totalPagar: cabecera.total_pagar,
    },
    cliente: {
      tipoIdentificacion: cabecera.tipo_identificacion,
      identificacion: cabecera.identificacion,
      nombre: cabecera.razon_social,
      direccion: cabecera.direccion,
      ciudad: cabecera.ciudad,
      email: cabecera.cliente_email,
      telefono: cabecera.telefono,
    },
    vendedor: { id: cabecera.vendedor_id, nombre: cabecera.vendedor_nombre, email: cabecera.vendedor_email },
    items: items
      .filter((fila) => fila.box_id === null)
      .map((fila) => ({
        ...aProducto(fila),
        totalLinea: fila.total_linea ?? '0.00',
        descuentoLinea: fila.descuento_linea ?? '0.00',
      })),
    boxes: boxes.map((box) => ({
      tipo: box.tipo,
      nombre: box.nombre,
      cantidad: box.cantidad,
      precioUnitario: box.precio_unitario,
      totalLinea: box.total_linea,
      descuentoLinea: box.descuento_linea,
      items: items.filter((fila) => fila.box_id === box.id).map(aProducto),
    })),
    archivoPdfId: cabecera.archivo_pdf_id,
    documentosDeProveedor: documentos.map((fila) => ({
      proveedorId: fila.proveedor_id,
      archivoPdfId: fila.archivo_pdf_id,
      totalCostoEsperado: fila.total_costo_esperado,
    })),
  }
}

export async function asignarPdfDeOrden(db: Db, ordenId: number, archivoId: number): Promise<void> {
  await db.updateTable('erp.ordenes_pedido').set({ archivo_pdf_id: archivoId }).where('id', '=', ordenId).execute()
}

export async function asignarPdfDeProveedor(db: Db, ordenId: number, proveedorId: number, archivoId: number): Promise<void> {
  await db
    .updateTable('erp.orden_proveedor_documentos')
    .set({ archivo_pdf_id: archivoId })
    .where('orden_id', '=', ordenId)
    .where('proveedor_id', '=', proveedorId)
    .execute()
}
