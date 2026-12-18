-- 0004 — Maestros (PLAN §3.2)

CREATE TABLE erp.tipos_cliente (
  id         BIGSERIAL PRIMARY KEY,
  nombre     TEXT NOT NULL,
  activo     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT tipos_cliente_nombre_uk UNIQUE (nombre)
);
CREATE TRIGGER tipos_cliente_set_updated_at BEFORE UPDATE ON erp.tipos_cliente
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.tipos_cliente IS 'Tipos de cliente que Contabilidad asigna al registrar al cliente.';

CREATE TABLE erp.bodegas (
  id                   BIGSERIAL PRIMARY KEY,
  codigo               TEXT NOT NULL,
  nombre               TEXT NOT NULL,
  direccion            TEXT,
  es_default           BOOLEAN NOT NULL DEFAULT FALSE,
  encargado_usuario_id BIGINT REFERENCES erp.usuarios (id),
  activo               BOOLEAN NOT NULL DEFAULT TRUE,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT bodegas_codigo_uk UNIQUE (codigo)
);
-- Solo puede existir UNA bodega por defecto.
CREATE UNIQUE INDEX bodegas_una_default_uk ON erp.bodegas (es_default) WHERE es_default;
CREATE INDEX bodegas_encargado_usuario_id_idx ON erp.bodegas (encargado_usuario_id);
CREATE TRIGGER bodegas_set_updated_at BEFORE UPDATE ON erp.bodegas
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.bodegas IS 'Bodegas de despacho. Una es la bodega por defecto; se pueden agregar más.';
COMMENT ON COLUMN erp.bodegas.es_default IS 'Bodega que se precarga al registrar al cliente. Solo una puede ser TRUE.';
COMMENT ON COLUMN erp.bodegas.encargado_usuario_id IS 'Usuario encargado: recibe notificación y correo cuando Finanzas aprueba un despacho (D13).';

CREATE TABLE erp.formas_pago (
  id         BIGSERIAL PRIMARY KEY,
  nombre     TEXT NOT NULL,
  activo     BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT formas_pago_nombre_uk UNIQUE (nombre)
);
CREATE TRIGGER formas_pago_set_updated_at BEFORE UPDATE ON erp.formas_pago
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.formas_pago IS 'Formas de pago que Finanzas elige al registrar un pago (D15).';

CREATE TABLE erp.clientes (
  id                   BIGSERIAL PRIMARY KEY,
  tipo_identificacion  TEXT NOT NULL,
  identificacion       TEXT NOT NULL,
  razon_social         TEXT NOT NULL,
  direccion            TEXT,
  ciudad               TEXT,
  email                TEXT NOT NULL,
  telefono             TEXT,
  descuento_porcentaje NUMERIC(5,2) NOT NULL DEFAULT 0,
  tipo_cliente_id      BIGINT REFERENCES erp.tipos_cliente (id),
  vendedor_id          BIGINT REFERENCES erp.usuarios (id),
  bodega_id            BIGINT REFERENCES erp.bodegas (id),
  estado               TEXT NOT NULL DEFAULT 'PRE_REGISTRO',
  sri_raw              JSONB,
  datos_corregidos     BOOLEAN NOT NULL DEFAULT FALSE,
  registrado_por       BIGINT REFERENCES erp.usuarios (id),
  registrado_en        TIMESTAMPTZ,
  created_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at           TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT clientes_identificacion_uk UNIQUE (identificacion),
  CONSTRAINT clientes_tipo_identificacion_ck CHECK (tipo_identificacion IN ('RUC', 'CEDULA')),
  CONSTRAINT clientes_identificacion_formato_ck CHECK (
    (tipo_identificacion = 'RUC' AND identificacion ~ '^[0-9]{13}$')
    OR (tipo_identificacion = 'CEDULA' AND identificacion ~ '^[0-9]{10}$')
  ),
  CONSTRAINT clientes_email_ck CHECK (email LIKE '%_@_%'),
  CONSTRAINT clientes_descuento_porcentaje_ck CHECK (descuento_porcentaje BETWEEN 0 AND 100),
  CONSTRAINT clientes_estado_ck CHECK (estado IN ('PRE_REGISTRO', 'REGISTRADO')),
  -- Un cliente REGISTRADO ya pasó por Contabilidad: tiene tipo, vendedor, bodega y quién lo registró.
  CONSTRAINT clientes_registro_completo_ck CHECK (
    estado = 'PRE_REGISTRO'
    OR (tipo_cliente_id IS NOT NULL AND vendedor_id IS NOT NULL AND bodega_id IS NOT NULL
        AND registrado_por IS NOT NULL AND registrado_en IS NOT NULL)
  )
);
CREATE INDEX clientes_tipo_cliente_id_idx ON erp.clientes (tipo_cliente_id);
CREATE INDEX clientes_vendedor_id_idx ON erp.clientes (vendedor_id);
CREATE INDEX clientes_bodega_id_idx ON erp.clientes (bodega_id);
CREATE TRIGGER clientes_set_updated_at BEFORE UPDATE ON erp.clientes
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();

COMMENT ON TABLE erp.clientes IS 'Clientes. El vendedor los crea en PRE_REGISTRO al cotizar; Contabilidad los pasa a REGISTRADO.';
COMMENT ON COLUMN erp.clientes.razon_social IS 'Razón social (RUC) o nombres y apellidos (cédula).';
COMMENT ON COLUMN erp.clientes.email IS 'Obligatorio: el SRI normalmente no lo devuelve y el vendedor debe ingresarlo (D8).';
COMMENT ON COLUMN erp.clientes.descuento_porcentaje IS '% de descuento de su última cotización aprobada; se precarga en las siguientes (D23).';
COMMENT ON COLUMN erp.clientes.vendedor_id IS 'Vendedor asignado. Se precarga con el de la sesión; solo Contabilidad/Admin lo cambian.';
COMMENT ON COLUMN erp.clientes.estado IS 'PRE_REGISTRO (creado por el vendedor) o REGISTRADO (revisado por Contabilidad).';
COMMENT ON COLUMN erp.clientes.sri_raw IS 'Respuesta original de la consulta al SRI, tal como llegó.';
COMMENT ON COLUMN erp.clientes.datos_corregidos IS 'TRUE si el vendedor corrigió lo que devolvió el SRI (D8).';
COMMENT ON COLUMN erp.clientes.registrado_por IS 'Usuario de Contabilidad que registró al cliente.';
