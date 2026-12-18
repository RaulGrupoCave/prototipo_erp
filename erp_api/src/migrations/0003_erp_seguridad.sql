-- 0003 — Seguridad (PLAN §3.1)

CREATE TABLE erp.roles (
  id         BIGSERIAL PRIMARY KEY,
  codigo     TEXT NOT NULL,
  nombre     TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT roles_codigo_uk UNIQUE (codigo),
  CONSTRAINT roles_codigo_ck CHECK (codigo IN ('ADMIN', 'VENDEDOR', 'CONTABILIDAD', 'FINANZAS', 'BODEGA'))
);
CREATE TRIGGER roles_set_updated_at BEFORE UPDATE ON erp.roles
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.roles IS 'Roles del sistema (D20): Admin, Vendedor, Contabilidad, Finanzas y Bodega.';

CREATE TABLE erp.permisos (
  id          BIGSERIAL PRIMARY KEY,
  codigo      TEXT NOT NULL,
  descripcion TEXT NOT NULL,
  created_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at  TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT permisos_codigo_uk UNIQUE (codigo)
);
CREATE TRIGGER permisos_set_updated_at BEFORE UPDATE ON erp.permisos
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.permisos IS 'Permisos atómicos que la API verifica (matriz de PLAN §2).';
COMMENT ON COLUMN erp.permisos.codigo IS 'Código estable usado por la API, p. ej. despacho.aprobar.';

CREATE TABLE erp.rol_permisos (
  rol_id     BIGINT NOT NULL REFERENCES erp.roles (id) ON DELETE CASCADE,
  permiso_id BIGINT NOT NULL REFERENCES erp.permisos (id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (rol_id, permiso_id)
);
CREATE INDEX rol_permisos_permiso_id_idx ON erp.rol_permisos (permiso_id);
CREATE TRIGGER rol_permisos_set_updated_at BEFORE UPDATE ON erp.rol_permisos
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.rol_permisos IS 'Permisos que otorga cada rol.';

CREATE TABLE erp.usuarios (
  id                BIGSERIAL PRIMARY KEY,
  username          TEXT NOT NULL,
  email             TEXT NOT NULL,
  nombre            TEXT NOT NULL,
  password_hash     TEXT NOT NULL,
  activo            BOOLEAN NOT NULL DEFAULT TRUE,
  intentos_fallidos INTEGER NOT NULL DEFAULT 0,
  ultimo_login      TIMESTAMPTZ,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT usuarios_username_uk UNIQUE (username),
  CONSTRAINT usuarios_username_minusculas_ck CHECK (username = lower(username) AND username <> ''),
  CONSTRAINT usuarios_email_ck CHECK (email LIKE '%_@_%'),
  CONSTRAINT usuarios_intentos_fallidos_ck CHECK (intentos_fallidos >= 0)
);
CREATE TRIGGER usuarios_set_updated_at BEFORE UPDATE ON erp.usuarios
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.usuarios IS 'Usuarios internos del ERP. Un usuario puede tener varios roles (D20).';
COMMENT ON COLUMN erp.usuarios.email IS 'Obligatorio: se usa para los avisos por correo (p. ej. al encargado de bodega, D13).';
COMMENT ON COLUMN erp.usuarios.password_hash IS 'Hash Argon2id. La contraseña nunca se guarda en texto plano.';
COMMENT ON COLUMN erp.usuarios.intentos_fallidos IS 'Intentos de login fallidos consecutivos; base del bloqueo tras N intentos.';

CREATE TABLE erp.usuario_roles (
  usuario_id BIGINT NOT NULL REFERENCES erp.usuarios (id) ON DELETE CASCADE,
  rol_id     BIGINT NOT NULL REFERENCES erp.roles (id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (usuario_id, rol_id)
);
CREATE INDEX usuario_roles_rol_id_idx ON erp.usuario_roles (rol_id);
CREATE TRIGGER usuario_roles_set_updated_at BEFORE UPDATE ON erp.usuario_roles
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.usuario_roles IS 'Roles de cada usuario. Sus permisos son la unión de los permisos de todos sus roles (D20).';

CREATE TABLE erp.sesiones (
  id                 BIGSERIAL PRIMARY KEY,
  usuario_id         BIGINT NOT NULL REFERENCES erp.usuarios (id) ON DELETE CASCADE,
  refresh_token_hash TEXT NOT NULL,
  expira_en          TIMESTAMPTZ NOT NULL,
  ip                 TEXT,
  user_agent         TEXT,
  revocada           BOOLEAN NOT NULL DEFAULT FALSE,
  created_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at         TIMESTAMPTZ NOT NULL DEFAULT now(),
  CONSTRAINT sesiones_refresh_token_hash_uk UNIQUE (refresh_token_hash)
);
CREATE INDEX sesiones_usuario_id_idx ON erp.sesiones (usuario_id);
CREATE TRIGGER sesiones_set_updated_at BEFORE UPDATE ON erp.sesiones
  FOR EACH ROW EXECUTE FUNCTION erp.set_updated_at();
COMMENT ON TABLE erp.sesiones IS 'Sesiones activas (refresh tokens). Permite revocar sesiones.';
COMMENT ON COLUMN erp.sesiones.refresh_token_hash IS 'Hash del refresh token; el token en claro nunca se guarda.';
