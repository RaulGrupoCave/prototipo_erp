-- 0006 — Ventas: cotizaciones y órdenes de pedido (PLAN §3.3)
--
-- Las columnas `producto_id`, `proveedor_id` y `posi_box_origen_id` son REFERENCIAS
-- LÓGICAS al catálogo: no llevan llave foránea porque en producción el catálogo
-- vendrá del e-commerce (BD o API) y se accede solo vía CatalogoProvider. Por eso
-- cada ítem guarda además un snapshot (sku, nombre, proveedor, precio y costo).

-- ── Cotizaciones ─────────────────────────────────────────────────────────────
CREATE TABLE erp.cotizaciones (
  id                   BIGSERIAL PRIMARY KEY,
  numero               TEXT NOT NULL,
  cliente_id           BIGINT NOT NULL REFERENCES erp.clientes (id),
  vendedor_id          BIGINT NOT NULL REFERENCES erp.usuarios (id),
  estado               TEXT NOT NULL DEFAULT 'COT_BORRADOR',
  descuento_porcentaje NUMERIC(5,2) NOT NULL DEFAULT 0,
  total_productos      NUMERIC(12,2) NOT NULL DEFAULT 0,
  descuento_total      NUMERIC(12,2) NOT NULL DEFAULT 0,
  base_imponible       NUMERIC(12,2) NOT NULL DEFAULT 0,
  iva_porcentaje       NUMERIC(5,2) NOT NULL,
  iva_total            NUMERIC(12,2) NOT NULL DEFAULT 0,
  total_pagar          NUMERIC(12,2) NOT NULL DEFAULT 0,
  observacion          TEXT,
  aprobada_en          TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cotizaciones_numero_uk UNIQUE (numero),
  CONSTRAINT cotizaciones_numero_formato_ck CHECK (numero ~ '^COT-[0-9]{4}-[0-9]{6}$'),
  CONSTRAINT cotizaciones_estado_ck CHECK (estado IN ('COT_BORRADOR', 'COT_APROBADA', 'COT_ANULADA')),
  CONSTRAINT cotizaciones_descuento_porcentaje_ck CHECK (descuento_porcentaje BETWEEN 0 AND 100),
  CONSTRAINT cotizaciones_iva_porcentaje_ck CHECK (iva_porcentaje BETWEEN 0 AND 100),
  CONSTRAINT cotizaciones_montos_ck CHECK (
    total_productos >= 0 AND descuento_total >= 0 AND base_imponible >= 0 AND iva_total >= 0 AND total_pagar >= 0
  ),
  -- PLAN §1.5: total a pagar = productos − descuento = base imponible + IVA.
  CONSTRAINT cotizaciones_total_pagar_ck CHECK (total_pagar = total_productos - descuento_total),
  CONSTRAINT cotizaciones_desglose_iva_ck CHECK (base_imponible + iva_total = total_pagar),
  CONSTRAINT cotizaciones_aprobada_en_ck CHECK ((estado = 'COT_APROBADA') = (aprobada_en IS NOT NULL))
);
CREATE INDEX cotizaciones_cliente_id_idx ON erp.cotizaciones (cliente_id);
CREATE INDEX cotizaciones_vendedor_id_idx ON erp.cotizaciones (vendedor_id);
CREATE INDEX cotizaciones_estado_idx ON erp.cotizaciones (estado);
CREATE TRIGGER cotizaciones_set_updated_at BEFORE UPDATE ON erp.cotizaciones
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();

