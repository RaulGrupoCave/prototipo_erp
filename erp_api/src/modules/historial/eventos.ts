import { dineroLegible, esDecimalValido, porcentajeLegible } from '../../comun/dinero.ts'
import type { ValorJson } from '../../db/tipos.generado.ts'
import { NOMBRE_FORMA_PAGO, NOMBRE_MEDIO_PAGO } from '../cotizaciones/condiciones.ts'
import type { FilaEvento, Nombres } from './historial.repository.ts'

/** De qué trata un paso del historial; el front le pone nombre y color. */
export type TipoEvento = 'COTIZACION' | 'ORDEN' | 'CLIENTE' | 'PAGO' | 'DESPACHO' | 'FACTURA' | 'CORREO'

export interface Evento {
  id: number
  tipo: TipoEvento
  titulo: string
  /** Quién lo hizo; `null` si fue el propio sistema. */
  por: string | null
  en: Date
  /** Estado en el que quedó la orden, si este paso lo cambió. */
  estadoOrden: string | null
  datos: { etiqueta: string; valor: string }[]
  /** Lo que se modificó. `null` = estaba (o quedó) vacío. */
  cambios: { campo: string; antes: string | null; despues: string | null }[]
}

type Objeto = Record<string, ValorJson>
type Lector = (valor: ValorJson | undefined) => string | null
type Descripcion = Pick<Evento, 'tipo' | 'titulo'> & Partial<Pick<Evento, 'estadoOrden' | 'datos' | 'cambios'>>

const esObjeto = (valor: ValorJson | undefined): valor is Objeto =>
  typeof valor === 'object' && valor !== null && !Array.isArray(valor)
const objeto = (valor: ValorJson | undefined): Objeto => (esObjeto(valor) ? valor : {})
const lista = (valor: ValorJson | undefined): Objeto[] => (Array.isArray(valor) ? valor.filter(esObjeto) : [])

const texto: Lector = (valor) => {
  if (typeof valor === 'number') return String(valor)
  return typeof valor === 'string' && valor !== '' ? valor : null
}
const numero = (valor: ValorJson | undefined): number | null => (typeof valor === 'number' ? valor : null)

/** `"12.50"` → `"$12,50"`; las diferencias pueden ser negativas. */
const dinero: Lector = (valor) => {
  const importe = texto(valor)
  if (importe === null) return null
  const negativo = importe.startsWith('-')
  const absoluto = negativo ? importe.slice(1) : importe
  if (!esDecimalValido(absoluto)) return importe
  return `${negativo ? '−' : ''}${dineroLegible(absoluto)}`
}
const porcentaje: Lector = (valor) => {
  const leido = texto(valor)
  return leido === null ? null : porcentajeLegible(leido)
}
const nombreEn =
  (mapa: Map<number, string>): Lector =>
  (valor) => {
    const id = numero(valor)
    return id === null ? null : (mapa.get(id) ?? `N.º ${id}`)
  }

/** Solo los datos que tienen valor. */
const datos = (...pares: [etiqueta: string, valor: string | null][]) =>
  pares.flatMap(([etiqueta, valor]) => (valor === null ? [] : [{ etiqueta, valor }]))

/**
 * Compara campo a campo. Un campo que no se guardó en los dos lados se omite: no se sabe si
 * cambió (p. ej. ediciones anteriores a la Fase 10, que no guardaban los productos).
 */
const comparar = (antes: Objeto, despues: Objeto, campos: [clave: string, campo: string, leer: Lector][]) =>
  campos.flatMap(([clave, campo, leer]) => {
    if (!(clave in antes) || !(clave in despues)) return []
    const [previo, nuevo] = [leer(antes[clave]), leer(despues[clave])]
    return previo === nuevo ? [] : [{ campo, antes: previo, despues: nuevo }]
  })

/** Se guardó sin modificar nada: se dice, para que el paso no parezca incompleto. */
const avisoSinCambios = (cambios: readonly unknown[]) => datos(['Cambios', cambios.length === 0 ? 'ninguno' : null])

const productos: Lector = (valor) =>
  lista(valor)
    .map((producto) => `${texto(producto.cantidad) ?? '?'} × ${texto(producto.nombre) ?? texto(producto.sku) ?? '?'}`)
    .join(', ') || null

const posiBoxes: Lector = (valor) =>
  lista(valor)
    .map(
      (box) =>
        `${texto(box.cantidad) ?? '?'} × ${texto(box.nombre) ?? 'Posi Box'} a ${dinero(box.precioUnitario) ?? '?'} ` +
        `(${productos(box.productos) ?? 'vacía'})`,
    )
    .join('; ') || null

