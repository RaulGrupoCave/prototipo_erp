import Fastify, { type FastifyInstance } from 'fastify'
import { sql } from 'kysely'
import type { Db } from './db/conexion.ts'

export interface Dependencias {
  db: Db
}

/** Construye la aplicación (sin abrir el puerto) para poder probarla. */
export function crearApp({ db }: Dependencias): FastifyInstance {
  const app = Fastify({ logger: false })

  // Verificación de vida: la API responde y llega a la base de datos.
  app.get('/api/salud', async (_peticion, respuesta) => {
    try {
      await sql`SELECT 1`.execute(db)
      return { estado: 'ok', baseDeDatos: 'ok' }
    } catch {
      return respuesta.code(503).send({ estado: 'error', baseDeDatos: 'sin conexión' })
    }
  })

  return app
}
