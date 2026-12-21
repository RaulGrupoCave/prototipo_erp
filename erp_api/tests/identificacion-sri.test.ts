import { afterEach, describe, expect, it, vi } from 'vitest'
import { ErrorApp } from '../src/comun/errores.ts'
import { tipoDeIdentificacion } from '../src/comun/identificacion.ts'
import { type AdaptadorSri, type DatosSri, SriNoDisponible } from '../src/modules/sri/sri.adaptador.ts'
import { crearSriMock } from '../src/modules/sri/sri.mock.ts'
import { crearSriReal, separarDireccion } from '../src/modules/sri/sri.real.ts'
import { crearServicioSri } from '../src/modules/sri/sri.service.ts'
import { CLIENTES, PROVEEDORES } from '../src/seeds/datos.ts'

describe('Validación de cédula y RUC por dígito verificador (4.1)', () => {
  it('acepta cédulas válidas y RUC de persona natural, sociedad y entidad pública', () => {
    expect(tipoDeIdentificacion('0910000025')).toBe('CEDULA')
    expect(tipoDeIdentificacion('1710000041001')).toBe('RUC') // persona natural: cédula + 001
    expect(tipoDeIdentificacion('1799900056001')).toBe('RUC') // sociedad privada (tercer dígito 9)
    expect(tipoDeIdentificacion('1760001550001')).toBe('RUC') // entidad pública (tercer dígito 6)
  })

  it('todos los RUC y cédulas de los datos de ejemplo son válidos', () => {
    for (const cliente of CLIENTES) {
      expect(tipoDeIdentificacion(cliente.identificacion), cliente.identificacion).toBe(cliente.tipo_identificacion)
    }
    for (const proveedor of PROVEEDORES) expect(tipoDeIdentificacion(proveedor.ruc), proveedor.ruc).toBe('RUC')
  })

  it('rechaza un dígito verificador incorrecto', () => {
    expect(tipoDeIdentificacion('0910000026')).toBeNull()
    expect(tipoDeIdentificacion('1710000042001')).toBeNull()
    expect(tipoDeIdentificacion('1799900057001')).toBeNull()
    expect(tipoDeIdentificacion('1760001560001')).toBeNull() // entidad pública: el verificador es el 9.º dígito
  })

  it('rechaza longitudes, provincias y formatos que no existen', () => {
    for (const invalida of [
      '',
      '123',
      '091000002', // 9 dígitos
      '09100000255', // 11 dígitos
      '09100000A5',
      '9910000025', // provincia 99
      '0010000025', // provincia 00
      '0970000025', // tercer dígito 7: no existe
      '1710000041000', // RUC sin establecimiento
      '1799900056000',
      ' 0910000025',
    ]) {
      expect(tipoDeIdentificacion(invalida), `"${invalida}"`).toBeNull()
    }
  })
})

describe('SRI de ejemplo (mock)', () => {
  it('conoce a los clientes del seed y casi nunca trae correo, como el servicio real', async () => {
    const sri = crearSriMock()
    const datos = await sri.consultar('1799900056001', 'RUC')
    expect(datos).toMatchObject({ razonSocial: 'Comercial Los Andes S.A. (ejemplo)', ciudad: 'Quito', email: null })
    expect((await sri.consultar('1710000058001', 'RUC'))?.email).toBe('asalazar@contribuyente.test')
  })

  it('devuelve null para una identificación que no conoce', async () => {
    expect(await crearSriMock().consultar('1760001550001', 'RUC')).toBeNull()
  })
})