const condicionesComerciales: Lector = (valor) => {
  const condiciones = objeto(valor)
  const nombre = (nombres: Record<string, string>, clave: ValorJson | undefined) => {
    const codigo = texto(clave)
    return codigo === null ? null : (nombres[codigo] ?? codigo)
  }
  const meses = texto(condiciones.creditoMeses)
  const vigencia = texto(condiciones.vigenciaDias)
  return (
    [
      nombre(NOMBRE_FORMA_PAGO, condiciones.formaPago),
      meses && `${meses} ${meses === '1' ? 'mes' : 'meses'}`,
      nombre(NOMBRE_MEDIO_PAGO, condiciones.medioPago),
      vigencia && `vigencia ${vigencia} ${vigencia === '1' ? 'día' : 'días'}`,
      condiciones.plazoEntrega ? `entrega: ${texto(condiciones.plazoEntrega)}` : null,
    ]
      .filter(Boolean)
      .join(' · ') || null
  )
}

const NOMBRE_CONDICION: Record<string, string> = { COMPLETO: 'Pago completo', POR_PARTES: 'Por partes' }
const NOMBRE_ORIGEN: Record<string, string> = { CORREO: 'Llegó por correo', MANUAL: 'Subida a mano' }
const DESTINO_CORREO: Record<string, string> = {
  ORDEN_CLIENTE: 'al cliente',
  ORDEN_VENDEDOR: 'al vendedor',
  ORDEN_PROVEEDOR: 'al proveedor',
  AVISO_BODEGA: 'al encargado de bodega',
}

export interface Contexto {
  nombres: Nombres
  /** Forma de pago y referencia son detalle de Finanzas: solo con el permiso de pagos. */
  verDetalleDePagos: boolean
  /** N.º de cada factura de la orden, por su identificador. */
  facturas: Map<number, string>
}

