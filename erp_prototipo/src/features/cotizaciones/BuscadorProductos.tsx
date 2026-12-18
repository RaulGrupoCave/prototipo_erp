import { keepPreviousData, useQuery } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { api, mensajeDe } from '../../shared/api.ts'
import { formatoDinero } from '../../shared/formato.ts'
import type { ProductoCatalogo } from '../../shared/tipos.ts'
import { useRetrasado } from '../../shared/useRetrasado.ts'

interface Props {
  /** Para qué se busca: "Agregar producto a la cotización", "Agregar producto a la Posi Box"… */
  etiqueta: string
  alElegir: (producto: ProductoCatalogo) => void
  /** Texto del botón de cada resultado. */
  accion?: string
}

/**
 * Buscador del catálogo. La API solo devuelve productos con stock (D9) y con su precio
 * con IVA, que no se puede cambiar. Los resultados aparecen al escribir o al enfocar.
 */
export function BuscadorProductos({ etiqueta, alElegir, accion = 'Agregar' }: Props) {
  const id = useId()
  const [texto, setTexto] = useState('')
  const [abierto, setAbierto] = useState(false)
  const buscado = useRetrasado(texto.trim(), 300)

  const resultados = useQuery({
    queryKey: ['catalogo', 'productos', buscado],
    queryFn: async () =>
      (await api<{ productos: ProductoCatalogo[] }>(`/catalogo/productos?buscar=${encodeURIComponent(buscado)}`)).productos,
    enabled: abierto,
    placeholderData: keepPreviousData,
    // El stock cambia: no se reutiliza una búsqueda vieja.
    staleTime: 0,
  })

  return (
    <div className="buscador">
      <div className="campo buscador__campo">
        <label htmlFor={id}>{etiqueta}</label>
        <div className="buscador__fila">
          <input
            id={id}
            type="search"
            autoComplete="off"
            placeholder="Nombre o código del producto"
            value={texto}
            onFocus={() => setAbierto(true)}
            // Enter busca (ya lo hace al escribir); no debe enviar el formulario que lo contiene.
            onKeyDown={(evento) => {
              if (evento.key === 'Enter') evento.preventDefault()
            }}
            onChange={(evento) => {
              setTexto(evento.target.value)
              setAbierto(true)
            }}
          />
          {abierto && (
            <button type="button" className="boton" onClick={() => setAbierto(false)}>
              Cerrar
            </button>
          )}
        </div>
      </div>

      {abierto && (
        <div className="buscador__resultados" aria-live="polite">
          {resultados.isPending ? (
            <p role="status">Buscando…</p>
          ) : resultados.isError ? (
            <p className="campo__error">{mensajeDe(resultados.error)}</p>
          ) : resultados.data.length === 0 ? (
            <p className="buscador__nada">
              {buscado === '' ? 'No hay productos con stock.' : `Ningún producto con stock coincide con «${buscado}».`}
            </p>
          ) : (
            <ul className="buscador__lista">
              {resultados.data.map((producto) => (
                <li key={producto.id}>
                  <div>
                    <p className="buscador__nombre">{producto.nombre}</p>
                    <p className="buscador__datos">
                      <span className="rotulo">{producto.sku}</span> · {producto.stock} en stock
                    </p>
                  </div>
                  <p className="buscador__precio">{formatoDinero(producto.precioVenta)}</p>
                  <button type="button" className="boton boton--chico" onClick={() => alElegir(producto)}>
                    {accion}
                    <span className="solo-lectores"> {producto.nombre}</span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  )
}
