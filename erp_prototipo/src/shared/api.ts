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
  /** Se envía como JSON; un `FormData` (formulario con archivo) viaja tal cual. */
  cuerpo?: unknown
  /** `false` en el login: ahí un 401 significa "credenciales incorrectas", no "sesión vencida". */
  renovar?: boolean
}

/**
 * Petición a la API (`/api` + ruta) con la sesión del navegador. La sesión viaja en cookies
 * httpOnly que el navegador envía solo; el JavaScript nunca ve los tokens. Si el acceso
 * venció, lo renueva una vez con el refresh token y repite la petición sin que el usuario
 * lo note. Devuelve la respuesta solo si fue correcta; si no, lanza un `ErrorApi`.
 */
async function pedir(ruta: string, { metodo = 'GET', cuerpo, renovar = true }: Opciones = {}): Promise<Response> {
  const enviar = () =>
    fetch(`/api${ruta}`, {
      method: metodo,
      credentials: 'same-origin',
      ...(cuerpo === undefined
        ? {}
        : cuerpo instanceof FormData
          ? // El navegador pone el `Content-Type` con el separador del formulario.
            { body: cuerpo }
          : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(cuerpo) }),
    })

  let respuesta: Response
  try {
    respuesta = await enviar()
    if (respuesta.status === 401 && renovar) {
      if (await renovarSesion()) respuesta = await enviar()
      if (respuesta.status === 401) eventos.sesionPerdida()
    }
  } catch {
    throw new ErrorApi(0, 'SIN_CONEXION', 'No se pudo conectar con el servidor. Revisa tu conexión e intenta de nuevo.')
  }

  if (respuesta.status === 403) eventos.permisoNegado()
  if (!respuesta.ok) throw await aError(respuesta)
  return respuesta
}

/** Llama a la API y devuelve su respuesta JSON. */
export async function api<T>(ruta: string, opciones: Opciones = {}): Promise<T> {
  const respuesta = await pedir(ruta, opciones)
  if (respuesta.status === 204) return undefined as T
  return (await respuesta.json()) as T
}

/**
 * Descarga un archivo de la API (p. ej. el PDF de una orden) con la sesión del usuario
 * y lo guarda con el nombre que indica el servidor.
 */
export async function descargar(ruta: string): Promise<void> {
  const respuesta = await pedir(ruta)
  const nombre = /filename="([^"]+)"/.exec(respuesta.headers.get('Content-Disposition') ?? '')?.[1] ?? 'documento.pdf'
  const direccion = URL.createObjectURL(await respuesta.blob())

  const enlace = document.createElement('a')
  enlace.href = direccion
  enlace.download = nombre
  document.body.append(enlace)
  enlace.click()
  enlace.remove()
  // El navegador ya tomó el archivo; se libera la memoria un poco después.
  window.setTimeout(() => URL.revokeObjectURL(direccion), 60_000)
}

/** Trae un archivo de la API (con la sesión del usuario) para mostrarlo en pantalla, p. ej. el PDF de una factura. */
export async function obtenerArchivo(ruta: string): Promise<Blob> {
  return (await pedir(ruta)).blob()
}

/** Mensaje para mostrar al usuario a partir de cualquier error. */
export function mensajeDe(error: unknown): string {
  return error instanceof ErrorApi ? error.message : 'Ocurrió un error inesperado. Intenta de nuevo.'
}

export function camposDe(error: unknown): Record<string, string> {
  return error instanceof ErrorApi ? error.campos : {}
}
