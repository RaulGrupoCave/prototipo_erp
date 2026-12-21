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

const entero = (porDefecto: number, minimo: number, maximo: number) =>
  z.preprocess(vacioComoAusente, z.coerce.number().int().min(minimo).max(maximo).default(porDefecto))

const esquema = z
  .object({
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

    // ── Correo saliente (Fase 5) ──
    /** Usuario y contraseña del servidor SMTP. GreenMail no los pide; un servidor real sí. */
    SMTP_USER: z.preprocess(vacioComoAusente, z.string().optional()),
    SMTP_PASSWORD: z.preprocess(vacioComoAusente, z.string().optional()),
    /** `true` = conexión cifrada desde el inicio (puerto 465). Con otros puertos se usa STARTTLS si el servidor lo ofrece. */
    SMTP_SEGURO: z.preprocess(vacioComoAusente, z.enum(['true', 'false']).default('false')),
    /** Remitente de los correos que envía el ERP. */
    CORREO_REMITENTE: texto('Positronics ERP <no-responder@positronics.test>'),
    /** Intentos automáticos por correo; después queda en ERROR hasta que alguien lo reenvíe. */
    CORREO_MAX_INTENTOS: entero(3, 1, 20),
    /** Cada cuántos segundos la cola reintenta los correos que no salieron. */
    CORREO_REINTENTO_SEGUNDOS: entero(60, 5, 86_400),
    /** Segundos que se espera al servidor SMTP antes de dar el envío por fallido. */
    CORREO_TIMEOUT_SEGUNDOS: entero(10, 1, 120),

    // ── Correo entrante: buzón de facturas de proveedor (Fase 9) ──
    /** Usuario (dirección) del buzón al que los proveedores envían sus facturas. */
    IMAP_USER: texto('facturas@positronics.test'),
    /** Contraseña del buzón. GreenMail acepta cualquiera; un servidor real exige la suya. */
    IMAP_PASSWORD: z.preprocess(vacioComoAusente, z.string().optional()),
    /** `true` = conexión cifrada desde el inicio (puerto 993). */
    IMAP_SEGURO: z.preprocess(vacioComoAusente, z.enum(['true', 'false']).default('false')),
    /** Carpeta del buzón que se revisa. */
    FACTURAS_BUZON: texto('INBOX'),
    /** Cada cuántos minutos se revisa el buzón. `0` = solo cuando alguien lo pide desde la app. */
    FACTURAS_REVISION_MINUTOS: entero(5, 0, 1440),
    /** Se revisan los correos recibidos en estos últimos días. */
    FACTURAS_DIAS_ATRAS: entero(30, 1, 365),

    // ── Archivos (Fase 5) ──
    /** Carpeta donde se guardan los PDF y archivos subidos; relativa a `erp_api/` si no es absoluta. */
    ALMACENAMIENTO_DIR: texto('almacenamiento'),
    /** Tamaño máximo, en MB, de un archivo subido (comprobantes de pago, Fase 7). */
    ARCHIVO_MAX_MB: entero(5, 1, 25),

    // ── Autenticación (Fase 3) ──
    /** Secreto con el que se firman los JWT de acceso. Obligatorio en producción. */
    JWT_SECRET: z.preprocess(
      vacioComoAusente,
      z.string().min(32, 'JWT_SECRET debe tener al menos 32 caracteres').optional(),
    ),
    /** Vida del JWT de acceso, en minutos (corta: se renueva solo con el refresh token). */
    AUTH_ACCESO_MINUTOS: entero(15, 1, 120),
    /** Vida máxima de una sesión, en horas; después hay que volver a iniciar sesión. */
    AUTH_SESION_HORAS: entero(12, 1, 720),
    /** Intentos fallidos consecutivos que bloquean al usuario. */
    AUTH_MAX_INTENTOS: entero(5, 1, 20),

    // ── Consulta de RUC al SRI (Fase 4) ──
    /** `mock` responde con datos de ejemplo; `real` llama al servicio público del SRI. */
    SRI_MODO: z.preprocess(vacioComoAusente, z.enum(['mock', 'real']).default('mock')),
    /** Dirección base del servicio del SRI (solo con `SRI_MODO=real`). */
    SRI_URL_BASE: texto('https://srienlinea.sri.gob.ec/sri-catastro-sujeto-servicio-internet/rest'),
    /** Segundos que se espera la respuesta del SRI antes de darlo por no disponible. */
    SRI_TIMEOUT_SEGUNDOS: entero(8, 1, 60),
    /** Minutos que se recuerda una respuesta del SRI para no repetir la consulta. */
    SRI_CACHE_MINUTOS: entero(1440, 0, 43_200),

    SEED_PASSWORD_USUARIOS: z.preprocess(vacioComoAusente, z.string().min(8).optional()),
  })
  .superRefine((valores, contexto) => {
    if (valores.NODE_ENV === 'production' && !valores.JWT_SECRET) {
      contexto.addIssue({ code: 'custom', path: ['JWT_SECRET'], message: 'JWT_SECRET es obligatoria en producción' })
    }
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
