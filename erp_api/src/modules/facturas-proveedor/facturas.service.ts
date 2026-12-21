import { conflicto, datosInvalidos, ErrorApp, noEncontrado } from '../../comun/errores.ts'
import { env } from '../../config/env.ts'
import type { Db } from '../../db/conexion.ts'
import type { Almacen, ArchivoGuardado } from '../archivos/almacen.ts'
import { tipoDeComprobante } from '../archivos/tipos.ts'
import { registrarAuditoria } from '../auditoria/auditoria.repository.ts'
import { tienePermiso, type UsuarioSesion } from '../auth/permisos.ts'
import { alcanceDeOrdenes } from '../auth/visibilidad.ts'
import type { CatalogoProvider } from '../catalogo/catalogo.provider.ts'
import type { AdjuntoRecibido, BuzonDeFacturas, CorreoRecibido } from '../correo/buzon.ts'
import { type DatosOrden, leerOrden } from '../documentos/documentos.repository.ts'
import { type PedidoDeProveedor, pedidosPorProveedor } from '../documentos/pedidos-proveedor.ts'
import { obtenerOrden } from '../ordenes/ordenes.repository.ts'
import { type Conciliacion, conciliar } from './conciliacion.ts'
import { aMillonesimas, cantidadLegible } from './decimales.ts'
import { type CampoAdicional, ErrorDeFactura, type FacturaLeida, leerFacturaXml } from './factura-xml.ts'
import type { DatosRevision } from './facturas.esquemas.ts'
import * as repo from './facturas.repository.ts'
import { buscarNumeroDeOrden, type FuenteDeNumero } from './numero-orden.ts'
import { textoDePdf } from './pdf-texto.ts'

const factura = 'la factura de proveedor'

/** Por qué una factura quedó sin asociar a una orden. */
export type MotivoSinAsociar =
  /** Ni el XML, ni el PDF, ni el asunto traen un N.º de orden. */
  | 'SIN_NUMERO'
  /** Traen más de un N.º de orden distinto: no se sabe a cuál corresponde. */
  | 'VARIOS_NUMEROS'
  /** El N.º de orden que trae no existe en el ERP. */
  | 'ORDEN_INEXISTENTE'
  /** La orden existe, pero a ese proveedor no se le pidió nada en ella. */
  | 'PROVEEDOR_AJENO'

/** La clave de acceso ya está cargada: es la misma factura. */
class FacturaRepetida extends Error {
  readonly facturaId: number
  readonly numeroFactura: string
  constructor(facturaId: number, numeroFactura: string) {
    super(`La factura ${numeroFactura} ya estaba cargada`)
    this.name = 'FacturaRepetida'
    this.facturaId = facturaId
    this.numeroFactura = numeroFactura
  }
}

interface Asociacion {
  numeros: string[]
  fuente: FuenteDeNumero | null
  motivo: MotivoSinAsociar | null
  /** Solo cuando se pudo asociar. */
  destino: { orden: DatosOrden; pedido: PedidoDeProveedor } | null
}

interface FacturaEntrante {
  xml: Buffer
  pdf: Buffer | null
  origen: 'CORREO' | 'MANUAL'
  correoEntranteId: number | null
  asunto: string | null
  /** Quién la subió; `null` si llegó por correo. */
  usuarioId: number | null
}

export interface ResumenDeRevision {
  /** Correos que había en el buzón (últimos días). */
  revisados: number
  /** De ellos, los que el ERP no había visto. */
  nuevos: number
  /** Facturas registradas en esta revisión. */
  facturas: number
  /** Correos nuevos de los que no salió una factura limpia. */
  conProblema: number
}

const esPdf = (contenido: Buffer) => tipoDeComprobante(contenido) === 'application/pdf'

const pareceXml = (adjunto: AdjuntoRecibido) =>
  !esPdf(adjunto.contenido) && (/\.xml$/i.test(adjunto.nombre) || /xml/i.test(adjunto.mime))

const sinExtension = (nombre: string) => nombre.replace(/\.[^.]+$/, '').trim().toLowerCase()

/** El PDF que acompaña a un XML dentro del mismo correo: el del mismo nombre o, si no, el único que haya. */
function pdfDe(xml: AdjuntoRecibido, pdfs: readonly AdjuntoRecibido[], xmls: number): Buffer | null {
  const mismoNombre = pdfs.find((pdf) => sinExtension(pdf.nombre) !== '' && sinExtension(pdf.nombre) === sinExtension(xml.nombre))
  if (mismoNombre) return mismoNombre.contenido
  return pdfs.length === 1 || xmls === 1 ? (pdfs[0]?.contenido ?? null) : null
}

