-- 0008 — Facturas de proveedor, correo y notificaciones (PLAN §3.5)

-- ── Correos entrantes (buzón de facturas) ────────────────────────────────────
CREATE TABLE erp.correos_entrantes (
  id          BIGSERIAL PRIMARY KEY,
  message_id  TEXT NOT NULL,
  remitente   TEXT NOT NULL,
  asunto      TEXT,
  recibido_en TIMESTAMPTZ NOT NULL,
  procesado   BOOLEAN NOT NULL DEFAULT FALSE,
  error       TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT correos_entrantes_message_id_uk UNIQUE (message_id)
);
CREATE TRIGGER correos_entrantes_set_updated_at BEFORE UPDATE ON erp.correos_entrantes
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.correos_entrantes IS 'Correos leídos del buzón de facturas (IMAP).';
COMMENT ON COLUMN erp.correos_entrantes.message_id IS 'Message-ID del correo. Único: evita procesar dos veces el mismo correo.';
COMMENT ON COLUMN erp.correos_entrantes.procesado IS 'TRUE cuando ya se extrajeron sus adjuntos.';
COMMENT ON COLUMN erp.correos_entrantes.error IS 'Motivo si no se pudo procesar (p. ej. sin XML adjunto).';

-- ── Facturas de proveedor ────────────────────────────────────────────────────
CREATE TABLE erp.facturas_proveedor (
  id                 BIGSERIAL PRIMARY KEY,
  proveedor_id       BIGINT,
  proveedor_ruc      TEXT NOT NULL,
  orden_id           BIGINT REFERENCES erp.ordenes_pedido (id),
  numero_factura     TEXT NOT NULL,
  clave_acceso       TEXT NOT NULL,
  fecha_emision      DATE NOT NULL,
  subtotal           NUMERIC(12,2) NOT NULL,
  iva                NUMERIC(12,2) NOT NULL,
  total              NUMERIC(12,2) NOT NULL,
  total_esperado     NUMERIC(12,2),
  diferencia         NUMERIC(12,2),
  archivo_xml_id     BIGINT NOT NULL REFERENCES erp.archivos (id),
  archivo_pdf_id     BIGINT REFERENCES erp.archivos (id),
  correo_entrante_id BIGINT REFERENCES erp.correos_entrantes (id),
  origen             TEXT NOT NULL,
  fuente_n_orden     TEXT,
  info_adicional     JSONB,
  estado             TEXT NOT NULL DEFAULT 'RECIBIDA',
  revisado_por       BIGINT REFERENCES erp.usuarios (id),
  revisado_en        TIMESTAMPTZ,
  observacion        TEXT,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT facturas_proveedor_clave_acceso_uk UNIQUE (clave_acceso),
  CONSTRAINT facturas_proveedor_clave_acceso_formato_ck CHECK (clave_acceso ~ '^[0-9]{49}$'),
  CONSTRAINT facturas_proveedor_ruc_formato_ck CHECK (proveedor_ruc ~ '^[0-9]{13}$'),
  CONSTRAINT facturas_proveedor_origen_ck CHECK (origen IN ('CORREO', 'MANUAL')),
  CONSTRAINT facturas_proveedor_fuente_n_orden_ck CHECK (fuente_n_orden IN ('INFO_ADICIONAL', 'PDF', 'ASUNTO', 'MANUAL')),
  CONSTRAINT facturas_proveedor_estado_ck CHECK (estado IN ('RECIBIDA', 'ASOCIADA', 'SIN_ASOCIAR', 'CONFORME', 'OBSERVADA')),
  -- Desde ASOCIADA en adelante la factura tiene orden y se sabe de dónde salió el número.
  CONSTRAINT facturas_proveedor_asociacion_ck CHECK (
    (estado IN ('RECIBIDA', 'SIN_ASOCIAR') AND orden_id IS NULL)
    OR (estado IN ('ASOCIADA', 'CONFORME', 'OBSERVADA') AND orden_id IS NOT NULL AND fuente_n_orden IS NOT NULL)
  ),
  CONSTRAINT facturas_proveedor_revision_ck CHECK (
    estado NOT IN ('CONFORME', 'OBSERVADA') OR (revisado_por IS NOT NULL AND revisado_en IS NOT NULL)
  )
);
CREATE INDEX facturas_proveedor_orden_id_idx ON erp.facturas_proveedor (orden_id);
CREATE INDEX facturas_proveedor_proveedor_id_idx ON erp.facturas_proveedor (proveedor_id);
CREATE INDEX facturas_proveedor_estado_idx ON erp.facturas_proveedor (estado);
CREATE INDEX facturas_proveedor_correo_entrante_id_idx ON erp.facturas_proveedor (correo_entrante_id);
CREATE TRIGGER facturas_proveedor_set_updated_at BEFORE UPDATE ON erp.facturas_proveedor
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();

