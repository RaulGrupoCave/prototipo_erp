-- 0005 — Transversal: archivos, auditoría, secuencias y parámetros (PLAN §3.5 y §3.6)
-- `archivos` va aquí porque ventas, pagos y facturas la referencian.

CREATE TABLE erp.archivos (
  id                  BIGSERIAL PRIMARY KEY,
  nombre_original     TEXT NOT NULL,
  mime                TEXT NOT NULL,
  tamano              BIGINT NOT NULL,
  sha256              TEXT NOT NULL,
  ruta_almacenamiento TEXT NOT NULL,
  creado_por          BIGINT REFERENCES erp.usuarios (id),
  created_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at          TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT archivos_sha256_uk UNIQUE (sha256),
  CONSTRAINT archivos_sha256_formato_ck CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  CONSTRAINT archivos_tamano_ck CHECK (tamano >= 0)
);
CREATE INDEX archivos_creado_por_idx ON erp.archivos (creado_por);
CREATE TRIGGER archivos_set_updated_at BEFORE UPDATE ON erp.archivos
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.archivos IS 'Archivos guardados en disco: PDF de órdenes, comprobantes de pago, XML y PDF de facturas.';
COMMENT ON COLUMN erp.archivos.sha256 IS 'Huella del contenido (hex). Única: el mismo archivo no se guarda dos veces.';
COMMENT ON COLUMN erp.archivos.ruta_almacenamiento IS 'Ruta relativa en el almacenamiento, con nombre aleatorio (nunca el nombre original).';
COMMENT ON COLUMN erp.archivos.creado_por IS 'Usuario que lo subió; NULL si lo generó el sistema (PDF, adjuntos del correo).';

-- ── Auditoría (solo se agrega; no se edita ni se borra) ──────────────────────
CREATE TABLE erp.auditoria (
  id            BIGSERIAL PRIMARY KEY,
  usuario_id    BIGINT REFERENCES erp.usuarios (id),
  entidad       TEXT NOT NULL,
  entidad_id    BIGINT,
  accion        TEXT NOT NULL,
  datos_antes   JSONB,
  datos_despues JSONB,
  created_at    TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX auditoria_entidad_idx ON erp.auditoria (entidad, entidad_id);
CREATE INDEX auditoria_usuario_id_idx ON erp.auditoria (usuario_id);
CREATE INDEX auditoria_created_at_idx ON erp.auditoria (created_at);
COMMENT ON TABLE erp.auditoria IS 'Bitácora de cambios de estado y ediciones; alimenta el historial. Solo inserción (sin updated_at).';
COMMENT ON COLUMN erp.auditoria.usuario_id IS 'Quién hizo el cambio; NULL si fue un proceso del sistema (p. ej. lector de correo).';
COMMENT ON COLUMN erp.auditoria.entidad IS 'Tabla o entidad afectada, p. ej. ordenes_pedido.';
COMMENT ON COLUMN erp.auditoria.accion IS 'Acción realizada, p. ej. CREAR, EDITAR, CAMBIO_ESTADO.';

CREATE FUNCTION erp.bloquear_modificacion() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'La tabla %.% es de solo inserción: no admite %', TG_TABLE_SCHEMA, TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'restrict_violation', CONSTRAINT = 'solo_insercion';
END;
$$;

CREATE TRIGGER auditoria_solo_insercion BEFORE UPDATE OR DELETE ON erp.auditoria
  FOR EACH ROW EXECUTE FUNCTION erp.bloquear_modificacion();

-- ── Secuencias de numeración ─────────────────────────────────────────────────
CREATE TABLE erp.secuencias (
  codigo       TEXT NOT NULL,
  anio         INTEGER NOT NULL,
  ultimo_valor INTEGER NOT NULL DEFAULT 0,
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (codigo, anio),
  CONSTRAINT secuencias_codigo_ck CHECK (codigo IN ('COT', 'OP')),
  CONSTRAINT secuencias_ultimo_valor_ck CHECK (ultimo_valor BETWEEN 0 AND 999999)
);
CREATE TRIGGER secuencias_set_updated_at BEFORE UPDATE ON erp.secuencias
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.secuencias IS 'Último número emitido por tipo de documento y año (COT = cotización, OP = orden de pedido).';

-- Devuelve el siguiente número `COD-AAAA-NNNNNN`. Atómico: dos transacciones
-- simultáneas nunca obtienen el mismo número. La numeración reinicia cada año.
CREATE FUNCTION erp.siguiente_numero(p_codigo TEXT) RETURNS TEXT
LANGUAGE plpgsql AS $$
DECLARE
  v_anio  INTEGER := EXTRACT(YEAR FROM (now() AT TIME ZONE 'America/Guayaquil'))::INTEGER;
  v_valor INTEGER;
BEGIN
  INSERT INTO erp.secuencias AS s (codigo, anio, ultimo_valor)
  VALUES (p_codigo, v_anio, 1)
  ON CONFLICT (codigo, anio) DO UPDATE SET ultimo_valor = s.ultimo_valor + 1
  RETURNING s.ultimo_valor INTO v_valor;

  RETURN format('%s-%s-%s', p_codigo, v_anio, lpad(v_valor::TEXT, 6, '0'));
END;
$$;
COMMENT ON FUNCTION erp.siguiente_numero(TEXT) IS 'Siguiente número de documento, p. ej. siguiente_numero(''OP'') → OP-2026-000001.';

-- ── Parámetros ───────────────────────────────────────────────────────────────
CREATE TABLE erp.parametros (
  clave       TEXT PRIMARY KEY,
  valor       TEXT NOT NULL,
  descripcion TEXT,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TRIGGER parametros_set_updated_at BEFORE UPDATE ON erp.parametros
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.parametros IS 'Parámetros de negocio configurables, p. ej. IVA_PORCENTAJE = 15.';
