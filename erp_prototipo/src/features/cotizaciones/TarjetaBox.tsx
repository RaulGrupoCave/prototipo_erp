import { useId } from 'react'
import { formatoDinero } from '../../shared/formato.ts'
import type { LineaBox, PosiBoxCatalogo, ProductoCatalogo } from '../../shared/tipos.ts'
import {
  type BoxBorrador,
  conPrecioPrecargado,
  entero,
  esPreestablecida,
  itemDeProducto,
  MAX_UNIDADES_BOX,
  origenDe,
  unidadesDe,
} from './borrador.ts'
import { BuscadorProductos } from './BuscadorProductos.tsx'

interface Props {
  box: BoxBorrador
  /** Posición en la cotización: los errores de la API llegan como `boxes.<indice>.…`. */
  indice: number
  catalogo: PosiBoxCatalogo[]
  /** Importes de esta box en la vista previa; `undefined` mientras se recalcula. */
  linea: LineaBox | undefined
  errores: Record<string, string>
  puedePonerPrecio: boolean
  alCambiar: (box: BoxBorrador) => void
  alQuitar: () => void
}

/**
 * Una Posi Box de la cotización (PLAN §1.6). La preestablecida tiene contenido y precio
 * fijos; al cambiarle un producto pasa a Personalizada y el vendedor ajusta su precio,
 * que es por box completa. Máximo 4 unidades, contando los repetidos.
 */