function describir(fila: Omit<FilaEvento, 'created_at'>, { nombres, verDetalleDePagos, facturas }: Contexto): Descripcion {
  const antes = objeto(fila.datos_antes ?? undefined)
  const despues = objeto(fila.datos_despues ?? undefined)
  const cliente = nombreEn(nombres.clientes)
  const usuario = nombreEn(nombres.usuarios)
  const bodega = nombreEn(nombres.bodegas)
  const tipoCliente = nombreEn(nombres.tiposCliente)
  const factura = facturas.get(fila.entidad_id ?? 0) ?? ''
  const estadoOrden = texto(despues.estado)

  switch (`${fila.entidad}.${fila.accion}`) {
    // ── Cotización ──
    case 'cotizaciones.CREAR':
      return {
        tipo: 'COTIZACION',
        titulo: `Cotización ${texto(despues.numero) ?? ''} creada`,
        datos: datos(
          ['Cliente', cliente(despues.clienteId)],
          ['Productos', productos(despues.productos)],
          ['Posi Box', posiBoxes(despues.boxes)],
          ['Descuento', porcentaje(despues.descuentoPorcentaje)],
          ['Total', dinero(despues.totalPagar)],
          ['Observación', texto(despues.observacion)],
        ),
      }
    case 'cotizaciones.EDITAR': {
      const cambios = comparar(antes, despues, [
        ['clienteId', 'Cliente', cliente],
        ['productos', 'Productos', productos],
        ['boxes', 'Posi Box', posiBoxes],
        ['descuentoPorcentaje', 'Descuento', porcentaje],
        ['totalPagar', 'Total', dinero],
        ['observacion', 'Observación', texto],
        ['condiciones', 'Condiciones comerciales', condicionesComerciales],
      ])
      // Las ediciones anteriores a la Fase 10 no guardaban los productos: de ellas no se afirma nada.
      return { tipo: 'COTIZACION', titulo: 'Cotización editada', datos: 'productos' in antes ? avisoSinCambios(cambios) : [], cambios }
    }
    case 'cotizaciones.APROBAR':
      return { tipo: 'COTIZACION', titulo: 'Cotización aprobada', datos: datos(['Generó la orden', texto(despues.ordenNumero)]) }
    case 'cotizaciones.ENVIAR_CORREO':
      return { tipo: 'COTIZACION', titulo: 'Proforma enviada por correo', datos: datos(['Destinatario', texto(despues.destinatario)]) }

    // ── Orden de pedido ──
    case 'ordenes_pedido.CREAR':
      return {
        tipo: 'ORDEN',
        titulo: `Orden de pedido ${texto(despues.numero) ?? ''} creada`,
        estadoOrden,
        datos: datos(['Vendedor', usuario(despues.vendedorId)], ['Total', dinero(despues.totalPagar)]),
      }
    case 'ordenes_pedido.REGISTRAR_CLIENTE': {
      const condicion = texto(despues.condicionPago)
      // Los montos de cada parte, en orden; vacío en un pago completo.
      const partes = (Array.isArray(despues.partes) ? despues.partes : []).map((monto, indice) => `${indice + 1}.ª ${dinero(monto) ?? '?'}`)
      return {
        tipo: 'ORDEN',
        titulo: 'Cliente registrado por Contabilidad',
        estadoOrden,
        datos: datos(
          ['Tipo de cliente', tipoCliente(despues.tipoClienteId)],
          ['Bodega', bodega(despues.bodegaId)],
          ['Condición de pago', condicion === null ? null : (NOMBRE_CONDICION[condicion] ?? condicion)],
          ['Partes', partes.join(' · ') || null],
          [
            'Forma de pago del vendedor',
            despues.pagoSegunVendedor === true ? 'Aprobada' : despues.pagoSegunVendedor === false ? 'Cambiada por Contabilidad' : null,
          ],
          ['Observación', texto(despues.observacion)],
        ),
        cambios: comparar(antes, despues, [['vendedorId', 'Vendedor de la orden', usuario]]),
      }
    }
    case 'ordenes_pedido.APROBAR_DESPACHO':
    case 'ordenes_pedido.RECHAZAR_DESPACHO':
      return {
        tipo: 'DESPACHO',
        titulo: fila.accion === 'APROBAR_DESPACHO' ? 'Despacho aprobado por Finanzas' : 'Despacho rechazado por Finanzas',
        estadoOrden,
        datos: datos(
          ['Pagado', dinero(despues.totalPagado)],
          ['Saldo pendiente', dinero(despues.saldoPendiente)],
          ['Se avisó a', usuario(despues.encargadoAvisadoId)],
          ['Comentario', texto(despues.comentario)],
        ),
      }
    case 'ordenes_pedido.DESPACHAR':
      return {
        tipo: 'DESPACHO',
        titulo: 'Orden despachada por Bodega',
        estadoOrden,
        datos: datos(
          ['Transportista', texto(despues.transportista)],
          ['Número de guía', texto(despues.numeroGuia)],
          ['Salió de', bodega(despues.bodegaId)],
          ['Observación', texto(despues.observacion)],
        ),
      }

    // ── Cliente ──
    case 'clientes.CREAR':
      return {
        tipo: 'CLIENTE',
        titulo: 'Cliente agregado',
        datos: datos(
          ['Cliente', texto(despues.razonSocial)],
          ['Identificación', texto(despues.identificacion)],
          ['Correo', texto(despues.email)],
          ['Teléfono', texto(despues.telefono)],
          ['Dirección', texto(despues.direccion)],
          ['Ciudad', texto(despues.ciudad)],
        ),
      }
    case 'clientes.EDITAR':
    case 'clientes.REGISTRAR': {
      const cambios = comparar(antes, despues, [
        ['razonSocial', 'Nombre o razón social', texto],
        ['contacto', 'Contacto', texto],
        ['email', 'Correo', texto],
        ['telefono', 'Teléfono', texto],
        ['direccion', 'Dirección', texto],
        ['ciudad', 'Ciudad', texto],
        ['tipoClienteId', 'Tipo de cliente', tipoCliente],
        ['vendedorId', 'Vendedor del cliente', usuario],
        ['bodegaId', 'Bodega del cliente', bodega],
      ])
      const titulo = fila.accion === 'EDITAR' ? 'Datos del cliente revisados' : 'Datos del cliente registrados'
      return { tipo: 'CLIENTE', titulo, datos: avisoSinCambios(cambios), cambios }
    }
    case 'clientes.ACTUALIZAR_DESCUENTO':
      return {
        tipo: 'CLIENTE',
        titulo: 'Descuento del cliente actualizado',
        cambios: comparar(antes, despues, [['descuentoPorcentaje', 'Descuento para su próxima cotización', porcentaje]]),
      }

    // ── Pagos ──
    case 'pagos.REGISTRAR': {
      const monto = dinero(despues.monto)
      return {
        tipo: 'PAGO',
        titulo: monto === null ? 'Pago registrado' : `Pago registrado por ${monto}`,
        datos: datos(
          ['Parte', texto(despues.numeroParte)],
          ['Forma de pago', verDetalleDePagos ? texto(despues.formaPago) : null],
          ['Referencia', verDetalleDePagos ? texto(despues.referencia) : null],
          ['Total pagado', dinero(despues.totalPagado)],
          ['Saldo pendiente', dinero(despues.saldoPendiente)],
        ),
      }
    }

    // ── Facturas de proveedor ──
    case 'facturas_proveedor.RECIBIR': {
      const ruc = texto(despues.proveedorRuc)
      const origen = texto(despues.origen)
      return {
        tipo: 'FACTURA',
        titulo: `Factura de proveedor ${factura} recibida`,
        datos: datos(
          ['Proveedor', ruc === null ? null : (nombres.proveedores.get(ruc) ?? ruc)],
          ['Origen', origen === null ? null : (NOMBRE_ORIGEN[origen] ?? origen)],
          ['Orden', numero(despues.ordenId) === null ? 'Llegó sin asociar' : null],
          ['Total facturado', dinero(despues.total)],
          ['Total acordado', dinero(despues.totalEsperado)],
          ['Diferencia', dinero(despues.diferencia)],
        ),
      }
    }
    case 'facturas_proveedor.ASIGNAR_ORDEN':
      return {
        tipo: 'FACTURA',
        titulo: `Factura ${factura} asignada a la orden`,
        datos: datos(['Total acordado', dinero(despues.totalEsperado)], ['Diferencia', dinero(despues.diferencia)]),
      }
    case 'facturas_proveedor.REVISAR':
      return {
        tipo: 'FACTURA',
        titulo: `Factura ${factura} marcada ${texto(despues.estado) === 'CONFORME' ? 'conforme' : 'observada'}`,
        datos: datos(
          ['Total facturado', dinero(despues.totalFacturado)],
          ['Total acordado', dinero(despues.totalEsperado)],
          ['Diferencia', dinero(despues.diferencia)],
          ['Observación', texto(despues.observacion)],
        ),
      }

    // ── Correos ──
    case 'correos_salientes.ENVIAR':
    case 'correos_salientes.REENVIAR': {
      const destino = DESTINO_CORREO[texto(despues.tipo) ?? ''] ?? ''
      const verbo = fila.accion === 'REENVIAR' ? 'reenviado' : 'enviado'
      return {
        tipo: 'CORREO',
        titulo: (texto(despues.estado) === 'ENVIADO' ? `Correo ${verbo} ${destino}` : `No se pudo enviar el correo ${destino}`).trim(),
        datos: datos(['Destinatario', texto(despues.destinatario)], ['Motivo', texto(despues.motivo)]),
      }
    }

    default:
      // Una acción que aún no tiene descripción propia se muestra igual: el historial no oculta nada.
      return { tipo: 'ORDEN', titulo: `${fila.accion} (${fila.entidad})`.replaceAll('_', ' ').toLowerCase() }
  }
}

