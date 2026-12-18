-- 0007 — Contabilidad, Finanzas y Bodega (PLAN §3.4) + máquina de estados de la orden

-- ── Revisión contable ────────────────────────────────────────────────────────
CREATE TABLE erp.revisiones_contables (
  id                   BIGSERIAL PRIMARY KEY,
  orden_id             BIGINT NOT NULL REFERENCES erp.ordenes_pedido (id),
  usuario_id           BIGINT NOT NULL REFERENCES erp.usuarios (id),
  observacion          TEXT,
  vendedor_anterior_id BIGINT REFERENCES erp.usuarios (id),
  vendedor_nuevo_id    BIGINT REFERENCES erp.usuarios (id),
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX revisiones_contables_orden_id_idx ON erp.revisiones_contables (orden_id);
CREATE INDEX revisiones_contables_usuario_id_idx ON erp.revisiones_contables (usuario_id);
CREATE TRIGGER revisiones_contables_set_updated_at BEFORE UPDATE ON erp.revisiones_contables
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.revisiones_contables IS 'Revisión de Contabilidad al registrar al cliente de una orden. created_at = fecha de la revisión.';
COMMENT ON COLUMN erp.revisiones_contables.usuario_id IS 'Usuario de Contabilidad que revisó.';
COMMENT ON COLUMN erp.revisiones_contables.vendedor_anterior_id IS 'Vendedor antes del cambio (NULL si no se cambió).';
COMMENT ON COLUMN erp.revisiones_contables.vendedor_nuevo_id IS 'Vendedor asignado por Contabilidad (NULL si no se cambió).';

-- ── Partes de pago ───────────────────────────────────────────────────────────
CREATE TABLE erp.orden_partes_pago (
  id           BIGSERIAL PRIMARY KEY,
  orden_id     BIGINT NOT NULL REFERENCES erp.ordenes_pedido (id),
  numero_parte INTEGER NOT NULL,
  monto        NUMERIC(12,2) NOT NULL,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT orden_partes_pago_uk UNIQUE (orden_id, numero_parte),
  -- Permite que un pago apunte a (parte, orden) y así no se crucen órdenes.
  CONSTRAINT orden_partes_pago_id_orden_uk UNIQUE (id, orden_id),
  CONSTRAINT orden_partes_pago_numero_parte_ck CHECK (numero_parte > 0),
  CONSTRAINT orden_partes_pago_monto_ck CHECK (monto > 0)
);
CREATE TRIGGER orden_partes_pago_set_updated_at BEFORE UPDATE ON erp.orden_partes_pago
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.orden_partes_pago IS 'Partes en que se paga una orden POR_PARTES (D28, D32). Las define Contabilidad; la suma debe igualar el total de la orden (lo valida el servicio).';
COMMENT ON COLUMN erp.orden_partes_pago.numero_parte IS 'Número de la parte: 1, 2, 3…';

-- ── Pagos ────────────────────────────────────────────────────────────────────
CREATE TABLE erp.pagos (
  id                     BIGSERIAL PRIMARY KEY,
  orden_id               BIGINT NOT NULL REFERENCES erp.ordenes_pedido (id),
  parte_pago_id          BIGINT,
  forma_pago_id          BIGINT NOT NULL REFERENCES erp.formas_pago (id),
  referencia             TEXT NOT NULL,
  comprobante_archivo_id BIGINT NOT NULL REFERENCES erp.archivos (id),
  monto                  NUMERIC(12,2) NOT NULL,
  registrado_por         BIGINT NOT NULL REFERENCES erp.usuarios (id),
  registrado_en          TIMESTAMPTZ NOT NULL DEFAULT now(),
  created_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at             TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT pagos_parte_pago_fk FOREIGN KEY (parte_pago_id, orden_id)
    REFERENCES erp.orden_partes_pago (id, orden_id),
  CONSTRAINT pagos_monto_ck CHECK (monto > 0),
  CONSTRAINT pagos_referencia_ck CHECK (btrim(referencia) <> '')
);
CREATE INDEX pagos_orden_id_idx ON erp.pagos (orden_id);
CREATE INDEX pagos_parte_pago_id_idx ON erp.pagos (parte_pago_id);
CREATE INDEX pagos_forma_pago_id_idx ON erp.pagos (forma_pago_id);
CREATE INDEX pagos_comprobante_archivo_id_idx ON erp.pagos (comprobante_archivo_id);
CREATE TRIGGER pagos_set_updated_at BEFORE UPDATE ON erp.pagos
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.pagos IS 'Pagos recibidos, registrados por Finanzas con forma de pago, referencia y comprobante (D15). Se pueden registrar incluso después del despacho.';
COMMENT ON COLUMN erp.pagos.parte_pago_id IS 'Parte que cubre el pago; NULL si la orden es de pago COMPLETO.';
COMMENT ON COLUMN erp.pagos.referencia IS 'Número de transferencia, depósito, voucher, etc.';
COMMENT ON COLUMN erp.pagos.comprobante_archivo_id IS 'Comprobante adjunto (PDF o imagen). Obligatorio.';
COMMENT ON COLUMN erp.pagos.registrado_por IS 'Usuario de Finanzas que registró el pago.';

-- ── Aprobación de despacho ───────────────────────────────────────────────────
CREATE TABLE erp.aprobaciones_despacho (
  id                          BIGSERIAL PRIMARY KEY,
  orden_id                    BIGINT NOT NULL REFERENCES erp.ordenes_pedido (id),
  usuario_id                  BIGINT NOT NULL REFERENCES erp.usuarios (id),
  decision                    TEXT NOT NULL,
  comentario                  TEXT,
  saldo_pendiente_al_aprobar  NUMERIC(12,2) NOT NULL,
  created_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at                  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT aprobaciones_despacho_decision_ck CHECK (decision IN ('APROBADO', 'RECHAZADO')),
  -- Un rechazo siempre lleva comentario.
  CONSTRAINT aprobaciones_despacho_comentario_ck CHECK (
    decision = 'APROBADO' OR (comentario IS NOT NULL AND btrim(comentario) <> '')
  )
);
CREATE INDEX aprobaciones_despacho_orden_id_idx ON erp.aprobaciones_despacho (orden_id);
CREATE INDEX aprobaciones_despacho_usuario_id_idx ON erp.aprobaciones_despacho (usuario_id);
CREATE TRIGGER aprobaciones_despacho_set_updated_at BEFORE UPDATE ON erp.aprobaciones_despacho
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.aprobaciones_despacho IS 'Decisiones de Finanzas sobre el despacho (D34). Aprueba a su criterio, sin importar el saldo. created_at = fecha de la decisión.';
COMMENT ON COLUMN erp.aprobaciones_despacho.usuario_id IS 'Usuario de Finanzas que decidió.';
COMMENT ON COLUMN erp.aprobaciones_despacho.decision IS 'APROBADO o RECHAZADO (el rechazo exige comentario).';
COMMENT ON COLUMN erp.aprobaciones_despacho.saldo_pendiente_al_aprobar IS 'Saldo pendiente en el momento de decidir. Solo informativo: no bloquea la aprobación.';

-- ── Despachos ────────────────────────────────────────────────────────────────
CREATE TABLE erp.despachos (
  id            BIGSERIAL PRIMARY KEY,
  orden_id      BIGINT NOT NULL REFERENCES erp.ordenes_pedido (id),
  bodega_id     BIGINT NOT NULL REFERENCES erp.bodegas (id),
  usuario_id    BIGINT NOT NULL REFERENCES erp.usuarios (id),
  transportista TEXT NOT NULL,
  numero_guia   TEXT NOT NULL,
  despachado_en TIMESTAMPTZ NOT NULL DEFAULT now(),
  observacion   TEXT,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at    TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT despachos_orden_id_uk UNIQUE (orden_id),
  CONSTRAINT despachos_transportista_ck CHECK (btrim(transportista) <> ''),
  CONSTRAINT despachos_numero_guia_ck CHECK (btrim(numero_guia) <> '')
);
CREATE INDEX despachos_bodega_id_idx ON erp.despachos (bodega_id);
CREATE INDEX despachos_usuario_id_idx ON erp.despachos (usuario_id);
CREATE TRIGGER despachos_set_updated_at BEFORE UPDATE ON erp.despachos
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.despachos IS 'Despacho de la orden por Bodega, con guía y transportista (D19). Uno por orden.';
COMMENT ON COLUMN erp.despachos.usuario_id IS 'Usuario de Bodega que despachó.';

-- REGLA DURA (PLAN §1.4): no se despacha sin la aprobación de Finanzas.
CREATE FUNCTION erp.despachos_exigir_aprobacion() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_estado TEXT;
BEGIN
  SELECT estado INTO v_estado FROM erp.ordenes_pedido WHERE id = NEW.orden_id FOR UPDATE;

  IF v_estado IS DISTINCT FROM 'OP_DESPACHO_APROBADO' THEN
    RAISE EXCEPTION 'No se puede despachar la orden %: Finanzas no ha aprobado el despacho (estado actual: %)',
      NEW.orden_id, COALESCE(v_estado, 'inexistente')
      USING ERRCODE = 'check_violation', CONSTRAINT = 'despacho_requiere_aprobacion';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER despachos_exigir_aprobacion BEFORE INSERT ON erp.despachos
  FOR EACH ROW EXECUTE FUNCTION erp.despachos_exigir_aprobacion();

-- ── Máquina de estados de la orden de pedido (PLAN §1.4) ─────────────────────
CREATE FUNCTION erp.ordenes_pedido_validar_estado() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    IF NEW.estado <> 'OP_ENVIADA' THEN
      RAISE EXCEPTION 'Una orden de pedido nace en OP_ENVIADA (recibido: %)', NEW.estado
        USING ERRCODE = 'check_violation', CONSTRAINT = 'ordenes_pedido_transicion_estado';
    END IF;
    IF NOT EXISTS (SELECT 1 FROM erp.cotizaciones WHERE id = NEW.cotizacion_id AND estado = 'COT_APROBADA') THEN
      RAISE EXCEPTION 'La orden % solo puede crearse desde una cotización aprobada', NEW.numero
        USING ERRCODE = 'check_violation', CONSTRAINT = 'ordenes_pedido_cotizacion_aprobada';
    END IF;
    RETURN NEW;
  END IF;

  IF NEW.estado = OLD.estado THEN
    RETURN NEW;
  END IF;

  IF NOT (
       (OLD.estado = 'OP_ENVIADA'            AND NEW.estado = 'OP_CLIENTE_REGISTRADO')
    OR (OLD.estado = 'OP_CLIENTE_REGISTRADO' AND NEW.estado IN ('OP_DESPACHO_APROBADO', 'OP_DESPACHO_RECHAZADO'))
    OR (OLD.estado = 'OP_DESPACHO_RECHAZADO' AND NEW.estado = 'OP_DESPACHO_APROBADO')
    OR (OLD.estado = 'OP_DESPACHO_APROBADO'  AND NEW.estado = 'OP_DESPACHADA')
  ) THEN
    RAISE EXCEPTION 'Transición de estado no permitida en la orden %: % → %', OLD.numero, OLD.estado, NEW.estado
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ordenes_pedido_transicion_estado';
  END IF;

  -- El estado debe estar respaldado por su registro: decisión de Finanzas o despacho de Bodega.
  IF NEW.estado = 'OP_DESPACHO_APROBADO' AND NOT EXISTS (
    SELECT 1 FROM erp.aprobaciones_despacho WHERE orden_id = NEW.id AND decision = 'APROBADO'
  ) THEN
    RAISE EXCEPTION 'La orden % no tiene una aprobación de despacho de Finanzas', OLD.numero
      USING ERRCODE = 'check_violation', CONSTRAINT = 'despacho_requiere_aprobacion';
  END IF;

  IF NEW.estado = 'OP_DESPACHO_RECHAZADO' AND NOT EXISTS (
    SELECT 1 FROM erp.aprobaciones_despacho WHERE orden_id = NEW.id AND decision = 'RECHAZADO'
  ) THEN
    RAISE EXCEPTION 'La orden % no tiene un rechazo de despacho registrado por Finanzas', OLD.numero
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ordenes_pedido_transicion_estado';
  END IF;

  IF NEW.estado = 'OP_DESPACHADA' AND NOT EXISTS (
    SELECT 1 FROM erp.despachos WHERE orden_id = NEW.id
  ) THEN
    RAISE EXCEPTION 'La orden % no tiene un despacho registrado por Bodega', OLD.numero
      USING ERRCODE = 'check_violation', CONSTRAINT = 'ordenes_pedido_transicion_estado';
  END IF;

  RETURN NEW;
END;
$$;
CREATE TRIGGER ordenes_pedido_validar_estado BEFORE INSERT OR UPDATE OF estado ON erp.ordenes_pedido
  FOR EACH ROW EXECUTE FUNCTION erp.ordenes_pedido_validar_estado();
