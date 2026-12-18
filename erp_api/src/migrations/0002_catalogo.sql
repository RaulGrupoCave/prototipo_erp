-- 0002 — Esquema `catalogo` (PLAN §3.0)

-- ── Proveedores ──────────────────────────────────────────────────────────────
CREATE TABLE catalogo.proveedores (
  id                BIGSERIAL PRIMARY KEY,
  ruc               TEXT NOT NULL,
  razon_social      TEXT NOT NULL,
  email_pedidos     TEXT NOT NULL,
  email_facturacion TEXT,
  telefono          TEXT,
  activo            BOOLEAN NOT NULL DEFAULT TRUE,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT proveedores_ruc_uk UNIQUE (ruc),
  CONSTRAINT proveedores_ruc_formato_ck CHECK (ruc ~ '^[0-9]{13}$')
);
CREATE TRIGGER proveedores_set_updated_at BEFORE UPDATE ON catalogo.proveedores
  FOR EACH ROW EXECUTE FUNCTION catalogo.set_updated_at();

COMMENT ON TABLE catalogo.proveedores IS 'Proveedores. No son usuarios: reciben la orden por correo y envían su factura por correo.';
COMMENT ON COLUMN catalogo.proveedores.ruc IS 'RUC de 13 dígitos; identifica al emisor de las facturas de proveedor.';
COMMENT ON COLUMN catalogo.proveedores.email_pedidos IS 'Correo al que se envía la orden de pedido con sus productos (D26).';
COMMENT ON COLUMN catalogo.proveedores.email_facturacion IS 'Correo desde el que el proveedor envía sus facturas (informativo).';

-- ── Productos ────────────────────────────────────────────────────────────────
CREATE TABLE catalogo.productos (
  id              BIGSERIAL PRIMARY KEY,
  sku             TEXT NOT NULL,
  nombre          TEXT NOT NULL,
  descripcion     TEXT,
  precio_venta    NUMERIC(12,2) NOT NULL,
  costo_proveedor NUMERIC(12,2) NOT NULL,
  stock           INTEGER NOT NULL DEFAULT 0,
  proveedor_id    BIGINT NOT NULL REFERENCES catalogo.proveedores (id),
  imagen_url      TEXT,
  activo          BOOLEAN NOT NULL DEFAULT TRUE,
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT productos_sku_uk UNIQUE (sku),
  CONSTRAINT productos_precio_venta_ck CHECK (precio_venta >= 0),
  CONSTRAINT productos_costo_proveedor_ck CHECK (costo_proveedor >= 0),
  CONSTRAINT productos_stock_ck CHECK (stock >= 0)
);
CREATE INDEX productos_proveedor_id_idx ON catalogo.productos (proveedor_id);
CREATE TRIGGER productos_set_updated_at BEFORE UPDATE ON catalogo.productos
  FOR EACH ROW EXECUTE FUNCTION catalogo.set_updated_at();

COMMENT ON TABLE catalogo.productos IS 'Productos vendibles. Cada producto tiene un solo proveedor (D3).';
COMMENT ON COLUMN catalogo.productos.precio_venta IS 'Precio de venta unitario CON IVA incluido (D4). No editable por el vendedor.';
COMMENT ON COLUMN catalogo.productos.costo_proveedor IS 'Valor acordado con el proveedor, CON IVA incluido (D17, D31). Distinto del precio de venta.';
COMMENT ON COLUMN catalogo.productos.stock IS 'Unidades disponibles. Con stock <= 0 el producto no aparece en el buscador (D9). El ERP no lo reserva ni descuenta.';
COMMENT ON COLUMN catalogo.productos.proveedor_id IS 'Proveedor único del producto (D3).';

-- ── Posi Box preestablecidas ─────────────────────────────────────────────────
CREATE TABLE catalogo.posi_box_preestablecidas (
  id           BIGSERIAL PRIMARY KEY,
  codigo       TEXT NOT NULL,
  nombre       TEXT NOT NULL,
  precio_venta NUMERIC(12,2) NOT NULL,
  activo       BOOLEAN NOT NULL DEFAULT TRUE,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT posi_box_preestablecidas_codigo_uk UNIQUE (codigo),
  CONSTRAINT posi_box_preestablecidas_precio_ck CHECK (precio_venta >= 0)
);
CREATE TRIGGER posi_box_preestablecidas_set_updated_at BEFORE UPDATE ON catalogo.posi_box_preestablecidas
  FOR EACH ROW EXECUTE FUNCTION catalogo.set_updated_at();

COMMENT ON TABLE catalogo.posi_box_preestablecidas IS 'Posi Box definidas en el catálogo con contenido y precio fijos (D7, D22).';
COMMENT ON COLUMN catalogo.posi_box_preestablecidas.precio_venta IS 'Precio fijo de la box completa, CON IVA incluido.';

CREATE TABLE catalogo.posi_box_preestablecida_items (
  posi_box_id BIGINT NOT NULL REFERENCES catalogo.posi_box_preestablecidas (id) ON DELETE CASCADE,
  producto_id BIGINT NOT NULL REFERENCES catalogo.productos (id),
  cantidad    INTEGER NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (posi_box_id, producto_id),
  CONSTRAINT posi_box_preestablecida_items_cantidad_ck CHECK (cantidad BETWEEN 1 AND 4)
);
CREATE INDEX posi_box_preestablecida_items_producto_id_idx ON catalogo.posi_box_preestablecida_items (producto_id);
CREATE TRIGGER posi_box_preestablecida_items_set_updated_at BEFORE UPDATE ON catalogo.posi_box_preestablecida_items
  FOR EACH ROW EXECUTE FUNCTION catalogo.set_updated_at();

COMMENT ON TABLE catalogo.posi_box_preestablecida_items IS 'Contenido de cada Posi Box preestablecida. La suma de cantidades no puede pasar de 4 (D6).';
COMMENT ON COLUMN catalogo.posi_box_preestablecida_items.cantidad IS 'Unidades de ese producto dentro de la box (los repetidos cuentan por unidad).';

-- Regla D6: máximo 4 unidades por box.
CREATE FUNCTION catalogo.posi_box_validar_max_unidades() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_total INTEGER;
BEGIN
  -- Bloquea la box para que dos transacciones no la llenen a la vez.
  PERFORM 1 FROM catalogo.posi_box_preestablecidas WHERE id = NEW.posi_box_id FOR UPDATE;

  SELECT COALESCE(SUM(cantidad), 0) INTO v_total
  FROM catalogo.posi_box_preestablecida_items
  WHERE posi_box_id = NEW.posi_box_id;

  IF v_total > 4 THEN
    RAISE EXCEPTION 'Una Posi Box admite máximo 4 unidades (la box % tendría %)', NEW.posi_box_id, v_total
      USING ERRCODE = 'check_violation', CONSTRAINT = 'posi_box_max_unidades';
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER posi_box_preestablecida_items_max_unidades
  AFTER INSERT OR UPDATE ON catalogo.posi_box_preestablecida_items
  FOR EACH ROW EXECUTE FUNCTION catalogo.posi_box_validar_max_unidades();
