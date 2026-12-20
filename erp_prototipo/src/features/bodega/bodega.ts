/** Pantalla donde Bodega ve la orden de empaque y registra el despacho. */
export const rutaDeEmpaque = (ordenId: number) => `/bodega/ordenes/${ordenId}`

export const claveDeEmpaque = (ordenId: number) => ['orden', ordenId, 'empaque'] as const
export const CLAVE_BANDEJA_BODEGA = ['ordenes', 'bodega'] as const

/** "1 unidad" / "3 unidades": solo presentación; las cantidades las cuenta la API. */
export const enUnidades = (cantidad: number) => (cantidad === 1 ? '1 unidad' : `${cantidad} unidades`)
