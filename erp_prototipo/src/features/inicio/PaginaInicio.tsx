import { Link } from 'react-router'
import { seccionesDe } from '../../app/navegacion.ts'
import type { CodigoPermiso, CodigoRol } from '../../shared/tipos.ts'
import { NOMBRE_ROL } from '../../shared/tipos.ts'
import { puede, useUsuario } from '../auth/sesion.ts'
import './PaginaInicio.css'

/** El recorrido de un pedido (PLAN §1.4) y el permiso de quien hace cada paso. */
const PASOS: { titulo: string; detalle: string; rol: CodigoRol; permiso: CodigoPermiso }[] = [
  {
    titulo: 'Cotización',
    detalle: 'Arma la cotización con productos, Posi Box y descuento.',
    rol: 'VENDEDOR',
    permiso: 'cotizacion.editar',
  },
  {
    titulo: 'Orden de pedido',
    detalle: 'Aprueba la cotización; la orden se envía al cliente y a los proveedores.',
    rol: 'VENDEDOR',
    permiso: 'cotizacion.aprobar',
  },
  {
    titulo: 'Registro del cliente',
    detalle: 'Revisa los datos y define cómo va a pagar el cliente.',
    rol: 'CONTABILIDAD',
    permiso: 'cliente.registrar',
  },
  {
    titulo: 'Aprobación de despacho',
    detalle: 'Registra los pagos y decide cuándo se puede despachar.',
    rol: 'FINANZAS',
    permiso: 'despacho.aprobar',
  },
  {
    titulo: 'Despacho',
    detalle: 'Empaca la orden y registra guía y transportista.',
    rol: 'BODEGA',
    permiso: 'despacho.registrar',
  },
]

export function PaginaInicio() {
  const usuario = useUsuario()
  const secciones = seccionesDe(usuario)
  const tusPasos = PASOS.filter((paso) => puede(usuario, paso.permiso)).length

  return (
    <>
      <header className="cabecera">
        <h1>Hola, {usuario.nombre}</h1>
        <p className="cabecera__nota">
          {tusPasos === 0
            ? 'Tu usuario no interviene en el recorrido del pedido.'
            : tusPasos === PASOS.length
              ? 'Tu usuario puede intervenir en todos los pasos del pedido.'
              : `Tu usuario interviene en ${tusPasos} de los ${PASOS.length} pasos del pedido.`}
        </p>
      </header>

      <section aria-labelledby="titulo-recorrido">
        <h2 id="titulo-recorrido">Recorrido de un pedido</h2>
        <ol className="recorrido">
          {PASOS.map((paso, indice) => {
            const teToca = puede(usuario, paso.permiso)
            return (
              <li key={paso.titulo} className={teToca ? 'paso paso--propio' : 'paso'}>
                <span className="paso__numero" aria-hidden="true">
                  {indice + 1}
                </span>
                <h3 className="paso__titulo">{paso.titulo}</h3>
                <p className="paso__detalle">{paso.detalle}</p>
                <p className="paso__rol">{teToca ? 'Te toca a ti' : `Lo hace ${NOMBRE_ROL[paso.rol]}`}</p>
              </li>
            )
          })}
        </ol>
      </section>

      {secciones.length > 0 && (
        <section aria-labelledby="titulo-secciones">
          <h2 id="titulo-secciones">Lo que puedes abrir</h2>
          <ul className="accesos">
            {secciones.map((seccion) => (
              <li key={seccion.ruta}>
                <Link className="boton" to={seccion.ruta}>
                  {seccion.titulo}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  )
}