/** Convierte una fila de la auditoría en un paso legible de la línea de tiempo. */
export function aEvento(fila: FilaEvento, contexto: Contexto): Evento {
  const { tipo, titulo, estadoOrden = null, datos: detalle = [], cambios = [] } = describir(fila, contexto)
  return { id: fila.id, tipo, titulo, por: fila.usuario_nombre, en: fila.created_at, estadoOrden, datos: detalle, cambios }
}

/** Identificadores de personas y clientes que aparecen en los datos auditados, para buscar sus nombres. */
export function idsMencionados(filas: readonly FilaEvento[]): { usuarios: number[]; clientes: number[] } {
  const usuarios = new Set<number>()
  const clientes = new Set<number>()
  for (const fila of filas) {
    for (const lado of [objeto(fila.datos_antes ?? undefined), objeto(fila.datos_despues ?? undefined)]) {
      for (const id of [numero(lado.vendedorId), numero(lado.encargadoAvisadoId)]) if (id !== null) usuarios.add(id)
      const clienteId = numero(lado.clienteId)
      if (clienteId !== null) clientes.add(clienteId)
    }
  }
  return { usuarios: [...usuarios], clientes: [...clientes] }
}

/** N.º de cada factura, tomado de su registro de recepción. */
export function numerosDeFactura(filas: readonly FilaEvento[]): Map<number, string> {
  const numeros = new Map<number, string>()
  for (const fila of filas) {
    if (fila.entidad !== 'facturas_proveedor' || fila.entidad_id === null) continue
    const numeroFactura = texto(objeto(fila.datos_despues ?? undefined).numeroFactura)
    if (numeroFactura !== null) numeros.set(fila.entidad_id, numeroFactura)
  }
  return numeros
}
