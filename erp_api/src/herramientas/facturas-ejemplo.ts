import { mkdir, writeFile } from 'node:fs/promises'
import path from 'node:path'
import { createTransport } from 'nodemailer'
import { aCentavos, aTexto } from '../comun/dinero.ts'
import { env } from '../config/env.ts'
import { crearDb, crearPool } from '../db/conexion.ts'
import { leerOrden } from '../modules/documentos/documentos.repository.ts'
import { pedidosPorProveedor } from '../modules/documentos/pedidos-proveedor.ts'
import { facturaDeEjemplo } from '../modules/facturas-proveedor/ejemplo.ts'

/**
 * Facturas de proveedor de EJEMPLO para una orden (PLAN 9.10): arma el XML y el PDF
 * ficticios de cada proveedor de la orden y los envía por correo al buzón de facturas
 * (GreenMail), como lo haría el proveedor. Solo para desarrollo y demostraciones.
 *
 *   pnpm facturas:ejemplo                      → la última orden, facturas correctas
 *   pnpm facturas:ejemplo OP-2026-000003       → esa orden
 *   pnpm facturas:ejemplo --caso=diferencia    → el primer proveedor cobra de más
 *   pnpm facturas:ejemplo --caso=sin-orden     → sin N.º de orden (queda sin asociar)
 *   pnpm facturas:ejemplo --caso=pdf           → el N.º de orden solo está en el PDF
 *   pnpm facturas:ejemplo --carpeta=ejemplos   → además guarda los archivos (para subirlos a mano)
 *   pnpm facturas:ejemplo --no-enviar --carpeta=ejemplos → solo los guarda
 */

const CASOS = ['correcta', 'diferencia', 'sin-orden', 'pdf'] as const
type Caso = (typeof CASOS)[number]

function leerArgumentos() {
  const argumentos = process.argv.slice(2)
  const opcion = (nombre: string) => argumentos.find((a) => a.startsWith(`--${nombre}=`))?.split('=').slice(1).join('=')
  const caso = (opcion('caso') ?? 'correcta') as Caso
  if (!CASOS.includes(caso)) throw new Error(`Caso no válido: ${caso}. Usa uno de: ${CASOS.join(', ')}`)
  return {
    numero: argumentos.find((a) => /^OP-\d{4}-\d{6}$/i.test(a))?.toUpperCase(),
    caso,
    carpeta: opcion('carpeta'),
    enviar: !argumentos.includes('--no-enviar'),
  }
}

async function principal(): Promise<void> {
  if (env.NODE_ENV === 'production') throw new Error('Las facturas de ejemplo no se generan en producción')
  const { numero, caso, carpeta, enviar } = leerArgumentos()

  const db = crearDb(crearPool())
  try {
    let consulta = db.selectFrom('erp.ordenes_pedido').select(['id', 'numero'])
    consulta = numero ? consulta.where('numero', '=', numero) : consulta.orderBy('id', 'desc')
    const fila = await consulta.executeTakeFirst()
    if (!fila) throw new Error(numero ? `No existe la orden ${numero}` : 'Todavía no hay órdenes de pedido: aprueba una cotización primero')
    const orden = await leerOrden(db, fila.id)
    if (!orden) throw new Error(`No se pudo leer la orden ${fila.numero}`)

    const smtp = enviar ? createTransport({ host: env.SMTP_HOST, port: env.SMTP_PORT, secure: env.SMTP_SEGURO === 'true' }) : null
    // El secuencial sale de la hora: cada ejecución da facturas nuevas (otra clave de acceso).
    const base = Math.floor(Date.now() / 1000) % 900_000_000
    const pedidos = pedidosPorProveedor(orden)
    console.log(`Orden ${orden.numero}: ${pedidos.length} proveedor(es). Caso: ${caso}.`)

    for (const [indice, pedido] of pedidos.entries()) {
      // La diferencia se simula solo en el primer proveedor: su primer producto llega 1.00 más caro.
      const conDiferencia = caso === 'diferencia' && indice === 0
      const factura = await facturaDeEjemplo({
        proveedor: { ruc: pedido.proveedor.ruc, nombre: pedido.proveedor.nombre },
        lineas: pedido.lineas.map((linea, posicion) => ({
          sku: linea.sku,
          nombre: linea.nombre,
          cantidad: linea.cantidad,
          precioConIva: conDiferencia && posicion === 0 ? aTexto(aCentavos(linea.costoUnitario) + 100n) : linea.costoUnitario,
        })),
        secuencial: base + indice,
        fecha: new Date(),
        ivaPorcentaje: orden.ivaPorcentaje,
        ordenEnInfoAdicional: caso === 'correcta' || caso === 'diferencia' ? orden.numero : null,
        ordenEnPdf: caso === 'pdf' ? orden.numero : null,
        autorizada: indice % 2 === 1,
      })

      if (carpeta) {
        const destino = path.resolve(carpeta)
        await mkdir(destino, { recursive: true })
        await writeFile(path.join(destino, `${factura.nombreBase}.xml`), factura.xml)
        await writeFile(path.join(destino, `${factura.nombreBase}.pdf`), factura.pdf)
      }
      if (smtp) {
        await smtp.sendMail({
          from: `${pedido.proveedor.nombre} <${pedido.proveedor.email}>`,
          to: env.IMAP_USER,
          subject: `Factura ${factura.numeroFactura}`,
          text: 'Adjuntamos la factura electrónica (XML y PDF). Documento de ejemplo, sin validez tributaria.',
          attachments: [
            { filename: `${factura.nombreBase}.xml`, content: factura.xml, contentType: 'text/xml' },
            { filename: `${factura.nombreBase}.pdf`, content: factura.pdf, contentType: 'application/pdf' },
          ],
        })
      }
      console.log(
        `  ${pedido.proveedor.nombre}: factura ${factura.numeroFactura} por ${factura.total}` +
          (conDiferencia ? ` (lo acordado es ${pedido.total})` : '') +
          (smtp ? ` → enviada a ${env.IMAP_USER}` : '') +
          (carpeta ? ` → guardada en ${path.resolve(carpeta)}` : ''),
      )
    }
    smtp?.close()
    if (enviar) console.log('Listo. En la aplicación: Facturas de proveedor → "Revisar el buzón ahora".')
  } finally {
    await db.destroy()
  }
}

principal().catch((error: unknown) => {
  console.error(error instanceof Error ? error.message : error)
  process.exitCode = 1
})