/** De cada producto del proveedor en la orden: cuántas unidades van sueltas y cuántas dentro de qué Posi Box. */
function desgloseDelPedido(orden: DatosOrden, ruc: string) {
  const desglose = new Map<number, { sueltas: number; enBoxes: { box: string; cantidad: number }[] }>()
  const de = (productoId: number) => {
    const actual = desglose.get(productoId) ?? { sueltas: 0, enBoxes: [] }
    desglose.set(productoId, actual)
    return actual
  }
  for (const item of orden.items) if (item.proveedor.ruc === ruc) de(item.productoId).sueltas += item.cantidad
  for (const box of orden.boxes) {
    for (const item of box.items) {
      if (item.proveedor.ruc === ruc) de(item.productoId).enBoxes.push({ box: box.nombre, cantidad: item.cantidad * box.cantidad })
    }
  }
  return desglose
}

/** La comparación sin `porLinea`, que solo sirve para guardarla junto a cada línea. */
function sinPorLinea(conciliacion: Conciliacion): Omit<Conciliacion, 'porLinea'> {
  const copia: Partial<Conciliacion> = { ...conciliacion }
  delete copia.porLinea
  return copia as Omit<Conciliacion, 'porLinea'>
}

interface Dependencias {
  db: Db
  almacen: Almacen
  catalogo: CatalogoProvider
  buzon: BuzonDeFacturas
  /** Cada cuántos minutos el servidor revisa el buzón por su cuenta; `null` si no lo hace. */
  revisionAutomaticaMinutos?: number | null
  reloj?: () => Date
}

/**
 * Facturas de proveedor (Fase 9): llegan por correo (XML + PDF) o se suben a mano, se
 * asocian a su orden por el N.º que trae "Información adicional" y se concilian contra
 * los costos acordados. Contabilidad las revisa y las marca CONFORME u OBSERVADA;
 * Finanzas solo las consulta.
 */