COMMENT ON TABLE erp.cotizaciones IS 'Cotización del vendedor. Editable solo en COT_BORRADOR; al aprobarse genera una orden de pedido.';
COMMENT ON COLUMN erp.cotizaciones.numero IS 'Número COT-AAAA-NNNNNN (erp.siguiente_numero).';
COMMENT ON COLUMN erp.cotizaciones.vendedor_id IS 'Vendedor de la sesión que la creó. Un vendedor solo ve las suyas (D21).';
COMMENT ON COLUMN erp.cotizaciones.estado IS 'COT_BORRADOR → COT_APROBADA | COT_ANULADA.';
COMMENT ON COLUMN erp.cotizaciones.descuento_porcentaje IS 'Descuento en % aplicado a todas las líneas (D5). Se precarga del cliente (D23).';
COMMENT ON COLUMN erp.cotizaciones.total_productos IS 'Suma de total_linea de todas las líneas (precios con IVA, antes de descuento).';
COMMENT ON COLUMN erp.cotizaciones.descuento_total IS 'Suma de descuento_linea.';
COMMENT ON COLUMN erp.cotizaciones.base_imponible IS 'Suma de base_linea (valor sin IVA).';
COMMENT ON COLUMN erp.cotizaciones.iva_porcentaje IS 'IVA vigente al crearla (copia del parámetro IVA_PORCENTAJE).';
COMMENT ON COLUMN erp.cotizaciones.iva_total IS 'Suma de iva_linea (redondeo por línea, D24).';
COMMENT ON COLUMN erp.cotizaciones.total_pagar IS 'total_productos − descuento_total = base_imponible + iva_total.';

-- Estados de la cotización: nace en borrador y, al aprobarse o anularse, ya no cambia.
CREATE FUNCTION erp.cotizaciones_validar_estado() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado <> 'COT_BORRADOR' THEN
      RAISE EXCEPTION 'Una cotización nace en COT_BORRADOR (recibido: %)', NEW.estado
        USING ERRCODE = 'check_violation', CONSTRAINT = 'cotizaciones_transicion_estado';
    END IF;
  ELSIF NEW.estado <> OLD.estado AND OLD.estado <> 'COT_BORRADOR' THEN
    RAISE EXCEPTION 'Transición de estado no permitida en la cotización %: % → %', OLD.numero, OLD.estado, NEW.estado
      USING ERRCODE = 'check_violation', CONSTRAINT = 'cotizaciones_transicion_estado';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER cotizaciones_validar_estado BEFORE INSERT OR UPDATE OF estado ON erp.cotizaciones
  FOR EACH ROW EXECUTE FUNCTION erp.cotizaciones_validar_estado();

-- ── Posi Box de la cotización ────────────────────────────────────────────────
CREATE TABLE erp.cotizacion_boxes (
  id                 BIGSERIAL PRIMARY KEY,
  cotizacion_id      BIGINT NOT NULL REFERENCES erp.cotizaciones (id) ON DELETE CASCADE,
  tipo               TEXT NOT NULL,
  posi_box_origen_id BIGINT,
  nombre             TEXT NOT NULL,
  cantidad           INTEGER NOT NULL DEFAULT 1,
  precio_unitario    NUMERIC(12,2) NOT NULL,
  precio_referencia  NUMERIC(12,2) NOT NULL,
  total_linea        NUMERIC(12,2) NOT NULL,
  descuento_linea    NUMERIC(12,2) NOT NULL,
  base_linea         NUMERIC(12,2) NOT NULL,
  iva_linea          NUMERIC(12,2) NOT NULL,
  posicion           INTEGER NOT NULL DEFAULT 0,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  -- Permite que los ítems apunten a (box, cotización) y así no se crucen cotizaciones.
  CONSTRAINT cotizacion_boxes_id_cotizacion_uk UNIQUE (id, cotizacion_id),
  CONSTRAINT cotizacion_boxes_tipo_ck CHECK (tipo IN ('PREESTABLECIDA', 'PERSONALIZADA')),
  CONSTRAINT cotizacion_boxes_origen_ck CHECK (tipo = 'PERSONALIZADA' OR posi_box_origen_id IS NOT NULL),
  CONSTRAINT cotizacion_boxes_cantidad_ck CHECK (cantidad > 0),
  CONSTRAINT cotizacion_boxes_montos_ck CHECK (
    precio_unitario >= 0 AND precio_referencia >= 0 AND total_linea >= 0
    AND descuento_linea >= 0 AND base_linea >= 0 AND iva_linea >= 0
  ),
  CONSTRAINT cotizacion_boxes_total_linea_ck CHECK (total_linea = precio_unitario * cantidad),
  CONSTRAINT cotizacion_boxes_desglose_ck CHECK (base_linea + iva_linea = total_linea - descuento_linea)
);
CREATE INDEX cotizacion_boxes_cotizacion_id_idx ON erp.cotizacion_boxes (cotizacion_id);
CREATE TRIGGER cotizacion_boxes_set_updated_at BEFORE UPDATE ON erp.cotizacion_boxes
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();

