import type { AdaptadorSri, DatosSri } from './sri.adaptador.ts'

/**
 * SRI de ejemplo: responde sin salir a internet. Todos los contribuyentes son FICTICIOS
 * (PLAN §8), con dígito verificador válido. Incluye a los clientes del seed y a dos
 * contribuyentes que todavía no son clientes, para probar el alta desde una cotización.
 * Como el servicio real, casi nunca trae correo.
 */
const CONTRIBUYENTES: Omit<DatosSri, 'respuesta'>[] = [
  {
    tipoIdentificacion: 'RUC',
    identificacion: '1799900056001',
    razonSocial: 'Comercial Los Andes S.A. (ejemplo)',
    direccion: 'Av. Inventada 100 y Calle Uno',
    ciudad: 'Quito',
    email: null,
    representanteLegal: 'Andrade Luna Carla Sofía (ejemplo)',
  },
  {
    tipoIdentificacion: 'RUC',
    identificacion: '1710000041001',
    razonSocial: 'Mendoza Ríos Juan Carlos (ejemplo)',
    direccion: 'Calle Imaginaria 22-10',
    ciudad: 'Quito',
    email: null,
    representanteLegal: null,
  },
  {
    tipoIdentificacion: 'CEDULA',
    identificacion: '0910000025',
    razonSocial: 'Paredes Vera María Fernanda (ejemplo)',
    direccion: 'Cdla. Supuesta Mz. 4 V. 12',
    ciudad: 'Guayaquil',
    email: null,
    representanteLegal: null,
  },
  // Todavía no son clientes del ERP:
  {
    tipoIdentificacion: 'RUC',
    identificacion: '1799900064001',
    razonSocial: 'Tecnología del Valle Cía. Ltda. (ejemplo)',
    direccion: 'Av. Ficticia 245 y Pasaje B',
    ciudad: 'Sangolquí',
    email: null,
    representanteLegal: 'Valle Torres Diego Andrés (ejemplo)',
  },
  {
    // El único que trae correo: permite probar que se autocompleta cuando existe.
    tipoIdentificacion: 'RUC',
    identificacion: '1710000058001',
    razonSocial: 'Salazar Mora Ana Lucía (ejemplo)',
    direccion: 'Calle de Muestra 8-15',
    ciudad: 'Cuenca',
    email: 'asalazar@contribuyente.test',
    representanteLegal: null,
  },
]

export function crearSriMock(): AdaptadorSri {
  return {
    async consultar(identificacion) {
      const datos = CONTRIBUYENTES.find((c) => c.identificacion === identificacion)
      if (!datos) return null
      return { ...datos, respuesta: { origen: 'mock', ...datos } }
    },
  }
}
