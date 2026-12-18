/** Error devuelto por la API: `{ error: { codigo, mensaje, campos? } }`. */
export class ErrorApi extends Error {
  /** Código HTTP; 0 si no hubo respuesta (sin conexión). */
  readonly estado: number
  readonly codigo: string
  /** Mensajes por campo cuando la API rechaza los datos de un formulario. */
  readonly campos: Record<string, string>

  constructor(estado: number, codigo: string, mensaje: string, campos: Record<string, string> = {}) {
    super(mensaje)
    this.name = 'ErrorApi'
    this.estado = estado
    this.codigo = codigo
    this.campos = campos
  }
}

interface Eventos {
  /** La sesión terminó y no se pudo renovar: hay que volver al login. */
  sesionPerdida: () => void
  /** La API negó un permiso: puede que los roles del usuario hayan cambiado. */
  permisoNegado: () => void
}

let eventos: Eventos = { sesionPerdida: () => {}, permisoNegado: () => {} }

export function escucharEventosDeApi(nuevos: Eventos): void {
  eventos = nuevos
}

async function aError(respuesta: Response): Promise<ErrorApi> {
  try {
    const cuerpo = (await respuesta.json()) as {
      error?: { codigo?: string; mensaje?: string; campos?: Record<string, string> }
    }
    if (cuerpo.error?.mensaje) {
      return new ErrorApi(respuesta.status, cuerpo.error.codigo ?? 'ERROR', cuerpo.error.mensaje, cuerpo.error.campos)
    }
  } catch {
    // La respuesta no era JSON (p. ej. la API está caída y contesta el proxy).
  }
  return new ErrorApi(respuesta.status, 'ERROR', 'El servidor no pudo responder. Intenta de nuevo.')
}

// Una sola renovación a la vez: si varias peticiones reciben 401 juntas, comparten el resultado.
let renovacion: Promise<boolean> | null = null

function renovarSesion(): Promise<boolean> {
  renovacion ??= fetch('/api/auth/refresh', { method: 'POST', credentials: 'same-origin' })
    .then(
      (respuesta) => respuesta.ok,
      () => false,
    )
    .finally(() => {
      renovacion = null
    })
  return renovacion
}

interface Opciones {
  metodo?: 'GET' | 'POST' | 'PUT'
  cuerpo?: unknown
  /** `false` en el login: ahí un 401 significa "credenciales incorrectas", no "sesión vencida". */
  renovar?: boolean
}

/**
 * Llama a la API (`/api` + ruta). La sesión viaja en cookies httpOnly que el navegador
 * envía solo; el JavaScript nunca ve los tokens. Si el acceso venció, lo renueva una
 * vez con el refresh token y repite la petición sin que el usuario lo note.
 */
export async function api<T>(ruta: string, { metodo = 'GET', cuerpo, renovar = true }: Opciones = {}): Promise<T> {
  const pedir = () =>
    fetch(`/api${ruta}`, {
      method: metodo,
      credentials: 'same-origin',
      ...(cuerpo === undefined
        ? {}
        : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }),
    })

  let respuesta: Response
  try {
    respuesta = await pedir()
    if (respuesta.status === 401 && renovar) {
      if (await renovarSesion()) respuesta = await pedir()
      if (respuesta.status === 401) eventos.sesionPerdida()
    }
  } catch {
    throw new ErrorApi(0, 'SIN_CONEXION', 'No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.')
  }

  if (respuesta.status === 403) eventos.permisoNegado()
  if (!respuesta.ok) throw await aError(respuesta)
  if (respuesta.status === 204) return undefined as T
  return (await respuesta.json()) as T
}

/** Mensaje para mostrar al usuario a partir de cualquier error. */
export function mensajeDe(error: unknown): string {
  return error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado. Intenta de nuevo.'
}

export function camposDe(error: unknown): Record<string, string> {
  return error instanceof ErrorApi ? error.campos : {}
}
