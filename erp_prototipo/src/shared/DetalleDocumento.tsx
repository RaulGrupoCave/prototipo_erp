import { formatoDinero } from './formato.ts'
import { ResumenTotales } from './ResumenTotales.tsx'
import type { DetalleDocumento as Documento } from './tipos.ts'

/**
 * Contenido de una cotización o de una orden de pedido, solo lectura: cliente, productos
 * individuales, cada Posi Box con lo que lleva dentro, y el desglose de totales.
 */
export function DetalleDocumento({ documento }: { documento: Documento }) {
  const { cliente } = documento
  const sinLineas = documento.items.length === 0 && documento.boxes.length === 0

  return (
    <div className="documento">
      <div className="documento__principal">
        <section className="panel" aria-labelledby="titulo-cliente">
          <h2 id="titulo-cliente">Cliente</h2>
          <dl className="ficha">
            <div>
              <dt>{cliente.tipoIdentificacion === 'RUC' ? 'RUC' : 'Cédula'}</dt>
              <dd className="rotulo">{cliente.identificacion}</dd>
            </div>
            <div>
              <dt>Nombre o razón social</dt>
              <dd>{cliente.nombre}</dd>
            </div>
            <div>
              <dt>Contacto</dt>
              <dd>{cliente.contacto ?? '—'}</dd>
            </div>
            <div>
              <dt>Dirección</dt>
              <dd>{[cliente.direccion, cliente.ciudad].filter(Boolean).join(', ') || '—'}</dd>
            </div>
            <div>
              <dt>Correo</dt>
              <dd>{cliente.email}</dd>
            </div>
            <div>
              <dt>Teléfono</dt>
              <dd>{cliente.telefono ?? '—'}</dd>
            </div>
            <div>
              <dt>Registro</dt>
              <dd>{cliente.estado === 'REGISTRADO' ? 'Registrado por Contabilidad' : 'Pendiente de registro en Contabilidad'}</dd>
            </div>
          </dl>
        </section>

        <section className="panel" aria-labelledby="titulo-lineas">
          <h2 id="titulo-lineas">Productos</h2>
          {sinLineas ? (
            <p className="vacio">Este documento no tiene productos.</p>
          ) : (
            <div className="tabla-contenedor">
              <table className="tabla" aria-labelledby="titulo-lineas">
                <thead>
                  <tr>
                    <th scope="col">Descripción</th>
                    <th scope="col" className="tabla__numero">
                      Cantidad
                    </th>
                    <th scope="col" className="tabla__numero">
                      Precio
                    </th>
                    <th scope="col" className="tabla__numero">
                      Descuento
                    </th>
                    <th scope="col" className="tabla__numero">
                      Total
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {documento.items.map((item) => (
                    <tr key={`item-${item.productoId}`}>
                      <th scope="row" className="tabla__texto">
                        {item.nombre}
                        <span className="tabla__secundario rotulo">{item.sku}</span>
                      </th>
                      <td className="tabla__numero">{item.cantidad}</td>
                      <td className="tabla__numero">{formatoDinero(item.precioUnitario)}</td>
                      <td className="tabla__numero">− {formatoDinero(item.descuentoLinea)}</td>
                      <td className="tabla__numero">{formatoDinero(item.totalLinea)}</td>
                    </tr>
                  ))}
                  {documento.boxes.map((box, indice) => (
                    <tr key={`box-${indice}`}>
                      <th scope="row" className="tabla__texto">
                        {box.nombre}
                        <span className="tabla__secundario">
                          Posi Box {box.tipo === 'PREESTABLECIDA' ? 'preestablecida' : 'personalizada'} · cada una lleva:
                        </span>
                        <ul className="contenido-box">
                          {box.items.map((item) => (
                            <li key={item.productoId}>
                              {item.cantidad} × {item.nombre} <span className="rotulo">{item.sku}</span>
                            </li>
                          ))}
                        </ul>
                      </th>
                      <td className="tabla__numero">{box.cantidad}</td>
                      <td className="tabla__numero">{formatoDinero(box.precioUnitario)}</td>
                      <td className="tabla__numero">− {formatoDinero(box.descuentoLinea)}</td>
                      <td className="tabla__numero">{formatoDinero(box.totalLinea)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
          {documento.observacion && (
            <p className="documento__observacion">
              <strong>Observación:</strong> {documento.observacion}
            </p>
          )}
        </section>
      </div>

      <aside className="documento__lateral" aria-label="Totales">
        <section className="panel">
          <h2>Totales</h2>
          <ResumenTotales
            totales={documento.totales}
            descuentoPorcentaje={documento.descuentoPorcentaje}
            ivaPorcentaje={documento.ivaPorcentaje}
          />
          <p className="campo__ayuda">Precios con IVA incluido.</p>
        </section>
      </aside>
    </div>
  )
}