COMMENT ON TABLE erp.cotizacion_boxes IS 'Posi Box incluidas en una cotización. Cada box es una línea de la cotización.';
COMMENT ON COLUMN erp.cotizacion_boxes.tipo IS 'PREESTABLECIDA (contenido y precio fijos) o PERSONALIZADA (precio escrito por el vendedor).';
COMMENT ON COLUMN erp.cotizacion_boxes.posi_box_origen_id IS 'Referencia lógica a catalogo.posi_box_preestablecidas: la preestablecida elegida, o de la que salió una personalizada (D22).';
COMMENT ON COLUMN erp.cotizacion_boxes.cantidad IS 'Número de boxes iguales (D6).';
COMMENT ON COLUMN erp.cotizacion_boxes.precio_unitario IS 'Precio por box completa, CON IVA (D25). Editable solo si es PERSONALIZADA.';
COMMENT ON COLUMN erp.cotizacion_boxes.precio_referencia IS 'Suma de los precios de venta de sus productos; solo referencia para el vendedor.';
COMMENT ON COLUMN erp.cotizacion_boxes.total_linea IS 'precio_unitario × cantidad.';
COMMENT ON COLUMN erp.cotizacion_boxes.descuento_linea IS 'redondear(total_linea × descuento % / 100, 2).';
COMMENT ON COLUMN erp.cotizacion_boxes.base_linea IS 'redondear((total_linea − descuento_linea) / (1 + IVA), 2).';
COMMENT ON COLUMN erp.cotizacion_boxes.iva_linea IS '(total_linea − descuento_linea) − base_linea.';
COMMENT ON COLUMN erp.cotizacion_boxes.posicion IS 'Orden de la box dentro de la cotización.';

-- ── Ítems de la cotización (individuales y contenido de las boxes) ───────────
CREATE TABLE erp.cotizacion_items (
  id               BIGSERIAL PRIMARY KEY,
  cotizacion_id    BIGINT NOT NULL REFERENCES erp.cotizaciones (id) ON DELETE CASCADE,
  box_id           BIGINT,
  producto_id      BIGINT NOT NULL,
  sku              TEXT NOT NULL,
  nombre           TEXT NOT NULL,
  proveedor_id     BIGINT NOT NULL,
  proveedor_ruc    TEXT NOT NULL,
  proveedor_nombre TEXT NOT NULL,
  proveedor_email  TEXT NOT NULL,
  cantidad         INTEGER NOT NULL,
  precio_unitario  NUMERIC(12,2) NOT NULL,
  costo_unitario   NUMERIC(12,2) NOT NULL,
  total_linea      NUMERIC(12,2),
  descuento_linea  NUMERIC(12,2),
  base_linea       NUMERIC(12,2),
  iva_linea        NUMERIC(12,2),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT cotizacion_items_box_fk FOREIGN KEY (box_id, cotizacion_id)
    REFERENCES erp.cotizacion_boxes (id, cotizacion_id) ON DELETE CASCADE,
  CONSTRAINT cotizacion_items_cantidad_ck CHECK (cantidad > 0),
  CONSTRAINT cotizacion_items_precios_ck CHECK (precio_unitario >= 0 AND costo_unitario >= 0),
  -- Solo los productos individuales son líneas con importes; los que van dentro de una box no.
  CONSTRAINT cotizacion_items_linea_ck CHECK (
    (box_id IS NULL AND total_linea IS NOT NULL AND descuento_linea IS NOT NULL
       AND base_linea IS NOT NULL AND iva_linea IS NOT NULL
       AND total_linea = precio_unitario * cantidad
       AND base_linea + iva_linea = total_linea - descuento_linea)
    OR (box_id IS NOT NULL AND total_linea IS NULL AND descuento_linea IS NULL
       AND base_linea IS NULL AND iva_linea IS NULL)
  )
);
CREATE INDEX cotizacion_items_cotizacion_id_idx ON erp.cotizacion_items (cotizacion_id);
CREATE INDEX cotizacion_items_producto_id_idx ON erp.cotizacion_items (producto_id);
-- Un producto aparece una sola vez como individual y una sola vez dentro de cada box
-- (si se repite, se sube la cantidad).
CREATE UNIQUE INDEX cotizacion_items_individual_uk ON erp.cotizacion_items (cotizacion_id, producto_id) WHERE box_id IS NULL;
CREATE UNIQUE INDEX cotizacion_items_en_box_uk ON erp.cotizacion_items (box_id, producto_id) WHERE box_id IS NOT NULL;
CREATE TRIGGER cotizacion_items_set_updated_at BEFORE UPDATE ON erp.cotizacion_items
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();

