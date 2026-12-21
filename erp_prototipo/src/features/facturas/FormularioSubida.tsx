import { useMutation } from '@tanstack/react-query'
import { useId, useState } from 'react'
import { api, camposDe, mensajeDe } from '../../shared/api.ts'
import { Dialogo } from '../../shared/Dialogo.tsx'
import type { DetalleFactura } from '../../shared/tipos.ts'

interface Props {
  archivoMaxMb: number
  alCerrar: () => void
  /** Llega la factura ya registrada (asociada a su orden o sin asociar). */
  alSubir: (factura: DetalleFactura) => void
}

/**
 * Carga manual de una factura (PLAN 9.7): el XML, de donde salen los valores, y su PDF.
 * Sigue el mismo camino que las que llegan por correo; el navegador solo envía los archivos.
 */
export function FormularioSubida({ archivoMaxMb, alCerrar, alSubir }: Props) {
  const id = useId()
  const [xml, setXml] = useState<File | null>(null)
  const [pdf, setPdf] = useState<File | null>(null)

  const subir = useMutation({
    mutationFn: async () => {
      const formulario = new FormData()
      if (xml) formulario.set('xml', xml)
      if (pdf) formulario.set('pdf', pdf)
      return (await api<{ factura: DetalleFactura }>('/facturas-proveedor', { metodo: 'POST', cuerpo: formulario })).factura
    },
    onSuccess: alSubir,
  })

  const elegir = (guardar: (archivo: File | null) => void) => (archivo: File | null) => {
    if (subir.isError) subir.reset()
    guardar(archivo)
  }

  // El tamaño se revisa aquí solo para avisar antes de subir; la API lo vuelve a comprobar.
  const maximo = archivoMaxMb * 1024 * 1024
  const muyGrande = (archivo: File | null) => archivo !== null && archivo.size > maximo
  const campos: Record<string, string> = {
    ...camposDe(subir.error),
    ...(muyGrande(xml) ? { xml: `El XML no puede pesar más de ${archivoMaxMb} MB` } : {}),
    ...(muyGrande(pdf) ? { pdf: `El PDF no puede pesar más de ${archivoMaxMb} MB` } : {}),
  }
  const errorGeneral = subir.isError && Object.keys(camposDe(subir.error)).length === 0 ? mensajeDe(subir.error) : null
  const conError = (campo: string) => (campos[campo] ? { 'aria-invalid': true, 'aria-describedby': `${id}-${campo}-error` } : {})
  const error = (campo: string) =>
    campos[campo] && (
      <p className="campo__error" id={`${id}-${campo}-error`}>
        {campos[campo]}
      </p>
    )

  return (
    <Dialogo titulo="Subir una factura de proveedor" alCerrar={alCerrar}>
      <form onSubmit={(evento) => evento.preventDefault()} noValidate>
        <div className="campo">
          <label htmlFor={`${id}-xml`}>XML de la factura electrónica</label>
          <input
            id={`${id}-xml`}
            type="file"
            accept=".xml,text/xml,application/xml"
            onChange={(evento) => elegir(setXml)(evento.target.files?.[0] ?? null)}
            aria-describedby={`${id}-xml-ayuda`}
            {...conError('xml')}
          />
          <p className="campo__ayuda" id={`${id}-xml-ayuda`}>
            De aquí se leen el proveedor, los valores y el N.º de orden.
          </p>
          {error('xml')}
        </div>

        <div className="campo">
          <label htmlFor={`${id}-pdf`}>PDF de la factura (RIDE)</label>
          <input
            id={`${id}-pdf`}
            type="file"
            accept=".pdf,application/pdf"
            onChange={(evento) => elegir(setPdf)(evento.target.files?.[0] ?? null)}
            aria-describedby={`${id}-pdf-ayuda`}
            {...conError('pdf')}
          />
          <p className="campo__ayuda" id={`${id}-pdf-ayuda`}>
            Es el respaldo visual para la revisión. Cada archivo, hasta {archivoMaxMb} MB.
          </p>
          {error('pdf')}
        </div>

        {errorGeneral && (
          <p className="mensaje mensaje--error" role="alert">
            {errorGeneral}
          </p>
        )}

        <div className="dialogo__acciones">
          <button type="button" className="boton" disabled={subir.isPending} onClick={alCerrar}>
            Cancelar
          </button>
          <button
            type="button"
            className="boton boton--principal"
            disabled={subir.isPending || xml === null || muyGrande(xml) || muyGrande(pdf)}
            onClick={() => subir.mutate()}
          >
            {subir.isPending ? 'Subiendo…' : 'Subir factura'}
          </button>
        </div>
      </form>
    </Dialogo>
  )
}