describe('Servicio de consulta al SRI: validación, errores y caché (4.4)', () => {
  const datos: DatosSri = {
    tipoIdentificacion: 'RUC',
    identificacion: '1799900056001',
    razonSocial: 'Empresa de prueba',
    direccion: null,
    ciudad: null,
    email: null,
    representanteLegal: null,
    respuesta: null,
  }

  function conAdaptador(consultar: AdaptadorSri['consultar']) {
    let ahora = new Date('2026-12-18T12:00:00Z')
    const adaptador = { consultar: vi.fn(consultar) }
    const servicio = crearServicioSri({ adaptador, reloj: () => ahora, cacheMinutos: 60 })
    return { servicio, adaptador, avanzarMinutos: (minutos: number) => (ahora = new Date(ahora.getTime() + minutos * 60_000)) }
  }

  const codigoDe = async (promesa: Promise<unknown>) => {
    try {
      await promesa
    } catch (error) {
      if (error instanceof ErrorApp) return { estado: error.estado, codigo: error.codigo }
      throw error
    }
    throw new Error('Se esperaba un error')
  }

  it('no llama al SRI si la identificación no es válida (400)', async () => {
    const { servicio, adaptador } = conAdaptador(async () => datos)
    expect(await codigoDe(servicio.consultar('1799900057001'))).toEqual({ estado: 400, codigo: 'DATOS_INVALIDOS' })
    expect(adaptador.consultar).not.toHaveBeenCalled()
  })

  it('recuerda la respuesta: la segunda consulta no vuelve a llamar al SRI hasta que vence', async () => {
    const { servicio, adaptador, avanzarMinutos } = conAdaptador(async () => datos)
    expect(await servicio.consultar('1799900056001')).toEqual(datos)
    expect(await servicio.consultar('1799900056001')).toEqual(datos)
    expect(adaptador.consultar).toHaveBeenCalledTimes(1)
    expect(servicio.recordado('1799900056001')).toEqual(datos)

    avanzarMinutos(61)
    expect(servicio.recordado('1799900056001')).toBeNull()
    await servicio.consultar('1799900056001')
    expect(adaptador.consultar).toHaveBeenCalledTimes(2)
  })

  it('si el SRI no conoce la identificación responde 404 y también lo recuerda', async () => {
    const { servicio, adaptador } = conAdaptador(async () => null)
    expect(await codigoDe(servicio.consultar('0910000025'))).toEqual({ estado: 404, codigo: 'SRI_SIN_DATOS' })
    expect(await codigoDe(servicio.consultar('0910000025'))).toEqual({ estado: 404, codigo: 'SRI_SIN_DATOS' })
    expect(adaptador.consultar).toHaveBeenCalledTimes(1)
    expect(adaptador.consultar).toHaveBeenCalledWith('0910000025', 'CEDULA')
  })

  it('si el SRI no responde da 503 y NO lo recuerda: la siguiente consulta reintenta', async () => {
    let caido = true
    const { servicio, adaptador } = conAdaptador(async () => {
      if (caido) throw new SriNoDisponible('sin respuesta')
      return datos
    })
    expect(await codigoDe(servicio.consultar('1799900056001'))).toEqual({ estado: 503, codigo: 'SRI_NO_DISPONIBLE' })
    expect(servicio.recordado('1799900056001')).toBeNull()

    caido = false
    expect(await servicio.consultar('1799900056001')).toEqual(datos)
    expect(adaptador.consultar).toHaveBeenCalledTimes(2)
  })
})