COMMENT ON TABLE erp.cotizacion_items IS 'Productos de la cotización: individuales (box_id NULL) o contenido de una Posi Box.';
COMMENT ON COLUMN erp.cotizacion_items.box_id IS 'NULL = producto individual (es una línea). Con valor = va dentro de esa Posi Box.';
COMMENT ON COLUMN erp.cotizacion_items.producto_id IS 'Referencia lógica a catalogo.productos.';
COMMENT ON COLUMN erp.cotizacion_items.sku IS 'Snapshot del SKU.';
COMMENT ON COLUMN erp.cotizacion_items.nombre IS 'Snapshot del nombre del producto.';
COMMENT ON COLUMN erp.cotizacion_items.proveedor_id IS 'Referencia lógica a catalogo.proveedores.';
COMMENT ON COLUMN erp.cotizacion_items.proveedor_ruc IS 'Snapshot del RUC del proveedor.';
COMMENT ON COLUMN erp.cotizacion_items.proveedor_nombre IS 'Snapshot de la razón social del proveedor.';
COMMENT ON COLUMN erp.cotizacion_items.proveedor_email IS 'Snapshot del correo de pedidos del proveedor.';
COMMENT ON COLUMN erp.cotizacion_items.cantidad IS 'Unidades. Dentro de una box, unidades por cada box (máx. 4 en total por box).';
COMMENT ON COLUMN erp.cotizacion_items.precio_unitario IS 'Snapshot del precio de venta CON IVA.';
COMMENT ON COLUMN erp.cotizacion_items.costo_unitario IS 'Snapshot del costo acordado con el proveedor, CON IVA (D17).';
COMMENT ON COLUMN erp.cotizacion_items.total_linea IS 'Solo individuales: precio_unitario × cantidad.';
COMMENT ON COLUMN erp.cotizacion_items.descuento_linea IS 'Solo individuales: redondear(total_linea × descuento % / 100, 2).';
COMMENT ON COLUMN erp.cotizacion_items.base_linea IS 'Solo individuales: valor sin IVA de la línea.';
COMMENT ON COLUMN erp.cotizacion_items.iva_linea IS 'Solo individuales: IVA de la línea.';

-- Regla D6: máximo 4 unidades por box.
CREATE FUNCTION erp.cotizacion_items_validar_max_unidades() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_total INTEGER;
BEGIN
  IF NEW.box_id IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM 1 FROM erp.cotizacion_boxes WHERE id = NEW.box_id FOR UPDATE;

  SELECT COALESCE(SUM(cantidad), 0) INTO v_total FROM erp.cotizacion_items WHERE box_id = NEW.box_id;
  IF v_total > 4 THEN
    RAISE EXCEPTION 'Una Posi Box admite máximo 4 unidades (la box % tendría %)', NEW.box_id, v_total
      USING ERRCODE = 'check_violation', CONSTRAINT = 'posi_box_max_unidades';
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER cotizacion_items_max_unidades AFTER INSERT OR UPDATE ON erp.cotizacion_items
  FOR EACH ROW EXECUTE FUNCTION erp.cotizacion_items_validar_max_unidades();

