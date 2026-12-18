import { existsSync } from 'node:fs'
import path from 'node:path'
import { z } from 'zod'

/** Raíz del paquete `erp_api/`. */
export const RAIZ_API = path.resolve(import.meta.dirname, '../..')
/** Raíz del repositorio (donde viven `.env` y `docker-compose.yml`). */
export const RAIZ_REPO = path.resolve(RAIZ_API, '..')

// El .env es único y está en la raíz del repositorio. Las variables que ya
// existen en el entorno tienen prioridad (así las pruebas pueden cambiarlas).
const archivoEnv = path.join(RAIZ_REPO, '.env')
if (existsSync(archivoEnv)) process.loadEnvFile(archivoEnv)

/** En `.env`, una variable vacía (`CLAVE=`) significa "usar el valor por defecto". */
const vacioComoAusente = (valor: unknown) => (valor === '' ? undefined : valor)

const texto = (porDefecto: string) => z.preprocess(vacioComoAusente, z.string().default(porDefecto))
const puerto = (porDefecto: number) =>
  z.preprocess(vacioComoAusente, z.coerce.number().int().min(1).max(65535).default(porDefecto))

const esquema = z.object({
  NODE_ENV: z.preprocess(
    vacioComoAusente,
    z.enum(['development', 'test', 'production']).default('development'),
  ),
  API_HOST: texto('127.0.0.1'),
  API_PORT: puerto(3001),

  DB_HOST: texto('localhost'),
  DB_PORT: puerto(5433),
  DB_NAME: texto('positronics_erp'),
  DB_USER: texto('positronics'),
  DB_PASSWORD: z.string().min(1, 'DB_PASSWORD es obligatoria (defínela en el archivo .env)'),

  SMTP_HOST: texto('localhost'),
  SMTP_PORT: puerto(3025),
  IMAP_HOST: texto('localhost'),
  IMAP_PORT: puerto(3143),

  SEED_PASSWORD_USUARIOS: z.preprocess(vacioComoAusente, z.string().min(8).optional()),
})

export type Env = z.infer<typeof esquema>

function cargarEnv(): Env {
  const resultado = esquema.safeParse(process.env)
  if (!resultado.success) {
    // Solo se informa QUÉ variable falla; nunca se imprime su valor.
    const detalle = resultado.error.issues
      .map((issue) => `  - ${issue.path.join('.')}: ${issue.message}`)
      .join('\n')
    throw new Error(
      `Configuración inválida. Revisa el archivo .env (ver .env.example):\n${detalle}`,
    )
  }
  return resultado.data
}

export const env = cargarEnv()