export function TarjetaBox({ box, indice, catalogo, linea, errores, puedePonerPrecio, alCambiar, alQuitar }: Props) {
  const id = useId()
  const ruta = `boxes.${indice}`
  const origen = origenDe(box, catalogo)
  const fija = esPreestablecida(box, catalogo)
  const unidades = unidadesDe(box)
  const libres = MAX_UNIDADES_BOX - unidades
  const titulo = box.nombre.trim() || 'Posi Box sin nombre'

  /** Cambia el contenido y, si dejó de ser la preestablecida, precarga su precio (D29). */
  const cambiarItems = (items: BoxBorrador['items']) => alCambiar(conPrecioPrecargado({ ...box, items }, catalogo))

  function agregar(producto: ProductoCatalogo) {
    if (libres <= 0) return
    const existente = box.items.find((item) => item.productoId === producto.id)
    cambiarItems(
      existente
        ? box.items.map((item) => (item === existente ? { ...item, cantidad: String(entero(item.cantidad) + 1) } : item))
        : [...box.items, itemDeProducto(producto)],
    )
  }

  const error = (campo: string) =>
    errores[`${ruta}.${campo}`] && (
      <p className="campo__error" id={`${id}-${campo}-error`}>
        {errores[`${ruta}.${campo}`]}
      </p>
    )
  const conError = (campo: string) =>
    errores[`${ruta}.${campo}`] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${campo}-error` } : {}

  return (
    <li className="box">
      <div className="box__cabecera">
        <div className="box__titulo">
          {fija ? (
            <h3>{origen?.nombre ?? titulo}</h3>
          ) : (
            <div className="campo">
              <label htmlFor={`${id}-nombre`}>Nombre de la Posi Box</label>
              <input
                id={`${id}-nombre`}
                autoComplete="off"
                maxLength={120}
                value={box.nombre}
                onChange={(evento) => alCambiar({ ...box, nombre: evento.target.value })}
                {...conError('nombre')}
              />
              {error('nombre')}
            </div>
          )}
          <p>
            <span className={`etiqueta etiqueta--${fija ? 'neutro' : 'aviso'}`}>{fija ? 'Preestablecida' : 'Personalizada'}</span>
            {!fija && origen && <span className="box__origen"> A partir de «{origen.nombre}»</span>}
          </p>
        </div>
        <button type="button" className="boton boton--chico" onClick={alQuitar}>
          Quitar<span className="solo-lectores"> {titulo}</span>
        </button>
      </div>
      {error('posiBoxOrigenId')}

      <div className="box__contenido">
      <table className="tabla tabla--compacta" aria-label={`Contenido de ${titulo}`}>
        <thead>
          <tr>
            <th scope="col">Producto</th>
            <th scope="col" className="tabla__numero">
              Precio suelto
            </th>
            <th scope="col">Unidades</th>
            <th scope="col">
              <span className="solo-lectores">Acciones</span>
            </th>
          </tr>
        </thead>
        <tbody>
          {box.items.map((item, posicion) => (
            <tr key={item.productoId}>
              <th scope="row">
                {item.nombre}
                <span className="tabla__secundario rotulo">{item.sku}</span>
                {error(`items.${posicion}.productoId`)}
              </th>
              <td className="tabla__numero">{formatoDinero(item.precioUnitario)}</td>
              <td>
                <input
                  className="entrada-numero"
                  type="number"
                  min={1}
                  max={Math.max(1, entero(item.cantidad) + libres)}
                  step={1}
                  aria-label={`Unidades de ${item.nombre} en ${titulo}`}
                  value={item.cantidad}
                  onChange={(evento) =>
                    cambiarItems(
                      box.items.map((otro) => (otro === item ? { ...otro, cantidad: evento.target.value } : otro)),
                    )
                  }
                  {...conError(`items.${posicion}.cantidad`)}
                />
                {error(`items.${posicion}.cantidad`)}
              </td>
              <td className="tabla__acciones">
                <button
                  type="button"
                  className="boton boton--chico"
                  onClick={() => cambiarItems(box.items.filter((otro) => otro !== item))}
                >
                  Quitar<span className="solo-lectores"> {item.nombre}</span>
                </button>
              </td>
            </tr>
          ))}
          {box.items.length === 0 && (
            <tr>
              <td colSpan={4} className="tabla__vacia">
                Esta Posi Box está vacía: agrégale hasta {MAX_UNIDADES_BOX} unidades.
              </td>
            </tr>
          )}
        </tbody>
      </table>
      </div>
      <p className={unidades > MAX_UNIDADES_BOX ? 'campo__error' : 'campo__ayuda'}>
        {unidades} de {MAX_UNIDADES_BOX} unidades. Un producto repetido cuenta por cada unidad.
      </p>
      {error('items')}

      {libres > 0 ? (
        <BuscadorProductos etiqueta={`Agregar producto a ${titulo}`} alElegir={agregar} />
      ) : (
        <p className="campo__ayuda">La box está completa. Para agregar otro producto, quita una unidad.</p>
      )}

      <div className="rejilla rejilla--3 box__pie">
        <div className="campo">
          <label htmlFor={`${id}-cantidad`}>N.º de boxes iguales</label>
          <input
            id={`${id}-cantidad`}
            className="entrada-numero"
            type="number"
            min={1}
            step={1}
            value={box.cantidad}
            onChange={(evento) => alCambiar({ ...box, cantidad: evento.target.value })}
            {...conError('cantidad')}
          />
          {error('cantidad')}
        </div>

        <div className="campo">
          <label htmlFor={`${id}-precio`}>Precio por box (con IVA)</label>
          {fija ? (
            <>
              <input id={`${id}-precio`} readOnly value={origen?.precioVenta ?? ''} aria-describedby={`${id}-precio-ayuda`} />
              <p className="campo__ayuda" id={`${id}-precio-ayuda`}>
                Precio fijo. Si cambias sus productos, podrás ajustarlo.
              </p>
            </>
          ) : (
            <>
              <input
                id={`${id}-precio`}
                inputMode="decimal"
                autoComplete="off"
                readOnly={!puedePonerPrecio}
                value={box.precio}
                onChange={(evento) => alCambiar({ ...box, precio: evento.target.value })}
                aria-describedby={`${id}-precio-ayuda`}
                {...conError('precioUnitario')}
              />
              <p className="campo__ayuda" id={`${id}-precio-ayuda`}>
                {linea ? `Suma de sus productos sueltos: ${formatoDinero(linea.precioReferencia)}.` : 'Precio de la box completa.'}
                {origen && ` Precio de «${origen.nombre}»: ${formatoDinero(origen.precioVenta)}.`}
              </p>
              {error('precioUnitario')}
            </>
          )}
        </div>

        <p className="box__total">
          <span>Total de la línea</span>
          <strong>{linea ? formatoDinero(linea.totalLinea) : '—'}</strong>
        </p>
      </div>
    </li>
  )
}