-- ── Órdenes de pedido ────────────────────────────────────────────────────────
CREATE TABLE erp.ordenes_pedido (
  id                   BIGSERIAL PRIMARY KEY,
  numero               TEXT NOT NULL,
  cotizacion_id        BIGINT NOT NULL REFERENCES erp.cotizaciones (id),
  cliente_id           BIGINT NOT NULL REFERENCES erp.clientes (id),
  vendedor_id          BIGINT NOT NULL REFERENCES erp.usuarios (id),
  bodega_id            BIGINT REFERENCES erp.bodegas (id),
  estado               TEXT NOT NULL DEFAULT 'OP_ENVIADA',
  descuento_porcentaje NUMERIC(5,2) NOT NULL,
  total_productos      NUMERIC(12,2) NOT NULL,
  descuento_total      NUMERIC(12,2) NOT NULL,
  base_imponible       NUMERIC(12,2) NOT NULL,
  iva_porcentaje       NUMERIC(5,2) NOT NULL,
  iva_total            NUMERIC(12,2) NOT NULL,
  total_pagar          NUMERIC(12,2) NOT NULL,
  condicion_pago       TEXT,
  archivo_pdf_id       BIGINT REFERENCES erp.archivos (id),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT ordenes_pedido_numero_uk UNIQUE (numero),
  CONSTRAINT ordenes_pedido_cotizacion_id_uk UNIQUE (cotizacion_id),
  CONSTRAINT ordenes_pedido_numero_formato_ck CHECK (numero ~ '^OP-[0-9]{4}-[0-9]{6}$'),
  CONSTRAINT ordenes_pedido_estado_ck CHECK (estado IN (
    'OP_ENVIADA', 'OP_CLIENTE_REGISTRADO', 'OP_DESPACHO_APROBADO', 'OP_DESPACHO_RECHAZADO', 'OP_DESPACHADA'
  )),
  CONSTRAINT ordenes_pedido_condicion_pago_ck CHECK (condicion_pago IN ('COMPLETO', 'POR_PARTES')),
  CONSTRAINT ordenes_pedido_descuento_porcentaje_ck CHECK (descuento_porcentaje BETWEEN 0 AND 100),
  CONSTRAINT ordenes_pedido_total_pagar_ck CHECK (total_pagar = total_productos - descuento_total),
  CONSTRAINT ordenes_pedido_desglose_iva_ck CHECK (base_imponible + iva_total = total_pagar),
  -- Después de OP_ENVIADA, Contabilidad ya definió bodega y condición de pago (D28).
  CONSTRAINT ordenes_pedido_registro_ck CHECK (
    estado = 'OP_ENVIADA' OR (bodega_id IS NOT NULL AND condicion_pago IS NOT NULL)
  )
);
CREATE INDEX ordenes_pedido_cliente_id_idx ON erp.ordenes_pedido (cliente_id);
CREATE INDEX ordenes_pedido_vendedor_id_idx ON erp.ordenes_pedido (vendedor_id);
CREATE INDEX ordenes_pedido_bodega_id_idx ON erp.ordenes_pedido (bodega_id);
CREATE INDEX ordenes_pedido_estado_idx ON erp.ordenes_pedido (estado);
CREATE TRIGGER ordenes_pedido_set_updated_at BEFORE UPDATE ON erp.ordenes_pedido
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();

COMMENT ON TABLE erp.ordenes_pedido IS 'Orden de pedido: cotización aprobada. Sus líneas son una copia inmutable de la cotización.';
COMMENT ON COLUMN erp.ordenes_pedido.numero IS 'Número OP-AAAA-NNNNNN; el proveedor lo cita en "Información adicional" de su factura (D16).';
COMMENT ON COLUMN erp.ordenes_pedido.cotizacion_id IS 'Cotización de origen (una orden por cotización).';
COMMENT ON COLUMN erp.ordenes_pedido.vendedor_id IS 'Vendedor de la orden; Contabilidad puede cambiarlo al registrar al cliente.';
COMMENT ON COLUMN erp.ordenes_pedido.bodega_id IS 'Bodega que despacha; la asigna Contabilidad (se precarga la bodega por defecto).';
COMMENT ON COLUMN erp.ordenes_pedido.estado IS 'OP_ENVIADA → OP_CLIENTE_REGISTRADO → OP_DESPACHO_APROBADO | OP_DESPACHO_RECHAZADO → OP_DESPACHADA.';
COMMENT ON COLUMN erp.ordenes_pedido.condicion_pago IS 'COMPLETO o POR_PARTES; la define Contabilidad (D28).';
COMMENT ON COLUMN erp.ordenes_pedido.archivo_pdf_id IS 'PDF de la orden para cliente y vendedor (con precios de venta).';
COMMENT ON COLUMN erp.ordenes_pedido.total_pagar IS 'Total de la orden, copiado de la cotización al aprobar.';

