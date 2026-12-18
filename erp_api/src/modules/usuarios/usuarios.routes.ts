import type { FastifyInstance } from 'fastify'
import { idDeRuta, validar } from '../../comun/validacion.ts'
import { type Guardas, sesionDe } from '../auth/autorizacion.ts'
import { esquemaCrearUsuario, esquemaEditarUsuario } from './usuarios.esquemas.ts'
import type { ServicioUsuarios } from './usuarios.service.ts'

export function rutasUsuarios(
  app: FastifyInstance,
  { servicio, guardas }: { servicio: ServicioUsuarios; guardas: Guardas },
): void {
  // Solo Admin gestiona usuarios y sus roles (PLAN §2).
  const gestionar = guardas.requierePermiso('usuarios.gestionar')

  app.get('/api/roles', { preHandler: gestionar }, async () => ({ roles: await servicio.listarRoles() }))

  app.get('/api/usuarios', { preHandler: gestionar }, async () => ({ usuarios: await servicio.listar() }))

  app.get('/api/usuarios/:id', { preHandler: gestionar }, async (peticion) => ({
    usuario: await servicio.obtener(idDeRuta(peticion.params, 'el usuario')),
  }))

  app.post('/api/usuarios', { preHandler: gestionar }, async (peticion, respuesta) => {
    const datos = validar(esquemaCrearUsuario, peticion.body)
    const usuario = await servicio.crear(datos, sesionDe(peticion))
    return respuesta.code(201).send({ usuario })
  })

  app.put('/api/usuarios/:id', { preHandler: gestionar }, async (peticion) => {
    const id = idDeRuta(peticion.params, 'el usuario')
    const datos = validar(esquemaEditarUsuario, peticion.body)
    return { usuario: await servicio.editar(id, datos, sesionDe(peticion)) }
  })

  app.post('/api/usuarios/:id/desbloquear', { preHandler: gestionar }, async (peticion) => ({
    usuario: await servicio.desbloquear(idDeRuta(peticion.params, 'el usuario'), sesionDe(peticion)),
  }))
}