COMMENT ON TABLE erp.facturas_proveedor IS 'Facturas electrónicas de proveedor (XML + PDF), extraídas del correo o subidas a mano, y su conciliación contra la orden.';
COMMENT ON COLUMN erp.facturas_proveedor.proveedor_id IS 'Referencia lógica a catalogo.proveedores, resuelta por el RUC del emisor. NULL si el RUC no está en el catálogo.';
COMMENT ON COLUMN erp.facturas_proveedor.proveedor_ruc IS 'RUC del emisor leído del XML.';
COMMENT ON COLUMN erp.facturas_proveedor.orden_id IS 'Orden de pedido a la que corresponde; NULL mientras está sin asociar.';
COMMENT ON COLUMN erp.facturas_proveedor.numero_factura IS 'Número de la factura: establecimiento-punto de emisión-secuencial.';
COMMENT ON COLUMN erp.facturas_proveedor.clave_acceso IS 'Clave de acceso del SRI (49 dígitos). Única: evita cargar dos veces la misma factura.';
COMMENT ON COLUMN erp.facturas_proveedor.subtotal IS 'Total sin impuestos del XML.';
COMMENT ON COLUMN erp.facturas_proveedor.total IS 'Importe total de la factura (con IVA).';
COMMENT ON COLUMN erp.facturas_proveedor.total_esperado IS 'Σ costo acordado × cantidad de los productos de ese proveedor en la orden (con IVA).';
COMMENT ON COLUMN erp.facturas_proveedor.diferencia IS 'total − total_esperado.';
COMMENT ON COLUMN erp.facturas_proveedor.archivo_xml_id IS 'XML de la factura: de aquí se leen los valores (D18).';
COMMENT ON COLUMN erp.facturas_proveedor.archivo_pdf_id IS 'PDF (RIDE): respaldo visual para la revisión.';
COMMENT ON COLUMN erp.facturas_proveedor.origen IS 'CORREO (leída del buzón) o MANUAL (subida desde la app).';
COMMENT ON COLUMN erp.facturas_proveedor.fuente_n_orden IS 'De dónde salió el N.º de orden: INFO_ADICIONAL, PDF, ASUNTO o MANUAL (D16).';
COMMENT ON COLUMN erp.facturas_proveedor.info_adicional IS 'Campos de "Información adicional" del XML, tal como vinieron.';
COMMENT ON COLUMN erp.facturas_proveedor.estado IS 'RECIBIDA → ASOCIADA | SIN_ASOCIAR → CONFORME | OBSERVADA.';
COMMENT ON COLUMN erp.facturas_proveedor.revisado_por IS 'Usuario de Contabilidad que la marcó CONFORME u OBSERVADA.';

