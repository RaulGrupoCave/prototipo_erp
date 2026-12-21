/** Clases de correo que envía el ERP (las mismas del CHECK de `erp.correos_salientes`). */
export type TipoCorreo = 'ORDEN_CLIENTE' | 'ORDEN_PROVEEDOR' | 'ORDEN_VENDEDOR' | 'AVISO_BODEGA'

export interface Plantilla {
  asunto: string
  cuerpoHtml: string
}

/** Datos que una plantilla puede usar escribiendo `{{nombre}}`. */
export interface VariablesCorreo {
  numeroOrden: string
  clienteNombre: string
  vendedorNombre: string
  /** Total de la orden ya con formato (`$1.234,50`). */
  totalPagar: string
  /** Solo en el correo de un proveedor. */
  proveedorNombre: string
  /** Bodega de la orden y su encargado; vacías hasta que Contabilidad asigna la bodega. */
  bodegaNombre: string
  encargadoNombre: string
}

/** Datos que puede usar el correo con el que el vendedor envía una proforma. */
export interface VariablesProforma {
  numeroCotizacion: string
  clienteNombre: string
  vendedorNombre: string
  vendedorEmail: string
  /** Total ya con formato (`$1.234,50`). */
  totalPagar: string
}

/**
 * Correo de la proforma (D40), también PROVISIONAL. No está en `erp.plantillas_correo`: esa
 * tabla es de los correos de una orden, y una cotización todavía no la tiene.
 */
export const PLANTILLA_PROFORMA: Plantilla = {
  asunto: 'Proforma {{numeroCotizacion}} - Posi',
  cuerpoHtml: [
    '<p>Estimado/a {{clienteNombre}}:</p>',
    '<p>Adjuntamos la proforma <strong>{{numeroCotizacion}}</strong>, por un total de <strong>{{totalPagar}}</strong> (IVA incluido).</p>',
    '<p>Para cualquier consulta, escriba a su vendedor, {{vendedorNombre}}: {{vendedorEmail}}.</p>',
    '<p>Gracias por su interés.<br>Posi</p>',
  ].join('\n'),
}

/**
 * Plantillas PROVISIONALES (PLAN 5.4): se usan hasta recibir los formatos definitivos.
 * `pnpm db:seed` las carga en `erp.plantillas_correo`; para cambiarlas basta editar esa
 * tabla (o estas y volver a sembrar). Si faltara alguna en la base, se usa la de aquí.
 */
export const PLANTILLAS_PROVISIONALES: Record<TipoCorreo, Plantilla> = {
  ORDEN_CLIENTE: {
    asunto: 'Orden de pedido {{numeroOrden}} - Posi',
    cuerpoHtml: [
      '<p>Estimado/a {{clienteNombre}}:</p>',
      '<p>Adjuntamos su orden de pedido <strong>{{numeroOrden}}</strong>, por un total de <strong>{{totalPagar}}</strong> (IVA incluido).</p>',
      '<p>Su vendedor, {{vendedorNombre}}, queda atento a cualquier consulta.</p>',
      '<p>Gracias por su compra.<br>Posi</p>',
    ].join('\n'),
  },
  ORDEN_VENDEDOR: {
    asunto: 'Respaldo de la orden de pedido {{numeroOrden}} - {{clienteNombre}}',
    cuerpoHtml: [
      '<p>Hola, {{vendedorNombre}}:</p>',
      '<p>Se generó la orden de pedido <strong>{{numeroOrden}}</strong> para {{clienteNombre}}, por un total de <strong>{{totalPagar}}</strong> (IVA incluido).</p>',
      '<p>Adjuntamos como respaldo el mismo PDF que recibió el cliente.</p>',
      '<p>Posi ERP</p>',
    ].join('\n'),
  },
  ORDEN_PROVEEDOR: {
    asunto: 'Orden de pedido {{numeroOrden}} - Posi',
    cuerpoHtml: [
      '<p>Estimados {{proveedorNombre}}:</p>',
      '<p>Adjuntamos la orden de pedido <strong>{{numeroOrden}}</strong> con los productos solicitados y el precio acordado.</p>',
      '<p>Al emitir su factura, por favor escriban el número de orden <strong>{{numeroOrden}}</strong> en el campo «Información adicional».</p>',
      '<p>Gracias.<br>Posi</p>',
    ].join('\n'),
  },
  // Se envía cuando Finanzas aprueba el despacho (D13, Fase 7).
  AVISO_BODEGA: {
    asunto: 'Orden {{numeroOrden}} lista para despachar',
    cuerpoHtml: [
      '<p>Hola, {{encargadoNombre}}:</p>',
      '<p>Finanzas aprobó el despacho de la orden de pedido <strong>{{numeroOrden}}</strong> ({{clienteNombre}}) desde {{bodegaNombre}}.</p>',
      '<p>Ya puedes prepararla y registrar la guía y el transportista en el ERP.</p>',
      '<p>Posi ERP</p>',
    ].join('\n'),
  },
}

export const TIPOS_DE_CORREO = Object.keys(PLANTILLAS_PROVISIONALES) as TipoCorreo[]

const ESCAPES: Record<string, string> = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }
const escaparHtml = (texto: string) => texto.replace(/[&<>"']/g, (caracter) => ESCAPES[caracter] ?? caracter)

type Variables = VariablesCorreo | VariablesProforma

/** Cambia cada `{{variable}}` por su valor. Una variable que no existe queda vacía. */
function reemplazar(texto: string, variables: Variables, transformar: (valor: string) => string): string {
  const valores: Record<string, string | undefined> = { ...variables }
  return texto.replace(/\{\{\s*(\w+)\s*\}\}/g, (_todo, nombre: string) => transformar(valores[nombre] ?? ''))
}

/** Versión en texto plano del cuerpo, para los programas de correo que no muestran HTML. */
function aTextoPlano(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/\n{3,}/g, '\n\n')
    .trim()
}

/** Asunto de un correo. Se le quitan los saltos de línea: un asunto es un solo renglón. */
export function componerAsunto(plantilla: Plantilla, variables: Variables): string {
  return reemplazar(plantilla.asunto, variables, (valor) => valor)
    .replace(/[\r\n]+/g, ' ')
    .trim()
}

/** Cuerpo del correo en HTML (con los datos escapados) y en texto plano. */
export function componerCuerpo(plantilla: Plantilla, variables: Variables): { html: string; texto: string } {
  const html = reemplazar(plantilla.cuerpoHtml, variables, escaparHtml)
  return { html, texto: aTextoPlano(html) }
}
