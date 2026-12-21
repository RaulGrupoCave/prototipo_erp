-- 0009 — Datos de la proforma (formato de cotización enviado por el usuario el 2026-12-21)

-- ── Cliente y vendedor ───────────────────────────────────────────────────────
ALTER TABLE erp.clientes ADD COLUMN contacto TEXT;
COMMENT ON COLUMN erp.clientes.contacto IS 'Persona de contacto. Se precarga con el representante legal que informa el SRI; el vendedor puede cambiarla.';

ALTER TABLE erp.usuarios ADD COLUMN telefono TEXT;
COMMENT ON COLUMN erp.usuarios.telefono IS 'Teléfono que sale en la proforma cuando el usuario es el vendedor.';

-- ── Condiciones comerciales de la cotización ─────────────────────────────────
-- Todas son opcionales: lo que falte sale como "Por confirmar" en la proforma.
ALTER TABLE erp.cotizaciones
  ADD COLUMN vigencia_dias INTEGER,
  ADD COLUMN forma_pago    TEXT,
  ADD COLUMN credito_meses INTEGER,
  ADD COLUMN medio_pago    TEXT,
  ADD COLUMN plazo_entrega TEXT,
  ADD CONSTRAINT cotizaciones_vigencia_dias_ck CHECK (vigencia_dias BETWEEN 1 AND 365),
  ADD CONSTRAINT cotizaciones_forma_pago_ck CHECK (forma_pago IN ('CONTADO', 'CREDITO')),
  ADD CONSTRAINT cotizaciones_medio_pago_ck CHECK (medio_pago IN ('TRANSFERENCIA', 'TARJETA', 'EFECTIVO', 'OTRO')),
  ADD CONSTRAINT cotizaciones_credito_meses_ck CHECK (credito_meses BETWEEN 1 AND 12),
  -- Los meses van siempre con el crédito, y solo con él.
  ADD CONSTRAINT cotizaciones_credito_completo_ck CHECK (
    (forma_pago IS NOT DISTINCT FROM 'CREDITO') = (credito_meses IS NOT NULL)
  );
COMMENT ON COLUMN erp.cotizaciones.vigencia_dias IS 'Días de validez de la proforma, contados desde su fecha de emisión.';
COMMENT ON COLUMN erp.cotizaciones.forma_pago IS 'Forma de pago que PROPONE el vendedor. La definitiva la aprueba Contabilidad (`ordenes_pedido.condicion_pago`, D28).';
COMMENT ON COLUMN erp.cotizaciones.credito_meses IS 'Meses de crédito propuestos; solo con forma_pago = CREDITO.';
COMMENT ON COLUMN erp.cotizaciones.medio_pago IS 'Medio de pago informado al cliente. Es informativo: el real se registra en cada pago.';
COMMENT ON COLUMN erp.cotizaciones.plazo_entrega IS 'Plazo de entrega ofrecido al cliente, en texto libre.';

-- ── Snapshot del producto para la proforma ───────────────────────────────────
ALTER TABLE erp.cotizacion_items
  ADD COLUMN descripcion TEXT,
  ADD COLUMN imagen_url  TEXT;
COMMENT ON COLUMN erp.cotizacion_items.descripcion IS 'Descripción del catálogo al guardar la cotización (snapshot).';
COMMENT ON COLUMN erp.cotizacion_items.imagen_url IS 'Dirección de la imagen del catálogo al guardar la cotización (snapshot).';
