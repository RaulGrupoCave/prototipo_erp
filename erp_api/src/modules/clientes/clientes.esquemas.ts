import { z } from 'zod'
import { tipoDeIdentificacion } from '../../comun/identificacion.ts'

/** Cédula (10 dígitos) o RUC (13) con dígito verificador válido (PLAN 4.1). */
export const identificacion = z
  .string('Ingresa la cédula o el RUC')
  .trim()
  .regex(/^(\d{10}|\d{13})$/, 'Deben ser 10 dígitos (cédula) o 13 (RUC)')
  .refine((valor) => tipoDeIdentificacion(valor) !== null, 'No es una cédula ni un RUC válido')

export const esquemaIdentificacion = z.object({ identificacion })

/** Texto opcional: vacío o ausente se guarda como `null`. */
const opcional = (maximo: number) =>
  z
    .string()
    .trim()
    .max(maximo, `Máximo ${maximo} caracteres`)
    .nullish()
    .transform((valor) => (valor ? valor : null))

/** Datos del cliente que el vendedor escribe o corrige en la cotización (D8). */
export const esquemaDatosCliente = z.object(
  {
    identificacion,
    razonSocial: z
      .string('Ingresa el nombre o la razón social')
      .trim()
      .min(1, 'Ingresa el nombre o la razón social')
      .max(200, 'Máximo 200 caracteres'),
    /** Persona de contacto; se propone el representante legal que informa el SRI. */
    contacto: opcional(200),
    direccion: opcional(300),
    ciudad: opcional(100),
    // Obligatorio: ahí se envía la orden de pedido, y el SRI casi nunca lo trae (D8).
    email: z
      .string('Ingresa el correo del cliente')
      .trim()
      .toLowerCase()
      .min(1, 'Ingresa el correo del cliente')
      .max(254, 'Correo demasiado largo')
      .pipe(z.email('Correo no válido')),
    // Obligatorio para guardar la cotización, igual que el correo; el SRI tampoco lo trae.
    telefono: z
      .string('Ingresa el teléfono del cliente')
      .trim()
      .min(1, 'Ingresa el teléfono del cliente')
      .max(30, 'Máximo 30 caracteres')
      .refine((valor) => valor.replace(/\D/g, '').length >= 7, 'Teléfono no válido: escribe al menos 7 dígitos'),
  },
  'Ingresa los datos del cliente',
)

export type DatosCliente = z.infer<typeof esquemaDatosCliente>

/**
 * Lo que Contabilidad revisa y corrige al registrar al cliente (PLAN 6.2). La
 * identificación no se cambia: es la que identifica al cliente y ya salió en la orden. El
 * teléfono es opcional: una orden anterior a que fuera obligatorio puede no tenerlo.
 */
export const esquemaDatosRegistroCliente = esquemaDatosCliente
  .omit({ identificacion: true })
  .extend({ telefono: opcional(30) })

export type DatosRegistroCliente = z.infer<typeof esquemaDatosRegistroCliente>
