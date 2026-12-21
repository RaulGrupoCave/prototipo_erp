import { z } from 'zod'
import { CONTRASENA_MAX, CONTRASENA_MIN } from '../auth/contrasenas.ts'
import { CODIGOS_ROL } from '../auth/permisos.ts'

const username = z
  .string('Ingresa el usuario')
  .trim()
  .toLowerCase()
  .regex(
    /^[a-z0-9][a-z0-9._-]{2,29}$/,
    'De 3 a 30 caracteres: letras minúsculas, números, punto, guion o guion bajo',
  )

const nombre = z
  .string('Ingresa el nombre')
  .trim()
  .min(1, 'Ingresa el nombre')
  .max(120, 'Máximo 120 caracteres')

// Obligatorio: es a donde llegan los avisos (p. ej. al encargado de bodega, D13).
const email = z
  .string('Ingresa el correo')
  .trim()
  .toLowerCase()
  .min(1, 'Ingresa el correo')
  .max(254, 'Correo demasiado largo')
  .pipe(z.email('Correo no válido'))

// Opcional: sale en la proforma de las cotizaciones que haga este usuario.
const telefono = z
  .string()
  .trim()
  .max(30, 'Máximo 30 caracteres')
  .nullish()
  .transform((valor) => (valor ? valor : null))

const password = z
  .string('Ingresa una contraseña')
  .min(CONTRASENA_MIN, `Mínimo ${CONTRASENA_MIN} caracteres`)
  .max(CONTRASENA_MAX, `Máximo ${CONTRASENA_MAX} caracteres`)

// Un usuario puede tener varios roles (D20), pero al menos uno.
const roles = z
  .array(z.enum(CODIGOS_ROL, 'Rol no válido'), 'Elige al menos un rol')
  .min(1, 'Elige al menos un rol')
  .transform((lista) => [...new Set(lista)])

export const esquemaCrearUsuario = z.object({ username, nombre, email, telefono, password, roles })

/** El nombre de usuario no se cambia. La contraseña solo se envía si se quiere cambiar. */
export const esquemaEditarUsuario = z.object({
  nombre,
  email,
  telefono,
  roles,
  activo: z.boolean('Indica si el usuario está activo'),
  password: password.optional(),
})

export type DatosCrearUsuario = z.infer<typeof esquemaCrearUsuario>
export type DatosEditarUsuario = z.infer<typeof esquemaEditarUsuario>