describe('Adaptador real del SRI (con respuestas simuladas en el formato del servicio público)', () => {
  afterEach(() => vi.unstubAllGlobals())

  const json = (cuerpo: unknown, estado = 200) =>
    new Response(JSON.stringify(cuerpo), { status: estado, headers: { 'Content-Type': 'application/json' } })

  it('lee razón social y la dirección de la matriz, sin correo', async () => {
    const pedidas: string[] = []
    vi.stubGlobal('fetch', async (url: URL) => {
      pedidas.push(url.toString())
      return url.pathname.includes('ConsolidadoContribuyente')
        ? json([{ numeroRuc: '1799900056001', razonSocial: 'EMPRESA DE PRUEBA S.A.' }])
        : json([
            { numeroEstablecimiento: '002', matriz: 'NO', direccionCompleta: 'GUAYAS / GUAYAQUIL / TARQUI / OTRA 1' },
            { numeroEstablecimiento: '001', matriz: 'SI', direccionCompleta: 'PICHINCHA / QUITO / IÑAQUITO / AV. DE PRUEBA N1-23' },
          ])
    })

    const sri = crearSriReal({ urlBase: 'https://sri.invalid/rest/', timeoutMs: 1000 })
    expect(await sri.consultar('1799900056001', 'RUC')).toMatchObject({
      tipoIdentificacion: 'RUC',
      identificacion: '1799900056001',
      razonSocial: 'EMPRESA DE PRUEBA S.A.',
      ciudad: 'QUITO',
      direccion: 'AV. DE PRUEBA N1-23',
      email: null,
    })
    expect(pedidas[0]).toBe('https://sri.invalid/rest/ConsolidadoContribuyente/obtenerPorNumerosRuc?ruc=1799900056001')
  })

  it('una cédula se consulta como RUC de persona natural (cédula + 001)', async () => {
    const pedidas: string[] = []
    vi.stubGlobal('fetch', async (url: URL) => {
      pedidas.push(url.search)
      return json([])
    })
    const sri = crearSriReal({ urlBase: 'https://sri.invalid/rest', timeoutMs: 1000 })
    expect(await sri.consultar('0910000025', 'CEDULA')).toBeNull()
    expect(pedidas).toEqual(['?ruc=0910000025001'])
  })

  it('404 o lista vacía = el SRI no lo conoce; otro error o sin respuesta = no disponible', async () => {
    const sri = crearSriReal({ urlBase: 'https://sri.invalid/rest', timeoutMs: 1000 })

    vi.stubGlobal('fetch', async () => json({ mensaje: 'no existe' }, 404))
    expect(await sri.consultar('1799900056001', 'RUC')).toBeNull()

    vi.stubGlobal('fetch', async () => json({ error: 'interno' }, 500))
    await expect(sri.consultar('1799900056001', 'RUC')).rejects.toBeInstanceOf(SriNoDisponible)

    vi.stubGlobal('fetch', async () => {
      throw new TypeError('fetch failed')
    })
    await expect(sri.consultar('1799900056001', 'RUC')).rejects.toBeInstanceOf(SriNoDisponible)
  })

  it('si falla el servicio de establecimientos devuelve igual la razón social', async () => {
    vi.stubGlobal('fetch', async (url: URL) =>
      url.pathname.includes('ConsolidadoContribuyente') ? json([{ razonSocial: 'SOLO NOMBRE' }]) : json({}, 500),
    )
    const sri = crearSriReal({ urlBase: 'https://sri.invalid/rest', timeoutMs: 1000 })
    expect(await sri.consultar('1799900056001', 'RUC')).toMatchObject({ razonSocial: 'SOLO NOMBRE', direccion: null, ciudad: null })
  })

  it('separa "PROVINCIA / CANTÓN / PARROQUIA / dirección"', () => {
    expect(separarDireccion('AZUAY / CUENCA / EL SAGRARIO / CALLE LARGA 1-23 Y BORRERO')).toEqual({
      ciudad: 'CUENCA',
      direccion: 'CALLE LARGA 1-23 Y BORRERO',
    })
    // La barra sin espacios es parte de la dirección ("S/N" = sin número), no un separador.
    expect(separarDireccion('PICHINCHA / RUMIÑAHUI / SANGOLQUÍ / AV. GENERAL ENRIQUEZ S/N')).toEqual({
      ciudad: 'RUMIÑAHUI',
      direccion: 'AV. GENERAL ENRIQUEZ S/N',
    })
    expect(separarDireccion('Calle sin formato 123')).toEqual({ ciudad: null, direccion: 'Calle sin formato 123' })
    expect(separarDireccion(null)).toEqual({ ciudad: null, direccion: null })
  })
})
