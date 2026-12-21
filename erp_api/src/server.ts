import { crearApp } from './app.ts'
import { env } from './config/env.ts'
import { crearDb, crearPool } from './db/conexion.ts'

const db = crearDb(crearPool())
// Solo el servidor reintenta la cola de correos y revisa el buzón de facturas por su cuenta (las pruebas no).
const app = crearApp({
  db,
  reintentarCorreosCada: env.CORREO_REINTENTO_SEGUNDOS,
  ...(env.FACTURAS_REVISION_MINUTOS > 0 ? { revisarBuzonCada: env.FACTURAS_REVISION_MINUTOS * 60 } : {}),
})

async function cerrar() {
  await app.close()
  await db.destroy()
}
process.once('SIGINT', () => void cerrar())
process.once('SIGTERM', () => void cerrar())

try {
  const direccion = await app.listen({ host: env.API_HOST, port: env.API_PORT })
  console.log(`API del ERP escuchando en ${direccion}`)
} catch (error) {
  console.error(error)
  await db.destroy()
  process.exitCode = 1
}