-- ── Documento por proveedor ──────────────────────────────────────────────────
CREATE TABLE erp.orden_proveedor_documentos (
  id                   BIGSERIAL PRIMARY KEY,
  orden_id             BIGINT NOT NULL REFERENCES erp.ordenes_pedido (id),
  proveedor_id         BIGINT NOT NULL,
  archivo_pdf_id       BIGINT REFERENCES erp.archivos (id),
  total_costo_esperado NUMERIC(12,2) NOT NULL,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT orden_proveedor_documentos_uk UNIQUE (orden_id, proveedor_id),
  CONSTRAINT orden_proveedor_documentos_total_ck CHECK (total_costo_esperado >= 0)
);
CREATE INDEX orden_proveedor_documentos_archivo_pdf_id_idx ON erp.orden_proveedor_documentos (archivo_pdf_id);
CREATE TRIGGER orden_proveedor_documentos_set_updated_at BEFORE UPDATE ON erp.orden_proveedor_documentos
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();

COMMENT ON TABLE erp.orden_proveedor_documentos IS 'Una fila por proveedor de la orden: su PDF propio y el total que se espera que facture (D26, D27).';
COMMENT ON COLUMN erp.orden_proveedor_documentos.proveedor_id IS 'Referencia lógica a catalogo.proveedores.';
COMMENT ON COLUMN erp.orden_proveedor_documentos.archivo_pdf_id IS 'PDF solo con los productos de ese proveedor y el costo acordado (sin precios de venta).';
COMMENT ON COLUMN erp.orden_proveedor_documentos.total_costo_esperado IS 'Σ costo_unitario × cantidad total de sus productos, CON IVA; base de la conciliación.';

-- ── Líneas de la orden (copia inmutable) ─────────────────────────────────────
CREATE TABLE erp.orden_boxes (
  id                 BIGSERIAL PRIMARY KEY,
  orden_id           BIGINT NOT NULL REFERENCES erp.ordenes_pedido (id),
  tipo               TEXT NOT NULL,
  posi_box_origen_id BIGINT,
  nombre             TEXT NOT NULL,
  cantidad           INTEGER NOT NULL,
  precio_unitario    NUMERIC(12,2) NOT NULL,
  precio_referencia  NUMERIC(12,2) NOT NULL,
  total_linea        NUMERIC(12,2) NOT NULL,
  descuento_linea    NUMERIC(12,2) NOT NULL,
  base_linea         NUMERIC(12,2) NOT NULL,
  iva_linea          NUMERIC(12,2) NOT NULL,
  posicion           INTEGER NOT NULL DEFAULT 0,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT orden_boxes_id_orden_uk UNIQUE (id, orden_id),
  CONSTRAINT orden_boxes_tipo_ck CHECK (tipo IN ('PREESTABLECIDA', 'PERSONALIZADA')),
  CONSTRAINT orden_boxes_origen_ck CHECK (tipo = 'PERSONALIZADA' OR posi_box_origen_id IS NOT NULL),
  CONSTRAINT orden_boxes_cantidad_ck CHECK (cantidad > 0),
  CONSTRAINT orden_boxes_total_linea_ck CHECK (total_linea = precio_unitario * cantidad),
  CONSTRAINT orden_boxes_desglose_ck CHECK (base_linea + iva_linea = total_linea - descuento_linea)
);
CREATE INDEX orden_boxes_orden_id_idx ON erp.orden_boxes (orden_id);
COMMENT ON TABLE erp.orden_boxes IS 'Copia inmutable de cotizacion_boxes al aprobar la cotización.';
COMMENT ON COLUMN erp.orden_boxes.posi_box_origen_id IS 'Referencia lógica a catalogo.posi_box_preestablecidas.';

