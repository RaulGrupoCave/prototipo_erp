-- 0001 — Esquemas y utilidades comunes
-- `catalogo`: datos de ejemplo que en producción vendrán del e-commerce (D2).
-- `erp`: todo lo transaccional del ERP.

CREATE SCHEMA catalogo;
CREATE SCHEMA erp;

COMMENT ON SCHEMA catalogo IS 'Productos, proveedores, costos, stock y Posi Box preestablecidas. Datos de ejemplo en el prototipo; en producción vendrá del e-commerce. El ERP solo lo lee (CatalogoProvider).';
COMMENT ON SCHEMA erp IS 'Datos transaccionales del ERP: seguridad, maestros, ventas, finanzas, bodega, facturas de proveedor, correo, notificaciones y auditoría.';

-- Mantiene `updated_at` al día en cada UPDATE.
CREATE FUNCTION catalogo.set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

CREATE FUNCTION erp.set_updated_at() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;
