import { type ReactNode, useEffect, useId, useRef } from 'react'

/** Ventana modal nativa (`<dialog>`): atrapa el foco y se cierra con Escape. */
export function Dialogo({ titulo, alCerrar, children }: { titulo: string; alCerrar: () => void; children: ReactNode }) {
  const referencia = useRef<HTMLDialogElement>(null)
  const idTitulo = useId()

  useEffect(() => {
    const dialogo = referencia.current
    if (dialogo && !dialogo.open) dialogo.showModal()
  }, [])

  return (
    <dialog
      ref={referencia}
      className="dialogo"
      aria-labelledby={idTitulo}
      onCancel={(evento) => {
        evento.preventDefault()
        alCerrar()
      }}
    >
      <h2 id={idTitulo} className="dialogo__titulo">
        {titulo}
      </h2>
      {children}
    </dialog>
  )
}