export function crearServicioFacturas({
  db,
  almacen,
  catalogo,
  buzon,
  revisionAutomaticaMinutos = null,
  reloj = () => new Date(),
}: Dependencias) {
  const estadoDelBuzon: { ultimaRevision: Date | null; ultimoError: string | null } = { ultimaRevision: null, ultimoError: null }
  let revisionEnCurso: Promise<ResumenDeRevision> | null = null

  /** Lo que se le pidió a ese proveedor (por RUC) en la orden; `null` si no se le pidió nada. */
  async function pedidoEn(ejecutor: Db, ordenId: number, ruc: string) {
    const orden = await leerOrden(ejecutor, ordenId)
    const pedido = orden ? pedidosPorProveedor(orden).find((candidato) => candidato.proveedor.ruc === ruc) : undefined
    return orden && pedido ? { orden, pedido } : null
  }

  /** Busca el N.º de orden (XML → PDF → asunto) y comprueba que la factura pueda ir a esa orden. */
  async function resolverAsociacion(
    ejecutor: Db,
    datos: { ruc: string; infoAdicional: readonly CampoAdicional[]; pdf: Buffer | null; asunto: string | null },
  ): Promise<Asociacion> {
    const hallazgo = await buscarNumeroDeOrden({
      infoAdicional: datos.infoAdicional,
      textoPdf: datos.pdf ? () => textoDePdf(datos.pdf as Buffer) : null,
      asunto: datos.asunto,
    })
    if (!hallazgo) return { numeros: [], fuente: null, motivo: 'SIN_NUMERO', destino: null }

    const base = { numeros: hallazgo.numeros, fuente: hallazgo.fuente }
    const [numero] = hallazgo.numeros
    if (hallazgo.numeros.length > 1 || numero === undefined) return { ...base, motivo: 'VARIOS_NUMEROS', destino: null }

    const orden = await repo.ordenPorNumero(ejecutor, numero)
    if (!orden) return { ...base, motivo: 'ORDEN_INEXISTENTE', destino: null }
    const destino = await pedidoEn(ejecutor, orden.id, datos.ruc)
    return destino ? { ...base, motivo: null, destino } : { ...base, motivo: 'PROVEEDOR_AJENO', destino: null }
  }

  /**
   * Registra una factura (PLAN 9.3–9.6): lee el XML, la asocia a su orden si puede y guarda
   * la comparación contra lo acordado. Lanza `ErrorDeFactura` si el XML no sirve y
   * `FacturaRepetida` si esa clave de acceso ya está cargada.
   */
  async function registrar(trx: Db, entrante: FacturaEntrante): Promise<{ id: number; leida: FacturaLeida; asociada: boolean }> {
    const leida = leerFacturaXml(entrante.xml)
    const repetida = await repo.buscarPorClaveDeAcceso(trx, leida.claveAcceso)
    if (repetida) throw new FacturaRepetida(repetida.id, repetida.numero_factura)

    const { ruc } = leida.emisor
    const asociacion = await resolverAsociacion(trx, { ruc, infoAdicional: leida.infoAdicional, pdf: entrante.pdf, asunto: entrante.asunto })
    const destino = asociacion.destino
    const conciliacion = destino ? conciliar(destino.pedido, leida.detalles, leida.total, destino.orden.ivaPorcentaje) : null
    const proveedorId = destino?.pedido.proveedor.id ?? (await catalogo.obtenerProveedorPorRuc(ruc))?.id ?? null

    const nombre = `Factura-${ruc}-${leida.numeroFactura}`
    const archivoXmlId = await almacen.guardar(trx, {
      nombre: `${nombre}.xml`,
      mime: 'application/xml',
      contenido: entrante.xml,
      creadoPor: entrante.usuarioId,
    })
    const archivoPdfId = entrante.pdf
      ? await almacen.guardar(trx, { nombre: `${nombre}.pdf`, mime: 'application/pdf', contenido: entrante.pdf, creadoPor: entrante.usuarioId })
      : null

    const id = await repo.insertarFactura(
      trx,
      {
        proveedor_id: proveedorId,
        proveedor_ruc: ruc,
        orden_id: destino?.orden.id ?? null,
        numero_factura: leida.numeroFactura,
        clave_acceso: leida.claveAcceso,
        fecha_emision: leida.fechaEmision,
        subtotal: leida.subtotal,
        iva: leida.iva,
        total: leida.total,
        total_esperado: conciliacion?.totalEsperado ?? null,
        diferencia: conciliacion?.diferencia ?? null,
        archivo_xml_id: archivoXmlId,
        archivo_pdf_id: archivoPdfId,
        correo_entrante_id: entrante.correoEntranteId,
        origen: entrante.origen,
        fuente_n_orden: destino ? asociacion.fuente : null,
        info_adicional: leida.infoAdicional,
        estado: destino ? 'ASOCIADA' : 'SIN_ASOCIAR',
      },
      leida.detalles.map((detalle, indice) => ({
        codigo: detalle.codigo,
        descripcion: detalle.descripcion,
        cantidad: detalle.cantidad,
        precio_unitario: detalle.precioUnitario,
        descuento: detalle.descuento,
        subtotal: detalle.subtotal,
        producto_id: conciliacion?.porLinea[indice]?.productoId ?? null,
        costo_esperado: conciliacion?.porLinea[indice]?.costoEsperado ?? null,
        diferencia: conciliacion?.porLinea[indice]?.diferencia ?? null,
      })),
    )

    await registrarAuditoria(trx, {
      usuarioId: entrante.usuarioId,
      entidad: 'facturas_proveedor',
      entidadId: id,
      accion: 'RECIBIR',
      despues: {
        origen: entrante.origen,
        proveedorRuc: ruc,
        numeroFactura: leida.numeroFactura,
        total: leida.total,
        estado: destino ? 'ASOCIADA' : 'SIN_ASOCIAR',
        ordenId: destino?.orden.id ?? null,
        numeroOrden: destino?.orden.numero ?? null,
        fuenteNumeroOrden: destino ? asociacion.fuente : null,
        motivoSinAsociar: asociacion.motivo,
        totalEsperado: conciliacion?.totalEsperado ?? null,
        diferencia: conciliacion?.diferencia ?? null,
      },
    })
    return { id, leida, asociada: destino !== null }
  }

  /**
   * Un correo del buzón (PLAN 9.2): se anota en `correos_entrantes` y de cada XML adjunto
   * sale una factura. Devuelve cuántas facturas dejó y si hubo algún problema; `null` si
   * otro proceso ya lo estaba procesando.
   */
  async function procesarCorreo(correo: CorreoRecibido): Promise<{ facturas: number; error: string | null } | null> {
    const maximo = env.ARCHIVO_MAX_MB * 1024 * 1024
    return db.transaction().execute(async (trx) => {
      const correoId = await repo.insertarCorreoEntrante(trx, {
        message_id: correo.messageId,
        remitente: correo.remitente.slice(0, 320),
        asunto: correo.asunto,
        recibido_en: correo.recibidoEn,
      })
      if (correoId === undefined) return null

      const xmls = correo.adjuntos.filter(pareceXml)
      const pdfs = correo.adjuntos.filter((adjunto) => esPdf(adjunto.contenido) && adjunto.contenido.length <= maximo)
      const notas: string[] = []
      let facturas = 0
      let repetidas = 0

      if (xmls.length === 0) notas.push('El correo no trae ningún XML adjunto')
      for (const xml of xmls) {
        const rotulo = xml.nombre || 'XML adjunto'
        if (xml.contenido.length > maximo) {
          notas.push(`${rotulo}: pesa más de ${env.ARCHIVO_MAX_MB} MB`)
          continue
        }
        try {
          await registrar(trx, {
            xml: xml.contenido,
            pdf: pdfDe(xml, pdfs, xmls.length),
            origen: 'CORREO',
            correoEntranteId: correoId,
            asunto: correo.asunto,
            usuarioId: null,
          })
          facturas += 1
        } catch (error) {
          // Estos dos casos se detectan antes de escribir nada: la transacción sigue sana.
          if (error instanceof FacturaRepetida) {
            repetidas += 1
            notas.push(`${rotulo}: ${error.message}`)
          } else if (error instanceof ErrorDeFactura) {
            notas.push(`${rotulo}: ${error.message}`)
          } else {
            throw error
          }
        }
      }

      const error = notas.length > 0 ? notas.join(' · ') : null
      await repo.cerrarCorreoEntrante(trx, correoId, { procesado: facturas + repetidas > 0, error })
      return { facturas, error }
    })
  }

  /** Si el correo falló por algo inesperado, queda anotado con su motivo para que Contabilidad lo vea. */
  async function anotarFallo(correo: CorreoRecibido, motivo: unknown): Promise<void> {
    const id = await repo.insertarCorreoEntrante(db, {
      message_id: correo.messageId,
      remitente: correo.remitente.slice(0, 320),
      asunto: correo.asunto,
      recibido_en: correo.recibidoEn,
    })
    if (id !== undefined) {
      await repo.cerrarCorreoEntrante(db, id, { procesado: false, error: 'No se pudo procesar el correo. Sube la factura a mano.' })
    }
    if (env.NODE_ENV !== 'test') console.error('No se pudo procesar un correo del buzón de facturas:', motivo)
  }

  async function recorrerBuzon(): Promise<ResumenDeRevision> {
    let sesion
    try {
      sesion = await buzon.abrir()
    } catch {
      estadoDelBuzon.ultimoError = 'El servidor de correo no respondió'
      throw new ErrorApp(503, 'BUZON_NO_DISPONIBLE', 'No se pudo abrir el buzón de facturas: el servidor de correo no respondió.')
    }

    const resumen: ResumenDeRevision = { revisados: 0, nuevos: 0, facturas: 0, conProblema: 0 }
    try {
      const cabeceras = await sesion.cabeceras()
      resumen.revisados = cabeceras.length
      const conocidos = await repo.messageIdsConocidos(
        db,
        cabeceras.flatMap((cabecera) => (cabecera.messageId === null ? [] : [cabecera.messageId])),
      )

      for (const cabecera of cabeceras) {
        if (cabecera.messageId !== null && conocidos.has(cabecera.messageId)) continue
        const correo = await sesion.descargar(cabecera.uid)
        // Sin `Message-ID` en el sobre, el correo solo se reconoce después de descargarlo.
        if (cabecera.messageId === null && (await repo.messageIdsConocidos(db, [correo.messageId])).size > 0) continue

        let resultado: Awaited<ReturnType<typeof procesarCorreo>>
        try {
          resultado = await procesarCorreo(correo)
        } catch (error) {
          await anotarFallo(correo, error)
          resultado = { facturas: 0, error: 'fallo' }
        }
        if (resultado === null) continue
        resumen.nuevos += 1
        resumen.facturas += resultado.facturas
        if (resultado.error !== null) resumen.conProblema += 1
        await sesion.marcarLeido(cabecera.uid).catch(() => {})
      }
      estadoDelBuzon.ultimoError = null
      estadoDelBuzon.ultimaRevision = reloj()
      return resumen
    } catch (error) {
      estadoDelBuzon.ultimoError = 'La revisión del buzón se interrumpió'
      throw error
    } finally {
      await sesion.cerrar().catch(() => {})
    }
  }

  /** Nombre del proveedor: el de la orden, el del catálogo o, si no está en ninguno, el que dice el XML. */
  async function nombreDeProveedor(fila: repo.FilaFactura, pedido: PedidoDeProveedor | null): Promise<string> {
    if (pedido) return pedido.proveedor.nombre
    if (fila.proveedor_id !== null) {
      const proveedor = await catalogo.obtenerProveedor(fila.proveedor_id)
      if (proveedor) return proveedor.razonSocial
    }
    try {
      const xml = await almacen.leer(db, fila.archivo_xml_id)
      if (xml) return leerFacturaXml(xml.contenido).emisor.razonSocial
    } catch {
      // Sin el archivo solo queda el RUC.
    }
    return fila.proveedor_ruc
  }

  /** Todo lo que necesita la pantalla de revisión de una factura (PLAN 9.8). */
  async function obtener(usuario: UsuarioSesion, id: number) {
    const fila = await repo.obtenerFactura(db, id)
    if (!fila) throw noEncontrado(factura)

    const [detalles, destino, ordenCabecera] = await Promise.all([
      repo.leerDetalles(db, id),
      fila.orden_id === null ? null : pedidoEn(db, fila.orden_id, fila.proveedor_ruc),
      fila.orden_id === null ? undefined : repo.ordenPorId(db, fila.orden_id),
    ])
    const infoAdicional = (Array.isArray(fila.info_adicional) ? fila.info_adicional : []) as unknown as CampoAdicional[]
    const conciliacion = destino ? conciliar(destino.pedido, detalles, fila.total, destino.orden.ivaPorcentaje) : null
    const puedeConciliar = tienePermiso(usuario, 'factura_proveedor.conciliar')

    // Sin orden: por qué no se asoció sola y a qué órdenes se puede asignar.
    let sinAsociar = null
    if (fila.estado === 'SIN_ASOCIAR') {
      const pdf = fila.archivo_pdf_id === null ? undefined : await almacen.leer(db, fila.archivo_pdf_id).catch(() => undefined)
      const [asociacion, ordenes] = await Promise.all([
        resolverAsociacion(db, { ruc: fila.proveedor_ruc, infoAdicional, pdf: pdf?.contenido ?? null, asunto: fila.correo_asunto }),
        repo.ordenesDelProveedor(db, fila.proveedor_ruc, 50),
      ])
      sinAsociar = {
        // Si hoy ya se podría asociar (la orden se creó después), sigue sin asociar hasta que alguien la asigne.
        motivo: asociacion.motivo,
        numeros: asociacion.numeros,
        fuente: asociacion.fuente,
        /** Órdenes en las que ese proveedor tiene productos: las únicas a las que se puede asignar. */
        ordenes: ordenes.map((orden) => ({
          id: orden.id,
          numero: orden.numero,
          estado: orden.estado,
          creadaEn: orden.created_at,
          cliente: orden.cliente_nombre,
          totalEsperado: orden.total_costo_esperado,
          /** Facturas de este proveedor que ya tiene esa orden. */
          facturas: orden.facturas,
        })),
      }
    }

    const desglose = destino ? desgloseDelPedido(destino.orden, fila.proveedor_ruc) : null
    const otras = fila.orden_id === null ? [] : await repo.otrasFacturasDe(db, fila.orden_id, fila.proveedor_ruc, id)

    return {
      id: fila.id,
      numeroFactura: fila.numero_factura,
      claveAcceso: fila.clave_acceso,
      fechaEmision: fila.fecha_emision,
      estado: fila.estado,
      /** CORREO (llegó al buzón) o MANUAL (la subió un usuario). */
      origen: fila.origen,
      recibidaEn: fila.created_at,
      proveedor: {
        id: fila.proveedor_id,
        ruc: fila.proveedor_ruc,
        nombre: await nombreDeProveedor(fila, destino?.pedido ?? null),
        /** `false` = el RUC del emisor no es de ningún proveedor del catálogo. */
        enCatalogo: fila.proveedor_id !== null,
      },
      importes: { subtotal: fila.subtotal, iva: fila.iva, total: fila.total },
      infoAdicional,
      correo:
        fila.correo_remitente !== null && fila.correo_recibido_en !== null
          ? { remitente: fila.correo_remitente, asunto: fila.correo_asunto, recibidoEn: fila.correo_recibido_en }
          : null,
      /** Rutas de la API para ver o descargar los archivos. */
      archivos: {
        xml: `/facturas-proveedor/${fila.id}/xml`,
        pdf: fila.archivo_pdf_id === null ? null : `/facturas-proveedor/${fila.id}/pdf`,
      },
      /** Las líneas de la factura, tal como vienen en el XML. */
      lineas: detalles.map((detalle) => ({
        id: detalle.id,
        codigo: detalle.codigo,
        descripcion: detalle.descripcion,
        cantidad: cantidadLegible(aMillonesimas(detalle.cantidad)),
        precioUnitario: detalle.precio_unitario,
        descuento: detalle.descuento,
        subtotal: detalle.subtotal,
      })),
      /** La orden a la que corresponde y lo que se le pidió a este proveedor en ella. */
      orden:
        destino && ordenCabecera
          ? {
              id: destino.orden.id,
              numero: destino.orden.numero,
              estado: ordenCabecera.estado,
              creadaEn: ordenCabecera.created_at,
              cliente: destino.orden.cliente.nombre,
              vendedor: destino.orden.vendedor.nombre,
              /** De dónde salió el N.º de orden: INFO_ADICIONAL, PDF, ASUNTO o MANUAL (D16). */
              fuenteNumero: fila.fuente_n_orden,
              pedido: destino.pedido.lineas.map((linea) => ({
                productoId: linea.productoId,
                sku: linea.sku,
                nombre: linea.nombre,
                cantidad: linea.cantidad,
                sueltas: desglose?.get(linea.productoId)?.sueltas ?? 0,
                enBoxes: desglose?.get(linea.productoId)?.enBoxes ?? [],
                /** Costo acordado por unidad, con IVA (D17, D31). */
                costoUnitario: linea.costoUnitario,
                total: linea.total,
              })),
            }
          : null,
      /** Costos esperados contra lo facturado (PLAN §1.8). `null` mientras no tiene orden. */
      conciliacion: conciliacion ? sinPorLinea(conciliacion) : null,
      otrasFacturas: otras.map((otra) => ({
        id: otra.id,
        numeroFactura: otra.numero_factura,
        estado: otra.estado,
        total: otra.total,
        fechaEmision: otra.fecha_emision,
      })),
      sinAsociar,
      revision:
        fila.revisado_en !== null && (fila.estado === 'CONFORME' || fila.estado === 'OBSERVADA')
          ? { estado: fila.estado, por: fila.revisado_por_nombre, en: fila.revisado_en, observacion: fila.observacion }
          : null,
      /** Lo que ESTE usuario puede hacer; la API lo vuelve a comprobar en cada acción. */
      puedeAsignarOrden: fila.estado === 'SIN_ASOCIAR' && puedeConciliar,
      puedeRevisar: (fila.estado === 'ASOCIADA' || fila.estado === 'OBSERVADA') && puedeConciliar,
    }
  }

  async function archivoDe(id: number, cual: 'xml' | 'pdf'): Promise<ArchivoGuardado> {
    const fila = await repo.obtenerFactura(db, id)
    if (!fila) throw noEncontrado(factura)
    const archivoId = cual === 'xml' ? fila.archivo_xml_id : fila.archivo_pdf_id
    const archivo = archivoId === null ? undefined : await almacen.leer(db, archivoId)
    if (!archivo) throw noEncontrado(cual === 'xml' ? 'el XML de esa factura' : 'el PDF de esa factura')
    // El mismo archivo podría respaldar otra factura: el nombre sale de esta.
    return { ...archivo, nombre: `Factura-${fila.proveedor_ruc}-${fila.numero_factura}.${cual}` }
  }

  return {
    /** Bandeja de facturas (PLAN 9.8–9.9), de la más reciente a la más antigua, y cómo está el buzón. */
    async listar(usuario: UsuarioSesion) {
      const [filas, correos] = await Promise.all([repo.listarFacturas(db, 300), repo.listarCorreosConProblema(db, 20)])
      const proveedores = new Map(
        (await catalogo.obtenerProveedores(filas.flatMap((fila) => (fila.proveedor_id === null ? [] : [fila.proveedor_id])))).map(
          (proveedor) => [proveedor.id, proveedor.razonSocial],
        ),
      )
      const puedeSubir = tienePermiso(usuario, 'factura_proveedor.subir')
      return {
        facturas: filas.map((fila) => ({
          id: fila.id,
          numeroFactura: fila.numero_factura,
          fechaEmision: fila.fecha_emision,
          estado: fila.estado,
          origen: fila.origen,
          recibidaEn: fila.created_at,
          proveedor: {
            id: fila.proveedor_id,
            ruc: fila.proveedor_ruc,
            nombre: (fila.proveedor_id !== null ? proveedores.get(fila.proveedor_id) : undefined) ?? null,
          },
          orden: fila.orden_id !== null && fila.orden_numero !== null ? { id: fila.orden_id, numero: fila.orden_numero } : null,
          total: fila.total,
          totalEsperado: fila.total_esperado,
          diferencia: fila.diferencia,
          tienePdf: fila.archivo_pdf_id !== null,
        })),
        /** Correos del buzón de los que no salió una factura limpia. */
        correosConProblema: correos.map((correo) => ({
          id: correo.id,
          remitente: correo.remitente,
          asunto: correo.asunto,
          recibidoEn: correo.recibido_en,
          /** `true` = de ese correo sí salió alguna factura (o ya estaba cargada). */
          procesado: correo.procesado,
          problema: correo.error,
        })),
        buzon: {
          direccion: buzon.direccion,
          revisionAutomaticaMinutos,
          /** Desde que arrancó la API; `null` si todavía no se revisa. */
          ultimaRevision: estadoDelBuzon.ultimaRevision,
          ultimoError: estadoDelBuzon.ultimoError,
        },
        limites: { archivoMaxMb: env.ARCHIVO_MAX_MB },
        puedeSubir,
        puedeRevisarBuzon: puedeSubir,
      }
    },

    obtener,

    xmlDe: (id: number) => archivoDe(id, 'xml'),
    pdfDe: (id: number) => archivoDe(id, 'pdf'),

    /**
     * Revisa el buzón de facturas (PLAN 9.1–9.2). Lo llama el servidor cada N minutos y
     * también Contabilidad desde la app. Dos revisiones a la vez comparten el resultado.
     */
    revisarBuzon(): Promise<ResumenDeRevision> {
      revisionEnCurso ??= recorrerBuzon().finally(() => {
        revisionEnCurso = null
      })
      return revisionEnCurso
    },

    /** Carga manual del XML y el PDF de una factura (PLAN 9.7); sigue el mismo camino que las del correo. */
    async subir(usuario: UsuarioSesion, archivos: { xml: Buffer | null; pdf: Buffer | null }) {
      const { xml, pdf } = archivos
      if (xml === null || xml.length === 0) throw datosInvalidos({ xml: 'Adjunta el XML de la factura' })
      if (pdf !== null && !esPdf(pdf)) throw datosInvalidos({ pdf: 'El archivo del PDF no es un PDF' })

      try {
        const { id } = await db.transaction().execute((trx) =>
          registrar(trx, { xml, pdf, origen: 'MANUAL', correoEntranteId: null, asunto: null, usuarioId: usuario.id }),
        )
        return await obtener(usuario, id)
      } catch (error) {
        if (error instanceof ErrorDeFactura) throw datosInvalidos({ xml: error.message })
        if (error instanceof FacturaRepetida) {
          throw conflicto(`La factura ${error.numeroFactura} ya está cargada.`, { xml: 'Esta factura ya está cargada' })
        }
        throw error
      }
    },

    /** Contabilidad asigna a mano la orden de una factura que quedó sin asociar (PLAN 9.5). */
    async asignarOrden(usuario: UsuarioSesion, id: number, ordenId: number) {
      await db.transaction().execute(async (trx) => {
        const fila = await repo.bloquearFactura(trx, id)
        if (!fila) throw noEncontrado(factura)
        if (fila.estado !== 'SIN_ASOCIAR') throw conflicto('Esta factura ya está asociada a una orden')

        const orden = await repo.ordenPorId(trx, ordenId)
        if (!orden) throw datosInvalidos({ ordenId: 'Elige una orden de la lista' })
        const destino = await pedidoEn(trx, ordenId, fila.proveedor_ruc)
        if (!destino) throw datosInvalidos({ ordenId: `A ese proveedor no se le pidió nada en la orden ${orden.numero}` })

        const detalles = await repo.leerDetalles(trx, id)
        const conciliacion = conciliar(destino.pedido, detalles, fila.total, destino.orden.ivaPorcentaje)
        await repo.asociarFactura(trx, id, {
          orden_id: ordenId,
          proveedor_id: destino.pedido.proveedor.id,
          fuente_n_orden: 'MANUAL',
          total_esperado: conciliacion.totalEsperado,
          diferencia: conciliacion.diferencia,
          detalles: detalles.map((detalle, indice) => ({
            id: detalle.id,
            producto_id: conciliacion.porLinea[indice]?.productoId ?? null,
            costo_esperado: conciliacion.porLinea[indice]?.costoEsperado ?? null,
            diferencia: conciliacion.porLinea[indice]?.diferencia ?? null,
          })),
        })
        await registrarAuditoria(trx, {
          usuarioId: usuario.id,
          entidad: 'facturas_proveedor',
          entidadId: id,
          accion: 'ASIGNAR_ORDEN',
          antes: { estado: fila.estado, ordenId: null },
          despues: {
            estado: 'ASOCIADA',
            ordenId,
            numeroOrden: orden.numero,
            totalEsperado: conciliacion.totalEsperado,
            diferencia: conciliacion.diferencia,
          },
        })
      })
      return obtener(usuario, id)
    },

    /**
     * Contabilidad marca la factura CONFORME u OBSERVADA (PLAN 9.8). El sistema muestra las
     * diferencias, pero la decisión es suya; dejarla conforme con diferencias exige explicarlo.
     */
    async revisar(usuario: UsuarioSesion, id: number, { decision, observacion }: DatosRevision) {
      await db.transaction().execute(async (trx) => {
        const fila = await repo.bloquearFactura(trx, id)
        if (!fila) throw noEncontrado(factura)
        if (fila.estado === 'SIN_ASOCIAR' || fila.orden_id === null) {
          throw conflicto('Primero hay que asignar la orden de pedido de esta factura')
        }
        if (fila.estado === 'CONFORME') throw conflicto('Esta factura ya está marcada como conforme')
        if (fila.estado === 'OBSERVADA' && decision === 'OBSERVADA') {
          throw conflicto('Esta factura ya está observada. Cuando se resuelva, márcala conforme.')
        }

        const destino = await pedidoEn(trx, fila.orden_id, fila.proveedor_ruc)
        if (!destino) throw conflicto('La orden de esta factura ya no tiene productos de ese proveedor')
        const conciliacion = conciliar(destino.pedido, await repo.leerDetalles(trx, id), fila.total, destino.orden.ivaPorcentaje)

        if (decision === 'OBSERVADA' && observacion === null) {
          throw datosInvalidos({ observacion: 'Explica qué se observa en la factura' })
        }
        if (decision === 'CONFORME' && conciliacion.requiereObservacion && observacion === null) {
          throw datosInvalidos({ observacion: 'La factura no coincide con lo acordado: explica por qué queda conforme' })
        }

        await repo.guardarRevision(trx, id, { estado: decision, revisado_por: usuario.id, observacion })
        await registrarAuditoria(trx, {
          usuarioId: usuario.id,
          entidad: 'facturas_proveedor',
          entidadId: id,
          accion: 'REVISAR',
          antes: { estado: fila.estado, observacion: fila.observacion },
          despues: {
            estado: decision,
            observacion,
            totalEsperado: conciliacion.totalEsperado,
            totalFacturado: conciliacion.totalFacturado,
            diferencia: conciliacion.diferencia,
            productosConDiferencia: conciliacion.productosConDiferencia,
          },
        })
      })
      return obtener(usuario, id)
    },

    /**
     * Las facturas que se esperan de una orden: una por cada proveedor (D26), con las que
     * ya llegaron. Es el bloque "Facturas de proveedor" de la orden.
     */
    async deOrden(usuario: UsuarioSesion, ordenId: number) {
      if (!(await obtenerOrden(db, alcanceDeOrdenes(usuario), ordenId))) throw noEncontrado('la orden de pedido')
      const orden = await leerOrden(db, ordenId)
      if (!orden) throw noEncontrado('la orden de pedido')
      const facturas = await repo.facturasDeOrden(db, ordenId)

      return pedidosPorProveedor(orden).map((pedido) => ({
        proveedor: { id: pedido.proveedor.id, ruc: pedido.proveedor.ruc, nombre: pedido.proveedor.nombre },
        /** Σ costo acordado × cantidad, con IVA: lo que se espera que facture. */
        totalEsperado: pedido.total,
        facturas: facturas
          .filter((fila) => fila.proveedor_ruc === pedido.proveedor.ruc)
          .map((fila) => ({
            id: fila.id,
            numeroFactura: fila.numero_factura,
            fechaEmision: fila.fecha_emision,
            estado: fila.estado,
            total: fila.total,
            diferencia: fila.diferencia,
          })),
      }))
    },
  }
}

export type ServicioFacturas = ReturnType<typeof crearServicioFacturas>