CREATE TABLE erp.orden_items (
  id               BIGSERIAL PRIMARY KEY,
  orden_id         BIGINT NOT NULL REFERENCES erp.ordenes_pedido (id),
  box_id           BIGINT,
  producto_id      BIGINT NOT NULL,
  sku              TEXT NOT NULL,
  nombre           TEXT NOT NULL,
  proveedor_id     BIGINT NOT NULL,
  proveedor_ruc    TEXT NOT NULL,
  proveedor_nombre TEXT NOT NULL,
  proveedor_email  TEXT NOT NULL,
  cantidad         INTEGER NOT NULL,
  precio_unitario  NUMERIC(12,2) NOT NULL,
  costo_unitario   NUMERIC(12,2) NOT NULL,
  total_linea      NUMERIC(12,2),
  descuento_linea  NUMERIC(12,2),
  base_linea       NUMERIC(12,2),
  iva_linea        NUMERIC(12,2),
  created_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at       TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT orden_items_box_fk FOREIGN KEY (box_id, orden_id) REFERENCES erp.orden_boxes (id, orden_id),
  CONSTRAINT orden_items_cantidad_ck CHECK (cantidad > 0),
  CONSTRAINT orden_items_linea_ck CHECK (
    (box_id IS NULL AND total_linea IS NOT NULL AND descuento_linea IS NOT NULL
       AND base_linea IS NOT NULL AND iva_linea IS NOT NULL
       AND total_linea = precio_unitario * cantidad
       AND base_linea + iva_linea = total_linea - descuento_linea)
    OR (box_id IS NOT NULL AND total_linea IS NULL AND descuento_linea IS NULL
       AND base_linea IS NULL AND iva_linea IS NULL)
  )
);
CREATE INDEX orden_items_orden_id_idx ON erp.orden_items (orden_id);
CREATE INDEX orden_items_box_id_idx ON erp.orden_items (box_id);
CREATE INDEX orden_items_proveedor_id_idx ON erp.orden_items (proveedor_id);
COMMENT ON TABLE erp.orden_items IS 'Copia inmutable de cotizacion_items al aprobar. Fuente de los PDF, del empaque y de la conciliación de facturas.';
COMMENT ON COLUMN erp.orden_items.box_id IS 'NULL = producto individual. Con valor = va dentro de esa Posi Box de la orden.';
COMMENT ON COLUMN erp.orden_items.producto_id IS 'Referencia lógica a catalogo.productos.';
COMMENT ON COLUMN erp.orden_items.proveedor_id IS 'Referencia lógica a catalogo.proveedores.';
COMMENT ON COLUMN erp.orden_items.costo_unitario IS 'Costo acordado CON IVA copiado al aprobar; contra él se concilia la factura del proveedor.';

CREATE FUNCTION erp.orden_items_validar_max_unidades() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_total INTEGER;
BEGIN
  IF NEW.box_id IS NULL THEN
    RETURN NULL;
  END IF;
  PERFORM 1 FROM erp.orden_boxes WHERE id = NEW.box_id FOR UPDATE;

  SELECT COALESCE(SUM(cantidad), 0) INTO v_total FROM erp.orden_items WHERE box_id = NEW.box_id;
  IF v_total > 4 THEN
    RAISE EXCEPTION 'Una Posi Box admite máximo 4 unidades (la box % tendría %)', NEW.box_id, v_total
      USING ERRCODE = 'check_violation', CONSTRAINT = 'posi_box_max_unidades';
  END IF;
  RETURN NULL;
END;
$$;
CREATE TRIGGER orden_items_max_unidades AFTER INSERT ON erp.orden_items
  FOR EACH ROW EXECUTE FUNCTION erp.orden_items_validar_max_unidades();

-- Las líneas de la orden no se editan ni se borran.
CREATE FUNCTION erp.bloquear_copia_inmutable() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Las líneas de una orden de pedido son inmutables (%.% no admite %)', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation', CONSTRAINT = 'orden_lineas_inmutables';
END;
$$;
CREATE TRIGGER orden_boxes_inmutable BEFORE UPDATE OR DELETE ON erp.orden_boxes
  FOR EACH ROW EXECUTE FUNCTION erp.bloquear_copia_inmutable();
CREATE TRIGGER orden_items_inmutable BEFORE UPDATE OR DELETE ON erp.orden_items
  FOR EACH ROW EXECUTE FUNCTION erp.bloquear_copia_inmutable();