CREATE TABLE erp.factura_proveedor_detalles (
  id              BIGSERIAL PRIMARY KEY,
  factura_id      BIGINT NOT NULL REFERENCES erp.facturas_proveedor (id) ON DELETE CASCADE,
  codigo          TEXT,
  descripcion     TEXT NOT NULL,
  cantidad        NUMERIC(18,6) NOT NULL,
  precio_unitario NUMERIC(18,6) NOT NULL,
  descuento       NUMERIC(12,2) NOT NULL DEFAULT 0,
  subtotal        NUMERIC(12,2) NOT NULL,
  producto_id     BIGINT,
  costo_esperado  NUMERIC(12,2),
  diferencia      NUMERIC(12,2),
  created_at      TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at      TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX factura_proveedor_detalles_factura_id_idx ON erp.factura_proveedor_detalles (factura_id);
CREATE TRIGGER factura_proveedor_detalles_set_updated_at BEFORE UPDATE ON erp.factura_proveedor_detalles
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.factura_proveedor_detalles IS 'Líneas de la factura del proveedor leídas del XML, con su comparación contra el costo acordado.';
COMMENT ON COLUMN erp.factura_proveedor_detalles.codigo IS 'Código principal del producto en el XML; se compara con el SKU.';
COMMENT ON COLUMN erp.factura_proveedor_detalles.cantidad IS 'Cantidad facturada. El XML del SRI admite hasta 6 decimales.';
COMMENT ON COLUMN erp.factura_proveedor_detalles.precio_unitario IS 'Precio unitario SIN impuestos del XML (hasta 6 decimales).';
COMMENT ON COLUMN erp.factura_proveedor_detalles.subtotal IS 'Precio total sin impuestos de la línea.';
COMMENT ON COLUMN erp.factura_proveedor_detalles.producto_id IS 'Referencia lógica a catalogo.productos, si el código se reconoce.';
COMMENT ON COLUMN erp.factura_proveedor_detalles.costo_esperado IS 'Costo acordado de la línea llevado a base sin IVA (costo / 1.15 × cantidad).';
COMMENT ON COLUMN erp.factura_proveedor_detalles.diferencia IS 'subtotal − costo_esperado.';

-- ── Correos salientes (cola de envío) ────────────────────────────────────────
CREATE TABLE erp.correos_salientes (
  id                 BIGSERIAL PRIMARY KEY,
  tipo               TEXT NOT NULL,
  orden_id           BIGINT NOT NULL REFERENCES erp.ordenes_pedido (id),
  proveedor_id       BIGINT,
  destinatario       TEXT NOT NULL,
  asunto             TEXT NOT NULL,
  archivo_adjunto_id BIGINT REFERENCES erp.archivos (id),
  estado             TEXT NOT NULL DEFAULT 'PENDIENTE',
  intentos           INTEGER NOT NULL DEFAULT 0,
  error              TEXT,
  enviado_en         TIMESTAMPTZ,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT correos_salientes_tipo_ck CHECK (tipo IN ('ORDEN_CLIENTE', 'ORDEN_PROVEEDOR', 'ORDEN_VENDEDOR', 'AVISO_BODEGA')),
  CONSTRAINT correos_salientes_estado_ck CHECK (estado IN ('PENDIENTE', 'ENVIADO', 'ERROR')),
  CONSTRAINT correos_salientes_proveedor_ck CHECK ((tipo = 'ORDEN_PROVEEDOR') = (proveedor_id IS NOT NULL)),
  CONSTRAINT correos_salientes_intentos_ck CHECK (intentos >= 0),
  CONSTRAINT correos_salientes_enviado_en_ck CHECK (estado <> 'ENVIADO' OR enviado_en IS NOT NULL)
);
CREATE INDEX correos_salientes_orden_id_idx ON erp.correos_salientes (orden_id);
CREATE INDEX correos_salientes_pendientes_idx ON erp.correos_salientes (created_at) WHERE estado <> 'ENVIADO';
CREATE TRIGGER correos_salientes_set_updated_at BEFORE UPDATE ON erp.correos_salientes
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.correos_salientes IS 'Cola y bitácora de correos enviados por orden. Un fallo de envío no revierte la orden: queda en ERROR y se puede reenviar.';
COMMENT ON COLUMN erp.correos_salientes.tipo IS 'ORDEN_CLIENTE, ORDEN_PROVEEDOR (uno por proveedor), ORDEN_VENDEDOR (respaldo) o AVISO_BODEGA.';
COMMENT ON COLUMN erp.correos_salientes.proveedor_id IS 'Referencia lógica a catalogo.proveedores; solo en ORDEN_PROVEEDOR.';
COMMENT ON COLUMN erp.correos_salientes.archivo_adjunto_id IS 'PDF adjunto (D12). AVISO_BODEGA puede no llevar adjunto.';
COMMENT ON COLUMN erp.correos_salientes.intentos IS 'Número de intentos de envío realizados.';

-- ── Plantillas de correo ─────────────────────────────────────────────────────
CREATE TABLE erp.plantillas_correo (
  id          BIGSERIAL PRIMARY KEY,
  tipo        TEXT NOT NULL,
  asunto      TEXT NOT NULL,
  cuerpo_html TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT plantillas_correo_tipo_uk UNIQUE (tipo),
  CONSTRAINT plantillas_correo_tipo_ck CHECK (tipo IN ('ORDEN_CLIENTE', 'ORDEN_PROVEEDOR', 'ORDEN_VENDEDOR', 'AVISO_BODEGA'))
);
CREATE TRIGGER plantillas_correo_set_updated_at BEFORE UPDATE ON erp.plantillas_correo
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.plantillas_correo IS 'Plantilla (asunto y cuerpo) por tipo de correo. Provisionales hasta recibir los formatos definitivos.';

-- ── Notificaciones en la app ─────────────────────────────────────────────────
CREATE TABLE erp.notificaciones (
  id         BIGSERIAL PRIMARY KEY,
  usuario_id BIGINT NOT NULL REFERENCES erp.usuarios (id) ON DELETE CASCADE,
  tipo       TEXT NOT NULL,
  titulo     TEXT NOT NULL,
  mensaje    TEXT NOT NULL,
  entidad    TEXT,
  entidad_id BIGINT,
  leida      BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX notificaciones_usuario_id_idx ON erp.notificaciones (usuario_id, created_at DESC);
CREATE INDEX notificaciones_no_leidas_idx ON erp.notificaciones (usuario_id) WHERE NOT leida;
CREATE TRIGGER notificaciones_set_updated_at BEFORE UPDATE ON erp.notificaciones
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.notificaciones IS 'Avisos dentro de la app (campana), p. ej. al encargado de bodega cuando se aprueba un despacho (D13).';
COMMENT ON COLUMN erp.notificaciones.tipo IS 'Clase de aviso, p. ej. DESPACHO_APROBADO.';
COMMENT ON COLUMN erp.notificaciones.entidad IS 'Entidad a la que lleva el aviso, p. ej. ordenes_pedido.';
COMMENT ON COLUMN erp.notificaciones.entidad_id IS 'Id de esa entidad.';
