# Base de datos — diagrama entidad-relación y diccionario de datos

> **Archivo generado** a partir de la estructura real de PostgreSQL. No lo edites a mano:
> cambia una migración en `erp_api/src/migrations/` y ejecuta `pnpm db:migrate && pnpm db:docs`.
> Las descripciones salen de los `COMMENT ON` de las migraciones.

Motor: **PostgreSQL**. Esquemas: `catalogo` y `erp`. **36 tablas**, 371 columnas.

## Convenciones

- Llave primaria `id BIGSERIAL`, salvo tablas de relación (llave compuesta), `secuencias` y `parametros`.
- `created_at` y `updated_at` en todas las tablas (`updated_at` se actualiza solo, por disparador). Excepción: `erp.auditoria`, que es de solo inserción y solo tiene `created_at`. Donde el plan decía `creado_en` / `creada_en`, es `created_at`.
- Dinero `NUMERIC(12,2)`; porcentajes `NUMERIC(5,2)`. Todos los precios y costos incluyen IVA.
- Los valores fijos (estados, tipos) se validan con `CHECK`, no con tipos `ENUM`.
- **Referencias lógicas:** las columnas del esquema `erp` que apuntan al catálogo (`producto_id`, `proveedor_id`, `posi_box_origen_id`) **no tienen llave foránea**, porque en producción el catálogo vendrá del e-commerce. Por eso se guarda además un *snapshot* (SKU, nombre, proveedor, precio y costo).
- En los diagramas: línea continua = llave foránea; línea punteada = referencia lógica.

## Reglas de negocio reforzadas en la base

| Regla | Dónde |
|---|---|
| Máximo 4 unidades por Posi Box (D6) | Disparadores `*_max_unidades` en `catalogo.posi_box_preestablecida_items`, `erp.cotizacion_items` y `erp.orden_items` |
| No se despacha sin aprobación de Finanzas (D34) | Disparador `despachos_exigir_aprobacion` + máquina de estados de `erp.ordenes_pedido` |
| Estados de la orden solo avanzan por las transiciones del plan (§1.4) | Disparador `ordenes_pedido_validar_estado` |
| Una cotización aprobada o anulada ya no cambia de estado | Disparador `cotizaciones_validar_estado` |
| Las líneas de la orden son inmutables | Disparadores `orden_boxes_inmutable` y `orden_items_inmutable` |
| La auditoría no se edita ni se borra | Disparador `auditoria_solo_insercion` |
| Descuento entre 0 y 100 %; cantidades mayores a 0 | `CHECK` en clientes, cotizaciones, órdenes e ítems |
| Total a pagar = productos − descuento = base imponible + IVA (§1.5) | `CHECK` en cotizaciones, órdenes y líneas |
| Una sola bodega por defecto | Índice único parcial `bodegas_una_default_uk` |
| Una factura no se carga dos veces | `clave_acceso` única; `message_id` único en correos entrantes |
| Numeración `COT-AAAA-NNNNNN` / `OP-AAAA-NNNNNN` sin repetidos | Función `erp.siguiente_numero(codigo)` |

## Vista general de relaciones

```mermaid
erDiagram
  posi_box_preestablecidas ||--o{ posi_box_preestablecida_items : "posi_box_id"
  productos ||--o{ posi_box_preestablecida_items : "producto_id"
  proveedores ||--o{ productos : "proveedor_id"
  ordenes_pedido ||--o{ aprobaciones_despacho : "orden_id"
  usuarios ||--o{ aprobaciones_despacho : "usuario_id"
  usuarios |o--o{ archivos : "creado_por"
  usuarios |o--o{ auditoria : "usuario_id"
  usuarios |o--o{ bodegas : "encargado_usuario_id"
  bodegas |o--o{ clientes : "bodega_id"
  usuarios |o--o{ clientes : "registrado_por"
  tipos_cliente |o--o{ clientes : "tipo_cliente_id"
  usuarios |o--o{ clientes : "vendedor_id"
  archivos |o--o{ correos_salientes : "archivo_adjunto_id"
  ordenes_pedido ||--o{ correos_salientes : "orden_id"
  proveedores |o..o{ correos_salientes : "proveedor_id"
  cotizaciones ||--o{ cotizacion_boxes : "cotizacion_id"
  posi_box_preestablecidas |o..o{ cotizacion_boxes : "posi_box_origen_id"
  cotizacion_boxes |o--o{ cotizacion_items : "box_id, cotizacion_id"
  cotizaciones ||--o{ cotizacion_items : "cotizacion_id"
  productos ||..o{ cotizacion_items : "producto_id"
  proveedores ||..o{ cotizacion_items : "proveedor_id"
  clientes ||--o{ cotizaciones : "cliente_id"
  usuarios ||--o{ cotizaciones : "vendedor_id"
  bodegas ||--o{ despachos : "bodega_id"
  ordenes_pedido ||--o| despachos : "orden_id"
  usuarios ||--o{ despachos : "usuario_id"
  facturas_proveedor ||--o{ factura_proveedor_detalles : "factura_id"
  productos |o..o{ factura_proveedor_detalles : "producto_id"
  archivos |o--o{ facturas_proveedor : "archivo_pdf_id"
  archivos ||--o{ facturas_proveedor : "archivo_xml_id"
  correos_entrantes |o--o{ facturas_proveedor : "correo_entrante_id"
  ordenes_pedido |o--o{ facturas_proveedor : "orden_id"
  usuarios |o--o{ facturas_proveedor : "revisado_por"
  proveedores |o..o{ facturas_proveedor : "proveedor_id"
  usuarios ||--o{ notificaciones : "usuario_id"
  ordenes_pedido ||--o{ orden_boxes : "orden_id"
  posi_box_preestablecidas |o..o{ orden_boxes : "posi_box_origen_id"
  orden_boxes |o--o{ orden_items : "box_id, orden_id"
  ordenes_pedido ||--o{ orden_items : "orden_id"
  productos ||..o{ orden_items : "producto_id"
  proveedores ||..o{ orden_items : "proveedor_id"
  ordenes_pedido ||--o{ orden_partes_pago : "orden_id"
  archivos |o--o{ orden_proveedor_documentos : "archivo_pdf_id"
  ordenes_pedido ||--o{ orden_proveedor_documentos : "orden_id"
  proveedores ||..o{ orden_proveedor_documentos : "proveedor_id"
  archivos |o--o{ ordenes_pedido : "archivo_pdf_id"
  bodegas |o--o{ ordenes_pedido : "bodega_id"
  clientes ||--o{ ordenes_pedido : "cliente_id"
  cotizaciones ||--o| ordenes_pedido : "cotizacion_id"
  usuarios ||--o{ ordenes_pedido : "vendedor_id"
  archivos ||--o{ pagos : "comprobante_archivo_id"
  formas_pago ||--o{ pagos : "forma_pago_id"
  ordenes_pedido ||--o{ pagos : "orden_id"
  orden_partes_pago |o--o{ pagos : "parte_pago_id, orden_id"
  usuarios ||--o{ pagos : "registrado_por"
  ordenes_pedido ||--o{ revisiones_contables : "orden_id"
  usuarios ||--o{ revisiones_contables : "usuario_id"
  usuarios |o--o{ revisiones_contables : "vendedor_anterior_id"
  usuarios |o--o{ revisiones_contables : "vendedor_nuevo_id"
  permisos ||--o{ rol_permisos : "permiso_id"
  roles ||--o{ rol_permisos : "rol_id"
  usuarios ||--o{ sesiones : "usuario_id"
  roles ||--o{ usuario_roles : "rol_id"
  usuarios ||--o{ usuario_roles : "usuario_id"
```

## Catálogo (esquema `catalogo`)

Datos de ejemplo en el prototipo. En producción vendrán del e-commerce propio; el ERP solo los **lee** a través de `CatalogoProvider`.

```mermaid
erDiagram
  proveedores {
    bigint id PK
    text ruc UK
    text razon_social
    text email_pedidos
    text email_facturacion
    text telefono
    boolean activo
    timestamptz created_at
    timestamptz updated_at
  }
  productos {
    bigint id PK
    text sku UK
    text nombre
    text descripcion
    numeric precio_venta
    numeric costo_proveedor
    integer stock
    bigint proveedor_id FK
    text imagen_url
    boolean activo
    timestamptz created_at
    timestamptz updated_at
  }
  posi_box_preestablecidas {
    bigint id PK
    text codigo UK
    text nombre
    numeric precio_venta
    boolean activo
    timestamptz created_at
    timestamptz updated_at
  }
  posi_box_preestablecida_items {
    bigint posi_box_id PK, FK
    bigint producto_id PK, FK
    integer cantidad
    timestamptz created_at
    timestamptz updated_at
  }
  proveedores ||--o{ productos : "proveedor_id"
  posi_box_preestablecidas ||--o{ posi_box_preestablecida_items : "posi_box_id"
  productos ||--o{ posi_box_preestablecida_items : "producto_id"
```

### `catalogo.proveedores`

Proveedores. No son usuarios: reciben la orden por correo y envían su factura por correo.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('catalogo.proveedores_id_seq'::regclass)` |  |
| `ruc` | `text` | No |  | RUC de 13 dígitos; identifica al emisor de las facturas de proveedor. |
| `razon_social` | `text` | No |  |  |
| `email_pedidos` | `text` | No |  | Correo al que se envía la orden de pedido con sus productos (D26). |
| `email_facturacion` | `text` | Sí |  | Correo desde el que el proveedor envía sus facturas (informativo). |
| `telefono` | `text` | Sí |  |  |
| `activo` | `boolean` | No | `true` |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `proveedores_ruc_uk`: `ruc`
- **Regla** `proveedores_ruc_formato_ck`: `CHECK ((ruc ~ '^[0-9]{13}$'::text))`

### `catalogo.productos`

Productos vendibles. Cada producto tiene un solo proveedor (D3).

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('catalogo.productos_id_seq'::regclass)` |  |
| `sku` | `text` | No |  |  |
| `nombre` | `text` | No |  |  |
| `descripcion` | `text` | Sí |  |  |
| `precio_venta` | `numeric(12,2)` | No |  | Precio de venta unitario CON IVA incluido (D4). No editable por el vendedor. |
| `costo_proveedor` | `numeric(12,2)` | No |  | Valor acordado con el proveedor, CON IVA incluido (D17, D31). Distinto del precio de venta. |
| `stock` | `integer` | No | `0` | Unidades disponibles. Con stock <= 0 el producto no aparece en el buscador (D9). El ERP no lo reserva ni descuenta. |
| `proveedor_id` | `bigint` | No |  | Proveedor único del producto (D3). |
| `imagen_url` | `text` | Sí |  |  |
| `activo` | `boolean` | No | `true` |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `productos_sku_uk`: `sku`
- **Llave foránea:** `proveedor_id` → `catalogo.proveedores` (`id`)
- **Regla** `productos_costo_proveedor_ck`: `CHECK ((costo_proveedor >= (0)::numeric))`
- **Regla** `productos_precio_venta_ck`: `CHECK ((precio_venta >= (0)::numeric))`
- **Regla** `productos_stock_ck`: `CHECK ((stock >= 0))`
- **Índice:** `productos_proveedor_id_idx (proveedor_id)`

### `catalogo.posi_box_preestablecidas`

Posi Box definidas en el catálogo con contenido y precio fijos (D7, D22).

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('catalogo.posi_box_preestablecidas_id_seq'::regclass)` |  |
| `codigo` | `text` | No |  |  |
| `nombre` | `text` | No |  |  |
| `precio_venta` | `numeric(12,2)` | No |  | Precio fijo de la box completa, CON IVA incluido. |
| `activo` | `boolean` | No | `true` |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `posi_box_preestablecidas_codigo_uk`: `codigo`
- **Regla** `posi_box_preestablecidas_precio_ck`: `CHECK ((precio_venta >= (0)::numeric))`

### `catalogo.posi_box_preestablecida_items`

Contenido de cada Posi Box preestablecida. La suma de cantidades no puede pasar de 4 (D6).

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `posi_box_id` | `bigint` | No |  |  |
| `producto_id` | `bigint` | No |  |  |
| `cantidad` | `integer` | No |  | Unidades de ese producto dentro de la box (los repetidos cuentan por unidad). |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `posi_box_id`, `producto_id`
- **Llave foránea:** `posi_box_id` → `catalogo.posi_box_preestablecidas` (`id`) — al borrar: CASCADE
- **Llave foránea:** `producto_id` → `catalogo.productos` (`id`)
- **Regla** `posi_box_preestablecida_items_cantidad_ck`: `CHECK (((cantidad >= 1) AND (cantidad <= 4)))`
- **Índice:** `posi_box_preestablecida_items_producto_id_idx (producto_id)`
- **Disparador** `posi_box_preestablecida_items_max_unidades`: AFTER INSERT OR UPDATE → `catalogo.posi_box_validar_max_unidades()`

## Seguridad

Usuarios, roles y permisos. Un usuario puede tener varios roles (D20).

```mermaid
erDiagram
  roles {
    bigint id PK
    text codigo UK
    text nombre
    timestamptz created_at
    timestamptz updated_at
  }
  permisos {
    bigint id PK
    text codigo UK
    text descripcion
    timestamptz created_at
    timestamptz updated_at
  }
  rol_permisos {
    bigint rol_id PK, FK
    bigint permiso_id PK, FK
    timestamptz created_at
    timestamptz updated_at
  }
  usuarios {
    bigint id PK
    text username UK
    text email
    text nombre
    text password_hash
    boolean activo
    integer intentos_fallidos
    timestamptz ultimo_login
    timestamptz created_at
    timestamptz updated_at
    text telefono
  }
  usuario_roles {
    bigint usuario_id PK, FK
    bigint rol_id PK, FK
    timestamptz created_at
    timestamptz updated_at
  }
  sesiones {
    bigint id PK
    bigint usuario_id FK
    text refresh_token_hash UK
    timestamptz expira_en
    text ip
    text user_agent
    boolean revocada
    timestamptz created_at
    timestamptz updated_at
  }
  permisos ||--o{ rol_permisos : "permiso_id"
  roles ||--o{ rol_permisos : "rol_id"
  roles ||--o{ usuario_roles : "rol_id"
  usuarios ||--o{ usuario_roles : "usuario_id"
  usuarios ||--o{ sesiones : "usuario_id"
```

### `erp.roles`

Roles del sistema (D20): Admin, Vendedor, Contabilidad, Finanzas y Bodega.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.roles_id_seq'::regclass)` |  |
| `codigo` | `text` | No |  | Valores: `ADMIN`, `VENDEDOR`, `CONTABILIDAD`, `FINANZAS`, `BODEGA`. |
| `nombre` | `text` | No |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `roles_codigo_uk`: `codigo`
- **Regla** `roles_codigo_ck`: `CHECK ((codigo = ANY (ARRAY['ADMIN'::text, 'VENDEDOR'::text, 'CONTABILIDAD'::text, 'FINANZAS'::text, 'BODEGA'::text])))`

### `erp.permisos`

Permisos atómicos que la API verifica (matriz de PLAN §2).

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.permisos_id_seq'::regclass)` |  |
| `codigo` | `text` | No |  | Código estable usado por la API, p. ej. despacho.aprobar. |
| `descripcion` | `text` | No |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `permisos_codigo_uk`: `codigo`

### `erp.rol_permisos`

Permisos que otorga cada rol.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `rol_id` | `bigint` | No |  |  |
| `permiso_id` | `bigint` | No |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `rol_id`, `permiso_id`
- **Llave foránea:** `permiso_id` → `erp.permisos` (`id`) — al borrar: CASCADE
- **Llave foránea:** `rol_id` → `erp.roles` (`id`) — al borrar: CASCADE
- **Índice:** `rol_permisos_permiso_id_idx (permiso_id)`

### `erp.usuarios`

Usuarios internos del ERP. Un usuario puede tener varios roles (D20).

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.usuarios_id_seq'::regclass)` |  |
| `username` | `text` | No |  |  |
| `email` | `text` | No |  | Obligatorio: se usa para los avisos por correo (p. ej. al encargado de bodega, D13). |
| `nombre` | `text` | No |  |  |
| `password_hash` | `text` | No |  | Hash Argon2id. La contraseña nunca se guarda en texto plano. |
| `activo` | `boolean` | No | `true` |  |
| `intentos_fallidos` | `integer` | No | `0` | Intentos de login fallidos consecutivos; base del bloqueo tras N intentos. |
| `ultimo_login` | `timestamp with time zone` | Sí |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |
| `telefono` | `text` | Sí |  | Teléfono que sale en la proforma cuando el usuario es el vendedor. |

- **Llave primaria:** `id`
- **Única** `usuarios_username_uk`: `username`
- **Regla** `usuarios_email_ck`: `CHECK ((email ~~ '%_@_%'::text))`
- **Regla** `usuarios_intentos_fallidos_ck`: `CHECK ((intentos_fallidos >= 0))`
- **Regla** `usuarios_username_minusculas_ck`: `CHECK (((username = lower(username)) AND (username <> ''::text)))`

### `erp.usuario_roles`

Roles de cada usuario. Sus permisos son la unión de los permisos de todos sus roles (D20).

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `usuario_id` | `bigint` | No |  |  |
| `rol_id` | `bigint` | No |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `usuario_id`, `rol_id`
- **Llave foránea:** `rol_id` → `erp.roles` (`id`)
- **Llave foránea:** `usuario_id` → `erp.usuarios` (`id`) — al borrar: CASCADE
- **Índice:** `usuario_roles_rol_id_idx (rol_id)`

### `erp.sesiones`

Sesiones activas (refresh tokens). Permite revocar sesiones.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.sesiones_id_seq'::regclass)` |  |
| `usuario_id` | `bigint` | No |  |  |
| `refresh_token_hash` | `text` | No |  | Hash del refresh token; el token en claro nunca se guarda. |
| `expira_en` | `timestamp with time zone` | No |  |  |
| `ip` | `text` | Sí |  |  |
| `user_agent` | `text` | Sí |  |  |
| `revocada` | `boolean` | No | `false` |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `sesiones_refresh_token_hash_uk`: `refresh_token_hash`
- **Llave foránea:** `usuario_id` → `erp.usuarios` (`id`) — al borrar: CASCADE
- **Índice:** `sesiones_usuario_id_idx (usuario_id)`

## Maestros

Tablas de referencia y clientes.

```mermaid
erDiagram
  tipos_cliente {
    bigint id PK
    text nombre UK
    boolean activo
    timestamptz created_at
    timestamptz updated_at
  }
  bodegas {
    bigint id PK
    text codigo UK
    text nombre
    text direccion
    boolean es_default
    bigint encargado_usuario_id FK
    boolean activo
    timestamptz created_at
    timestamptz updated_at
  }
  formas_pago {
    bigint id PK
    text nombre UK
    boolean activo
    timestamptz created_at
    timestamptz updated_at
  }
  clientes {
    bigint id PK
    text tipo_identificacion
    text identificacion UK
    text razon_social
    text direccion
    text ciudad
    text email
    text telefono
    numeric descuento_porcentaje
    bigint tipo_cliente_id FK
    bigint vendedor_id FK
    bigint bodega_id FK
    text estado
    jsonb sri_raw
    boolean datos_corregidos
    bigint registrado_por FK
    timestamptz registrado_en
    timestamptz created_at
    timestamptz updated_at
    text contacto
  }
  usuarios |o--o{ bodegas : "encargado_usuario_id"
  bodegas |o--o{ clientes : "bodega_id"
  usuarios |o--o{ clientes : "registrado_por"
  tipos_cliente |o--o{ clientes : "tipo_cliente_id"
  usuarios |o--o{ clientes : "vendedor_id"
```

### `erp.tipos_cliente`

Tipos de cliente que Contabilidad asigna al registrar al cliente.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.tipos_cliente_id_seq'::regclass)` |  |
| `nombre` | `text` | No |  |  |
| `activo` | `boolean` | No | `true` |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `tipos_cliente_nombre_uk`: `nombre`

### `erp.bodegas`

Bodegas de despacho. Una es la bodega por defecto; se pueden agregar más.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.bodegas_id_seq'::regclass)` |  |
| `codigo` | `text` | No |  |  |
| `nombre` | `text` | No |  |  |
| `direccion` | `text` | Sí |  |  |
| `es_default` | `boolean` | No | `false` | Bodega que se precarga al registrar al cliente. Solo una puede ser TRUE. |
| `encargado_usuario_id` | `bigint` | Sí |  | Usuario encargado: recibe notificación y correo cuando Finanzas aprueba un despacho (D13). |
| `activo` | `boolean` | No | `true` |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `bodegas_codigo_uk`: `codigo`
- **Llave foránea:** `encargado_usuario_id` → `erp.usuarios` (`id`)
- **Índice:** `bodegas_encargado_usuario_id_idx (encargado_usuario_id)`
- **Índice único:** `bodegas_una_default_uk (es_default) WHERE es_default`

### `erp.formas_pago`

Formas de pago que Finanzas elige al registrar un pago (D15).

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.formas_pago_id_seq'::regclass)` |  |
| `nombre` | `text` | No |  |  |
| `activo` | `boolean` | No | `true` |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `formas_pago_nombre_uk`: `nombre`

### `erp.clientes`

Clientes. El vendedor los crea en PRE_REGISTRO al cotizar; Contabilidad los pasa a REGISTRADO.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.clientes_id_seq'::regclass)` |  |
| `tipo_identificacion` | `text` | No |  | Valores: `RUC`, `CEDULA`. |
| `identificacion` | `text` | No |  |  |
| `razon_social` | `text` | No |  | Razón social (RUC) o nombres y apellidos (cédula). |
| `direccion` | `text` | Sí |  |  |
| `ciudad` | `text` | Sí |  |  |
| `email` | `text` | No |  | Obligatorio: el SRI normalmente no lo devuelve y el vendedor debe ingresarlo (D8). |
| `telefono` | `text` | Sí |  |  |
| `descuento_porcentaje` | `numeric(5,2)` | No | `0` | % de descuento de su última cotización aprobada; se precarga en las siguientes (D23). |
| `tipo_cliente_id` | `bigint` | Sí |  |  |
| `vendedor_id` | `bigint` | Sí |  | Vendedor asignado. Se precarga con el de la sesión; solo Contabilidad/Admin lo cambian. |
| `bodega_id` | `bigint` | Sí |  |  |
| `estado` | `text` | No | `'PRE_REGISTRO'::text` | PRE_REGISTRO (creado por el vendedor) o REGISTRADO (revisado por Contabilidad). Valores: `PRE_REGISTRO`, `REGISTRADO`. |
| `sri_raw` | `jsonb` | Sí |  | Respuesta original de la consulta al SRI, tal como llegó. |
| `datos_corregidos` | `boolean` | No | `false` | TRUE si el vendedor corrigió lo que devolvió el SRI (D8). |
| `registrado_por` | `bigint` | Sí |  | Usuario de Contabilidad que registró al cliente. |
| `registrado_en` | `timestamp with time zone` | Sí |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |
| `contacto` | `text` | Sí |  | Persona de contacto. Se precarga con el representante legal que informa el SRI; el vendedor puede cambiarla. |

- **Llave primaria:** `id`
- **Única** `clientes_identificacion_uk`: `identificacion`
- **Llave foránea:** `bodega_id` → `erp.bodegas` (`id`)
- **Llave foránea:** `registrado_por` → `erp.usuarios` (`id`)
- **Llave foránea:** `tipo_cliente_id` → `erp.tipos_cliente` (`id`)
- **Llave foránea:** `vendedor_id` → `erp.usuarios` (`id`)
- **Regla** `clientes_descuento_porcentaje_ck`: `CHECK (((descuento_porcentaje >= (0)::numeric) AND (descuento_porcentaje <= (100)::numeric)))`
- **Regla** `clientes_email_ck`: `CHECK ((email ~~ '%_@_%'::text))`
- **Regla** `clientes_estado_ck`: `CHECK ((estado = ANY (ARRAY['PRE_REGISTRO'::text, 'REGISTRADO'::text])))`
- **Regla** `clientes_identificacion_formato_ck`: `CHECK ((((tipo_identificacion = 'RUC'::text) AND (identificacion ~ '^[0-9]{13}$'::text)) OR ((tipo_identificacion = 'CEDULA'::text) AND (identificacion ~ '^[0-9]{10}$'::text))))`
- **Regla** `clientes_registro_completo_ck`: `CHECK (((estado = 'PRE_REGISTRO'::text) OR ((tipo_cliente_id IS NOT NULL) AND (vendedor_id IS NOT NULL) AND (bodega_id IS NOT NULL) AND (registrado_por IS NOT NULL) AND (registrado_en IS NOT NULL))))`
- **Regla** `clientes_tipo_identificacion_ck`: `CHECK ((tipo_identificacion = ANY (ARRAY['RUC'::text, 'CEDULA'::text])))`
- **Índice:** `clientes_bodega_id_idx (bodega_id)`
- **Índice:** `clientes_tipo_cliente_id_idx (tipo_cliente_id)`
- **Índice:** `clientes_vendedor_id_idx (vendedor_id)`

## Ventas

Cotizaciones y órdenes de pedido. Las líneas de la orden son una copia inmutable de las de la cotización.

```mermaid
erDiagram
  cotizaciones {
    bigint id PK
    text numero UK
    bigint cliente_id FK
    bigint vendedor_id FK
    text estado
    numeric descuento_porcentaje
    numeric total_productos
    numeric descuento_total
    numeric base_imponible
    numeric iva_porcentaje
    numeric iva_total
    numeric total_pagar
    text observacion
    timestamptz aprobada_en
    timestamptz created_at
    timestamptz updated_at
    integer vigencia_dias
    text forma_pago
    integer credito_meses
    text medio_pago
    text plazo_entrega
  }
  cotizacion_boxes {
    bigint id PK
    bigint cotizacion_id FK
    text tipo
    bigint posi_box_origen_id FK
    text nombre
    integer cantidad
    numeric precio_unitario
    numeric precio_referencia
    numeric total_linea
    numeric descuento_linea
    numeric base_linea
    numeric iva_linea
    integer posicion
    timestamptz created_at
    timestamptz updated_at
  }
  cotizacion_items {
    bigint id PK
    bigint cotizacion_id FK
    bigint box_id FK
    bigint producto_id FK
    text sku
    text nombre
    bigint proveedor_id FK
    text proveedor_ruc
    text proveedor_nombre
    text proveedor_email
    integer cantidad
    numeric precio_unitario
    numeric costo_unitario
    numeric total_linea
    numeric descuento_linea
    numeric base_linea
    numeric iva_linea
    timestamptz created_at
    timestamptz updated_at
    text descripcion
    text imagen_url
  }
  ordenes_pedido {
    bigint id PK
    text numero UK
    bigint cotizacion_id FK, UK
    bigint cliente_id FK
    bigint vendedor_id FK
    bigint bodega_id FK
    text estado
    numeric descuento_porcentaje
    numeric total_productos
    numeric descuento_total
    numeric base_imponible
    numeric iva_porcentaje
    numeric iva_total
    numeric total_pagar
    text condicion_pago
    bigint archivo_pdf_id FK
    timestamptz created_at
    timestamptz updated_at
  }
  orden_proveedor_documentos {
    bigint id PK
    bigint orden_id FK
    bigint proveedor_id FK
    bigint archivo_pdf_id FK
    numeric total_costo_esperado
    timestamptz created_at
    timestamptz updated_at
  }
  orden_boxes {
    bigint id PK
    bigint orden_id FK
    text tipo
    bigint posi_box_origen_id FK
    text nombre
    integer cantidad
    numeric precio_unitario
    numeric precio_referencia
    numeric total_linea
    numeric descuento_linea
    numeric base_linea
    numeric iva_linea
    integer posicion
    timestamptz created_at
    timestamptz updated_at
  }
  orden_items {
    bigint id PK
    bigint orden_id FK
    bigint box_id FK
    bigint producto_id FK
    text sku
    text nombre
    bigint proveedor_id FK
    text proveedor_ruc
    text proveedor_nombre
    text proveedor_email
    integer cantidad
    numeric precio_unitario
    numeric costo_unitario
    numeric total_linea
    numeric descuento_linea
    numeric base_linea
    numeric iva_linea
    timestamptz created_at
    timestamptz updated_at
  }
  clientes ||--o{ cotizaciones : "cliente_id"
  usuarios ||--o{ cotizaciones : "vendedor_id"
  cotizaciones ||--o{ cotizacion_boxes : "cotizacion_id"
  posi_box_preestablecidas |o..o{ cotizacion_boxes : "posi_box_origen_id"
  cotizacion_boxes |o--o{ cotizacion_items : "box_id, cotizacion_id"
  cotizaciones ||--o{ cotizacion_items : "cotizacion_id"
  productos ||..o{ cotizacion_items : "producto_id"
  proveedores ||..o{ cotizacion_items : "proveedor_id"
  archivos |o--o{ ordenes_pedido : "archivo_pdf_id"
  bodegas |o--o{ ordenes_pedido : "bodega_id"
  clientes ||--o{ ordenes_pedido : "cliente_id"
  cotizaciones ||--o| ordenes_pedido : "cotizacion_id"
  usuarios ||--o{ ordenes_pedido : "vendedor_id"
  archivos |o--o{ orden_proveedor_documentos : "archivo_pdf_id"
  ordenes_pedido ||--o{ orden_proveedor_documentos : "orden_id"
  proveedores ||..o{ orden_proveedor_documentos : "proveedor_id"
  ordenes_pedido ||--o{ orden_boxes : "orden_id"
  posi_box_preestablecidas |o..o{ orden_boxes : "posi_box_origen_id"
  orden_boxes |o--o{ orden_items : "box_id, orden_id"
  ordenes_pedido ||--o{ orden_items : "orden_id"
  productos ||..o{ orden_items : "producto_id"
  proveedores ||..o{ orden_items : "proveedor_id"
```

### `erp.cotizaciones`

Cotización del vendedor. Editable solo en COT_BORRADOR; al aprobarse genera una orden de pedido.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.cotizaciones_id_seq'::regclass)` |  |
| `numero` | `text` | No |  | Número COT-AAAA-NNNNNN (erp.siguiente_numero). |
| `cliente_id` | `bigint` | No |  |  |
| `vendedor_id` | `bigint` | No |  | Vendedor de la sesión que la creó. Un vendedor solo ve las suyas (D21). |
| `estado` | `text` | No | `'COT_BORRADOR'::text` | COT_BORRADOR → COT_APROBADA \| COT_ANULADA. Valores: `COT_BORRADOR`, `COT_APROBADA`, `COT_ANULADA`. |
| `descuento_porcentaje` | `numeric(5,2)` | No | `0` | Descuento en % aplicado a todas las líneas (D5). Se precarga del cliente (D23). |
| `total_productos` | `numeric(12,2)` | No | `0` | Suma de total_linea de todas las líneas (precios con IVA, antes de descuento). |
| `descuento_total` | `numeric(12,2)` | No | `0` | Suma de descuento_linea. |
| `base_imponible` | `numeric(12,2)` | No | `0` | Suma de base_linea (valor sin IVA). |
| `iva_porcentaje` | `numeric(5,2)` | No |  | IVA vigente al crearla (copia del parámetro IVA_PORCENTAJE). |
| `iva_total` | `numeric(12,2)` | No | `0` | Suma de iva_linea (redondeo por línea, D24). |
| `total_pagar` | `numeric(12,2)` | No | `0` | total_productos − descuento_total = base_imponible + iva_total. |
| `observacion` | `text` | Sí |  |  |
| `aprobada_en` | `timestamp with time zone` | Sí |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |
| `vigencia_dias` | `integer` | Sí |  | Días de validez de la proforma, contados desde su fecha de emisión. |
| `forma_pago` | `text` | Sí |  | Forma de pago que PROPONE el vendedor. La definitiva la aprueba Contabilidad (`ordenes_pedido.condicion_pago`, D28). Valores: `CONTADO`, `CREDITO`. |
| `credito_meses` | `integer` | Sí |  | Meses de crédito propuestos; solo con forma_pago = CREDITO. |
| `medio_pago` | `text` | Sí |  | Medio de pago informado al cliente. Es informativo: el real se registra en cada pago. Valores: `TRANSFERENCIA`, `TARJETA`, `EFECTIVO`, `OTRO`. |
| `plazo_entrega` | `text` | Sí |  | Plazo de entrega ofrecido al cliente, en texto libre. |

- **Llave primaria:** `id`
- **Única** `cotizaciones_numero_uk`: `numero`
- **Llave foránea:** `cliente_id` → `erp.clientes` (`id`)
- **Llave foránea:** `vendedor_id` → `erp.usuarios` (`id`)
- **Regla** `cotizaciones_aprobada_en_ck`: `CHECK (((estado = 'COT_APROBADA'::text) = (aprobada_en IS NOT NULL)))`
- **Regla** `cotizaciones_credito_completo_ck`: `CHECK (((NOT (forma_pago IS DISTINCT FROM 'CREDITO'::text)) = (credito_meses IS NOT NULL)))`
- **Regla** `cotizaciones_credito_meses_ck`: `CHECK ((credito_meses > 0))`
- **Regla** `cotizaciones_descuento_porcentaje_ck`: `CHECK (((descuento_porcentaje >= (0)::numeric) AND (descuento_porcentaje <= (100)::numeric)))`
- **Regla** `cotizaciones_desglose_iva_ck`: `CHECK (((base_imponible + iva_total) = total_pagar))`
- **Regla** `cotizaciones_estado_ck`: `CHECK ((estado = ANY (ARRAY['COT_BORRADOR'::text, 'COT_APROBADA'::text, 'COT_ANULADA'::text])))`
- **Regla** `cotizaciones_forma_pago_ck`: `CHECK ((forma_pago = ANY (ARRAY['CONTADO'::text, 'CREDITO'::text])))`
- **Regla** `cotizaciones_iva_porcentaje_ck`: `CHECK (((iva_porcentaje >= (0)::numeric) AND (iva_porcentaje <= (100)::numeric)))`
- **Regla** `cotizaciones_medio_pago_ck`: `CHECK ((medio_pago = ANY (ARRAY['TRANSFERENCIA'::text, 'TARJETA'::text, 'EFECTIVO'::text, 'OTRO'::text])))`
- **Regla** `cotizaciones_montos_ck`: `CHECK (((total_productos >= (0)::numeric) AND (descuento_total >= (0)::numeric) AND (base_imponible >= (0)::numeric) AND (iva_total >= (0)::numeric) AND (total_pagar >= (0)::numeric)))`
- **Regla** `cotizaciones_numero_formato_ck`: `CHECK ((numero ~ '^COT-[0-9]{4}-[0-9]{6}$'::text))`
- **Regla** `cotizaciones_total_pagar_ck`: `CHECK ((total_pagar = (total_productos - descuento_total)))`
- **Regla** `cotizaciones_vigencia_dias_ck`: `CHECK (((vigencia_dias >= 1) AND (vigencia_dias <= 365)))`
- **Índice:** `cotizaciones_cliente_id_idx (cliente_id)`
- **Índice:** `cotizaciones_estado_idx (estado)`
- **Índice:** `cotizaciones_vendedor_id_idx (vendedor_id)`
- **Disparador** `cotizaciones_validar_estado`: BEFORE INSERT OR UPDATE OF estado → `erp.cotizaciones_validar_estado()`

### `erp.cotizacion_boxes`

Posi Box incluidas en una cotización. Cada box es una línea de la cotización.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.cotizacion_boxes_id_seq'::regclass)` |  |
| `cotizacion_id` | `bigint` | No |  |  |
| `tipo` | `text` | No |  | PREESTABLECIDA (contenido y precio fijos) o PERSONALIZADA (precio escrito por el vendedor). Valores: `PREESTABLECIDA`, `PERSONALIZADA`. |
| `posi_box_origen_id` | `bigint` | Sí |  | Referencia lógica a catalogo.posi_box_preestablecidas: la preestablecida elegida, o de la que salió una personalizada (D22). |
| `nombre` | `text` | No |  |  |
| `cantidad` | `integer` | No | `1` | Número de boxes iguales (D6). |
| `precio_unitario` | `numeric(12,2)` | No |  | Precio por box completa, CON IVA (D25). Editable solo si es PERSONALIZADA. |
| `precio_referencia` | `numeric(12,2)` | No |  | Suma de los precios de venta de sus productos; solo referencia para el vendedor. |
| `total_linea` | `numeric(12,2)` | No |  | precio_unitario × cantidad. |
| `descuento_linea` | `numeric(12,2)` | No |  | redondear(total_linea × descuento % / 100, 2). |
| `base_linea` | `numeric(12,2)` | No |  | redondear((total_linea − descuento_linea) / (1 + IVA), 2). |
| `iva_linea` | `numeric(12,2)` | No |  | (total_linea − descuento_linea) − base_linea. |
| `posicion` | `integer` | No | `0` | Orden de la box dentro de la cotización. |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `cotizacion_boxes_id_cotizacion_uk`: `id`, `cotizacion_id`
- **Llave foránea:** `cotizacion_id` → `erp.cotizaciones` (`id`) — al borrar: CASCADE
- **Referencia lógica (sin llave foránea):** `posi_box_origen_id` → `catalogo.posi_box_preestablecidas`
- **Regla** `cotizacion_boxes_cantidad_ck`: `CHECK ((cantidad > 0))`
- **Regla** `cotizacion_boxes_desglose_ck`: `CHECK (((base_linea + iva_linea) = (total_linea - descuento_linea)))`
- **Regla** `cotizacion_boxes_montos_ck`: `CHECK (((precio_unitario >= (0)::numeric) AND (precio_referencia >= (0)::numeric) AND (total_linea >= (0)::numeric) AND (descuento_linea >= (0)::numeric) AND (base_linea >= (0)::numeric) AND (iva_linea >= (0)::numeric)))`
- **Regla** `cotizacion_boxes_origen_ck`: `CHECK (((tipo = 'PERSONALIZADA'::text) OR (posi_box_origen_id IS NOT NULL)))`
- **Regla** `cotizacion_boxes_tipo_ck`: `CHECK ((tipo = ANY (ARRAY['PREESTABLECIDA'::text, 'PERSONALIZADA'::text])))`
- **Regla** `cotizacion_boxes_total_linea_ck`: `CHECK ((total_linea = (precio_unitario * (cantidad)::numeric)))`
- **Índice:** `cotizacion_boxes_cotizacion_id_idx (cotizacion_id)`

### `erp.cotizacion_items`

Productos de la cotización: individuales (box_id NULL) o contenido de una Posi Box.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.cotizacion_items_id_seq'::regclass)` |  |
| `cotizacion_id` | `bigint` | No |  |  |
| `box_id` | `bigint` | Sí |  | NULL = producto individual (es una línea). Con valor = va dentro de esa Posi Box. |
| `producto_id` | `bigint` | No |  | Referencia lógica a catalogo.productos. |
| `sku` | `text` | No |  | Snapshot del SKU. |
| `nombre` | `text` | No |  | Snapshot del nombre del producto. |
| `proveedor_id` | `bigint` | No |  | Referencia lógica a catalogo.proveedores. |
| `proveedor_ruc` | `text` | No |  | Snapshot del RUC del proveedor. |
| `proveedor_nombre` | `text` | No |  | Snapshot de la razón social del proveedor. |
| `proveedor_email` | `text` | No |  | Snapshot del correo de pedidos del proveedor. |
| `cantidad` | `integer` | No |  | Unidades. Dentro de una box, unidades por cada box (máx. 4 en total por box). |
| `precio_unitario` | `numeric(12,2)` | No |  | Snapshot del precio de venta CON IVA. |
| `costo_unitario` | `numeric(12,2)` | No |  | Snapshot del costo acordado con el proveedor, CON IVA (D17). |
| `total_linea` | `numeric(12,2)` | Sí |  | Solo individuales: precio_unitario × cantidad. |
| `descuento_linea` | `numeric(12,2)` | Sí |  | Solo individuales: redondear(total_linea × descuento % / 100, 2). |
| `base_linea` | `numeric(12,2)` | Sí |  | Solo individuales: valor sin IVA de la línea. |
| `iva_linea` | `numeric(12,2)` | Sí |  | Solo individuales: IVA de la línea. |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |
| `descripcion` | `text` | Sí |  | Descripción del catálogo al guardar la cotización (snapshot). |
| `imagen_url` | `text` | Sí |  | Dirección de la imagen del catálogo al guardar la cotización (snapshot). |

- **Llave primaria:** `id`
- **Llave foránea:** `box_id`, `cotizacion_id` → `erp.cotizacion_boxes` (`id`, `cotizacion_id`) — al borrar: CASCADE
- **Llave foránea:** `cotizacion_id` → `erp.cotizaciones` (`id`) — al borrar: CASCADE
- **Referencia lógica (sin llave foránea):** `producto_id` → `catalogo.productos`
- **Referencia lógica (sin llave foránea):** `proveedor_id` → `catalogo.proveedores`
- **Regla** `cotizacion_items_cantidad_ck`: `CHECK ((cantidad > 0))`
- **Regla** `cotizacion_items_linea_ck`: `CHECK ((((box_id IS NULL) AND (total_linea IS NOT NULL) AND (descuento_linea IS NOT NULL) AND (base_linea IS NOT NULL) AND (iva_linea IS NOT NULL) AND (total_linea = (precio_unitario * (cantidad)::numeric)) AND ((base_linea + iva_linea) = (total_linea - descuento_linea))) OR ((box_id IS NOT NULL) AND (total_linea IS NULL) AND (descuento_linea IS NULL) AND (base_linea IS NULL) AND (iva_linea IS NULL))))`
- **Regla** `cotizacion_items_precios_ck`: `CHECK (((precio_unitario >= (0)::numeric) AND (costo_unitario >= (0)::numeric)))`
- **Índice:** `cotizacion_items_cotizacion_id_idx (cotizacion_id)`
- **Índice único:** `cotizacion_items_en_box_uk (box_id, producto_id) WHERE (box_id IS NOT NULL)`
- **Índice único:** `cotizacion_items_individual_uk (cotizacion_id, producto_id) WHERE (box_id IS NULL)`
- **Índice:** `cotizacion_items_producto_id_idx (producto_id)`
- **Disparador** `cotizacion_items_max_unidades`: AFTER INSERT OR UPDATE → `erp.cotizacion_items_validar_max_unidades()`

### `erp.ordenes_pedido`

Orden de pedido: cotización aprobada. Sus líneas son una copia inmutable de la cotización.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.ordenes_pedido_id_seq'::regclass)` |  |
| `numero` | `text` | No |  | Número OP-AAAA-NNNNNN; el proveedor lo cita en "Información adicional" de su factura (D16). |
| `cotizacion_id` | `bigint` | No |  | Cotización de origen (una orden por cotización). |
| `cliente_id` | `bigint` | No |  |  |
| `vendedor_id` | `bigint` | No |  | Vendedor de la orden; Contabilidad puede cambiarlo al registrar al cliente. |
| `bodega_id` | `bigint` | Sí |  | Bodega que despacha; la asigna Contabilidad (se precarga la bodega por defecto). |
| `estado` | `text` | No | `'OP_ENVIADA'::text` | OP_ENVIADA → OP_CLIENTE_REGISTRADO → OP_DESPACHO_APROBADO \| OP_DESPACHO_RECHAZADO → OP_DESPACHADA. Valores: `OP_ENVIADA`, `OP_CLIENTE_REGISTRADO`, `OP_DESPACHO_APROBADO`, `OP_DESPACHO_RECHAZADO`, `OP_DESPACHADA`. |
| `descuento_porcentaje` | `numeric(5,2)` | No |  |  |
| `total_productos` | `numeric(12,2)` | No |  |  |
| `descuento_total` | `numeric(12,2)` | No |  |  |
| `base_imponible` | `numeric(12,2)` | No |  |  |
| `iva_porcentaje` | `numeric(5,2)` | No |  |  |
| `iva_total` | `numeric(12,2)` | No |  |  |
| `total_pagar` | `numeric(12,2)` | No |  | Total de la orden, copiado de la cotización al aprobar. |
| `condicion_pago` | `text` | Sí |  | COMPLETO o POR_PARTES; la define Contabilidad (D28). Valores: `COMPLETO`, `POR_PARTES`. |
| `archivo_pdf_id` | `bigint` | Sí |  | PDF de la orden para cliente y vendedor (con precios de venta). |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `ordenes_pedido_cotizacion_id_uk`: `cotizacion_id`
- **Única** `ordenes_pedido_numero_uk`: `numero`
- **Llave foránea:** `archivo_pdf_id` → `erp.archivos` (`id`)
- **Llave foránea:** `bodega_id` → `erp.bodegas` (`id`)
- **Llave foránea:** `cliente_id` → `erp.clientes` (`id`)
- **Llave foránea:** `cotizacion_id` → `erp.cotizaciones` (`id`)
- **Llave foránea:** `vendedor_id` → `erp.usuarios` (`id`)
- **Regla** `ordenes_pedido_condicion_pago_ck`: `CHECK ((condicion_pago = ANY (ARRAY['COMPLETO'::text, 'POR_PARTES'::text])))`
- **Regla** `ordenes_pedido_descuento_porcentaje_ck`: `CHECK (((descuento_porcentaje >= (0)::numeric) AND (descuento_porcentaje <= (100)::numeric)))`
- **Regla** `ordenes_pedido_desglose_iva_ck`: `CHECK (((base_imponible + iva_total) = total_pagar))`
- **Regla** `ordenes_pedido_estado_ck`: `CHECK ((estado = ANY (ARRAY['OP_ENVIADA'::text, 'OP_CLIENTE_REGISTRADO'::text, 'OP_DESPACHO_APROBADO'::text, 'OP_DESPACHO_RECHAZADO'::text, 'OP_DESPACHADA'::text])))`
- **Regla** `ordenes_pedido_numero_formato_ck`: `CHECK ((numero ~ '^OP-[0-9]{4}-[0-9]{6}$'::text))`
- **Regla** `ordenes_pedido_registro_ck`: `CHECK (((estado = 'OP_ENVIADA'::text) OR ((bodega_id IS NOT NULL) AND (condicion_pago IS NOT NULL))))`
- **Regla** `ordenes_pedido_total_pagar_ck`: `CHECK ((total_pagar = (total_productos - descuento_total)))`
- **Índice:** `ordenes_pedido_bodega_id_idx (bodega_id)`
- **Índice:** `ordenes_pedido_cliente_id_idx (cliente_id)`
- **Índice:** `ordenes_pedido_estado_idx (estado)`
- **Índice:** `ordenes_pedido_vendedor_id_idx (vendedor_id)`
- **Disparador** `ordenes_pedido_validar_estado`: BEFORE INSERT OR UPDATE OF estado → `erp.ordenes_pedido_validar_estado()`

### `erp.orden_proveedor_documentos`

Una fila por proveedor de la orden: su PDF propio y el total que se espera que facture (D26, D27).

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.orden_proveedor_documentos_id_seq'::regclass)` |  |
| `orden_id` | `bigint` | No |  |  |
| `proveedor_id` | `bigint` | No |  | Referencia lógica a catalogo.proveedores. |
| `archivo_pdf_id` | `bigint` | Sí |  | PDF solo con los productos de ese proveedor y el costo acordado (sin precios de venta). |
| `total_costo_esperado` | `numeric(12,2)` | No |  | Σ costo_unitario × cantidad total de sus productos, CON IVA; base de la conciliación. |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `orden_proveedor_documentos_uk`: `orden_id`, `proveedor_id`
- **Llave foránea:** `archivo_pdf_id` → `erp.archivos` (`id`)
- **Llave foránea:** `orden_id` → `erp.ordenes_pedido` (`id`)
- **Referencia lógica (sin llave foránea):** `proveedor_id` → `catalogo.proveedores`
- **Regla** `orden_proveedor_documentos_total_ck`: `CHECK ((total_costo_esperado >= (0)::numeric))`
- **Índice:** `orden_proveedor_documentos_archivo_pdf_id_idx (archivo_pdf_id)`

### `erp.orden_boxes`

Copia inmutable de cotizacion_boxes al aprobar la cotización.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.orden_boxes_id_seq'::regclass)` |  |
| `orden_id` | `bigint` | No |  |  |
| `tipo` | `text` | No |  | Valores: `PREESTABLECIDA`, `PERSONALIZADA`. |
| `posi_box_origen_id` | `bigint` | Sí |  | Referencia lógica a catalogo.posi_box_preestablecidas. |
| `nombre` | `text` | No |  |  |
| `cantidad` | `integer` | No |  |  |
| `precio_unitario` | `numeric(12,2)` | No |  |  |
| `precio_referencia` | `numeric(12,2)` | No |  |  |
| `total_linea` | `numeric(12,2)` | No |  |  |
| `descuento_linea` | `numeric(12,2)` | No |  |  |
| `base_linea` | `numeric(12,2)` | No |  |  |
| `iva_linea` | `numeric(12,2)` | No |  |  |
| `posicion` | `integer` | No | `0` |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `orden_boxes_id_orden_uk`: `id`, `orden_id`
- **Llave foránea:** `orden_id` → `erp.ordenes_pedido` (`id`)
- **Referencia lógica (sin llave foránea):** `posi_box_origen_id` → `catalogo.posi_box_preestablecidas`
- **Regla** `orden_boxes_cantidad_ck`: `CHECK ((cantidad > 0))`
- **Regla** `orden_boxes_desglose_ck`: `CHECK (((base_linea + iva_linea) = (total_linea - descuento_linea)))`
- **Regla** `orden_boxes_origen_ck`: `CHECK (((tipo = 'PERSONALIZADA'::text) OR (posi_box_origen_id IS NOT NULL)))`
- **Regla** `orden_boxes_tipo_ck`: `CHECK ((tipo = ANY (ARRAY['PREESTABLECIDA'::text, 'PERSONALIZADA'::text])))`
- **Regla** `orden_boxes_total_linea_ck`: `CHECK ((total_linea = (precio_unitario * (cantidad)::numeric)))`
- **Índice:** `orden_boxes_orden_id_idx (orden_id)`
- **Disparador** `orden_boxes_inmutable`: BEFORE DELETE OR UPDATE → `erp.bloquear_copia_inmutable()`

### `erp.orden_items`

Copia inmutable de cotizacion_items al aprobar. Fuente de los PDF, del empaque y de la conciliación de facturas.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.orden_items_id_seq'::regclass)` |  |
| `orden_id` | `bigint` | No |  |  |
| `box_id` | `bigint` | Sí |  | NULL = producto individual. Con valor = va dentro de esa Posi Box de la orden. |
| `producto_id` | `bigint` | No |  | Referencia lógica a catalogo.productos. |
| `sku` | `text` | No |  |  |
| `nombre` | `text` | No |  |  |
| `proveedor_id` | `bigint` | No |  | Referencia lógica a catalogo.proveedores. |
| `proveedor_ruc` | `text` | No |  |  |
| `proveedor_nombre` | `text` | No |  |  |
| `proveedor_email` | `text` | No |  |  |
| `cantidad` | `integer` | No |  |  |
| `precio_unitario` | `numeric(12,2)` | No |  |  |
| `costo_unitario` | `numeric(12,2)` | No |  | Costo acordado CON IVA copiado al aprobar; contra él se concilia la factura del proveedor. |
| `total_linea` | `numeric(12,2)` | Sí |  |  |
| `descuento_linea` | `numeric(12,2)` | Sí |  |  |
| `base_linea` | `numeric(12,2)` | Sí |  |  |
| `iva_linea` | `numeric(12,2)` | Sí |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Llave foránea:** `box_id`, `orden_id` → `erp.orden_boxes` (`id`, `orden_id`)
- **Llave foránea:** `orden_id` → `erp.ordenes_pedido` (`id`)
- **Referencia lógica (sin llave foránea):** `producto_id` → `catalogo.productos`
- **Referencia lógica (sin llave foránea):** `proveedor_id` → `catalogo.proveedores`
- **Regla** `orden_items_cantidad_ck`: `CHECK ((cantidad > 0))`
- **Regla** `orden_items_linea_ck`: `CHECK ((((box_id IS NULL) AND (total_linea IS NOT NULL) AND (descuento_linea IS NOT NULL) AND (base_linea IS NOT NULL) AND (iva_linea IS NOT NULL) AND (total_linea = (precio_unitario * (cantidad)::numeric)) AND ((base_linea + iva_linea) = (total_linea - descuento_linea))) OR ((box_id IS NOT NULL) AND (total_linea IS NULL) AND (descuento_linea IS NULL) AND (base_linea IS NULL) AND (iva_linea IS NULL))))`
- **Índice:** `orden_items_box_id_idx (box_id)`
- **Índice:** `orden_items_orden_id_idx (orden_id)`
- **Índice:** `orden_items_proveedor_id_idx (proveedor_id)`
- **Disparador** `orden_items_inmutable`: BEFORE DELETE OR UPDATE → `erp.bloquear_copia_inmutable()`
- **Disparador** `orden_items_max_unidades`: AFTER INSERT → `erp.orden_items_validar_max_unidades()`

## Contabilidad, Finanzas y Bodega

Registro del cliente, condición de pago, pagos, aprobación de despacho y despacho.

```mermaid
erDiagram
  revisiones_contables {
    bigint id PK
    bigint orden_id FK
    bigint usuario_id FK
    text observacion
    bigint vendedor_anterior_id FK
    bigint vendedor_nuevo_id FK
    timestamptz created_at
    timestamptz updated_at
  }
  orden_partes_pago {
    bigint id PK
    bigint orden_id FK
    integer numero_parte
    numeric monto
    timestamptz created_at
    timestamptz updated_at
  }
  pagos {
    bigint id PK
    bigint orden_id FK
    bigint parte_pago_id FK
    bigint forma_pago_id FK
    text referencia
    bigint comprobante_archivo_id FK
    numeric monto
    bigint registrado_por FK
    timestamptz registrado_en
    timestamptz created_at
    timestamptz updated_at
  }
  aprobaciones_despacho {
    bigint id PK
    bigint orden_id FK
    bigint usuario_id FK
    text decision
    text comentario
    numeric saldo_pendiente_al_aprobar
    timestamptz created_at
    timestamptz updated_at
  }
  despachos {
    bigint id PK
    bigint orden_id FK, UK
    bigint bodega_id FK
    bigint usuario_id FK
    text transportista
    text numero_guia
    timestamptz despachado_en
    text observacion
    timestamptz created_at
    timestamptz updated_at
  }
  ordenes_pedido ||--o{ revisiones_contables : "orden_id"
  usuarios ||--o{ revisiones_contables : "usuario_id"
  usuarios |o--o{ revisiones_contables : "vendedor_anterior_id"
  usuarios |o--o{ revisiones_contables : "vendedor_nuevo_id"
  ordenes_pedido ||--o{ orden_partes_pago : "orden_id"
  archivos ||--o{ pagos : "comprobante_archivo_id"
  formas_pago ||--o{ pagos : "forma_pago_id"
  ordenes_pedido ||--o{ pagos : "orden_id"
  orden_partes_pago |o--o{ pagos : "parte_pago_id, orden_id"
  usuarios ||--o{ pagos : "registrado_por"
  ordenes_pedido ||--o{ aprobaciones_despacho : "orden_id"
  usuarios ||--o{ aprobaciones_despacho : "usuario_id"
  bodegas ||--o{ despachos : "bodega_id"
  ordenes_pedido ||--o| despachos : "orden_id"
  usuarios ||--o{ despachos : "usuario_id"
```

### `erp.revisiones_contables`

Revisión de Contabilidad al registrar al cliente de una orden. created_at = fecha de la revisión.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.revisiones_contables_id_seq'::regclass)` |  |
| `orden_id` | `bigint` | No |  |  |
| `usuario_id` | `bigint` | No |  | Usuario de Contabilidad que revisó. |
| `observacion` | `text` | Sí |  |  |
| `vendedor_anterior_id` | `bigint` | Sí |  | Vendedor antes del cambio (NULL si no se cambió). |
| `vendedor_nuevo_id` | `bigint` | Sí |  | Vendedor asignado por Contabilidad (NULL si no se cambió). |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Llave foránea:** `orden_id` → `erp.ordenes_pedido` (`id`)
- **Llave foránea:** `usuario_id` → `erp.usuarios` (`id`)
- **Llave foránea:** `vendedor_anterior_id` → `erp.usuarios` (`id`)
- **Llave foránea:** `vendedor_nuevo_id` → `erp.usuarios` (`id`)
- **Índice:** `revisiones_contables_orden_id_idx (orden_id)`
- **Índice:** `revisiones_contables_usuario_id_idx (usuario_id)`

### `erp.orden_partes_pago`

Partes en que se paga una orden POR_PARTES (D28, D32). Las define Contabilidad; la suma debe igualar el total de la orden (lo valida el servicio).

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.orden_partes_pago_id_seq'::regclass)` |  |
| `orden_id` | `bigint` | No |  |  |
| `numero_parte` | `integer` | No |  | Número de la parte: 1, 2, 3… |
| `monto` | `numeric(12,2)` | No |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `orden_partes_pago_id_orden_uk`: `id`, `orden_id`
- **Única** `orden_partes_pago_uk`: `orden_id`, `numero_parte`
- **Llave foránea:** `orden_id` → `erp.ordenes_pedido` (`id`)
- **Regla** `orden_partes_pago_monto_ck`: `CHECK ((monto > (0)::numeric))`
- **Regla** `orden_partes_pago_numero_parte_ck`: `CHECK ((numero_parte > 0))`

### `erp.pagos`

Pagos recibidos, registrados por Finanzas con forma de pago, referencia y comprobante (D15). Se pueden registrar incluso después del despacho.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.pagos_id_seq'::regclass)` |  |
| `orden_id` | `bigint` | No |  |  |
| `parte_pago_id` | `bigint` | Sí |  | Parte que cubre el pago; NULL si la orden es de pago COMPLETO. |
| `forma_pago_id` | `bigint` | No |  |  |
| `referencia` | `text` | No |  | Número de transferencia, depósito, voucher, etc. |
| `comprobante_archivo_id` | `bigint` | No |  | Comprobante adjunto (PDF o imagen). Obligatorio. |
| `monto` | `numeric(12,2)` | No |  |  |
| `registrado_por` | `bigint` | No |  | Usuario de Finanzas que registró el pago. |
| `registrado_en` | `timestamp with time zone` | No | `now()` |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Llave foránea:** `comprobante_archivo_id` → `erp.archivos` (`id`)
- **Llave foránea:** `forma_pago_id` → `erp.formas_pago` (`id`)
- **Llave foránea:** `orden_id` → `erp.ordenes_pedido` (`id`)
- **Llave foránea:** `parte_pago_id`, `orden_id` → `erp.orden_partes_pago` (`id`, `orden_id`)
- **Llave foránea:** `registrado_por` → `erp.usuarios` (`id`)
- **Regla** `pagos_monto_ck`: `CHECK ((monto > (0)::numeric))`
- **Regla** `pagos_referencia_ck`: `CHECK ((btrim(referencia) <> ''::text))`
- **Índice:** `pagos_comprobante_archivo_id_idx (comprobante_archivo_id)`
- **Índice:** `pagos_forma_pago_id_idx (forma_pago_id)`
- **Índice:** `pagos_orden_id_idx (orden_id)`
- **Índice:** `pagos_parte_pago_id_idx (parte_pago_id)`

### `erp.aprobaciones_despacho`

Decisiones de Finanzas sobre el despacho (D34). Aprueba a su criterio, sin importar el saldo. created_at = fecha de la decisión.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.aprobaciones_despacho_id_seq'::regclass)` |  |
| `orden_id` | `bigint` | No |  |  |
| `usuario_id` | `bigint` | No |  | Usuario de Finanzas que decidió. |
| `decision` | `text` | No |  | APROBADO o RECHAZADO (el rechazo exige comentario). Valores: `APROBADO`, `RECHAZADO`. |
| `comentario` | `text` | Sí |  |  |
| `saldo_pendiente_al_aprobar` | `numeric(12,2)` | No |  | Saldo pendiente en el momento de decidir. Solo informativo: no bloquea la aprobación. |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Llave foránea:** `orden_id` → `erp.ordenes_pedido` (`id`)
- **Llave foránea:** `usuario_id` → `erp.usuarios` (`id`)
- **Regla** `aprobaciones_despacho_comentario_ck`: `CHECK (((decision = 'APROBADO'::text) OR ((comentario IS NOT NULL) AND (btrim(comentario) <> ''::text))))`
- **Regla** `aprobaciones_despacho_decision_ck`: `CHECK ((decision = ANY (ARRAY['APROBADO'::text, 'RECHAZADO'::text])))`
- **Índice:** `aprobaciones_despacho_orden_id_idx (orden_id)`
- **Índice:** `aprobaciones_despacho_usuario_id_idx (usuario_id)`

### `erp.despachos`

Despacho de la orden por Bodega, con guía y transportista (D19). Uno por orden.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.despachos_id_seq'::regclass)` |  |
| `orden_id` | `bigint` | No |  |  |
| `bodega_id` | `bigint` | No |  |  |
| `usuario_id` | `bigint` | No |  | Usuario de Bodega que despachó. |
| `transportista` | `text` | No |  |  |
| `numero_guia` | `text` | No |  |  |
| `despachado_en` | `timestamp with time zone` | No | `now()` |  |
| `observacion` | `text` | Sí |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `despachos_orden_id_uk`: `orden_id`
- **Llave foránea:** `bodega_id` → `erp.bodegas` (`id`)
- **Llave foránea:** `orden_id` → `erp.ordenes_pedido` (`id`)
- **Llave foránea:** `usuario_id` → `erp.usuarios` (`id`)
- **Regla** `despachos_numero_guia_ck`: `CHECK ((btrim(numero_guia) <> ''::text))`
- **Regla** `despachos_transportista_ck`: `CHECK ((btrim(transportista) <> ''::text))`
- **Índice:** `despachos_bodega_id_idx (bodega_id)`
- **Índice:** `despachos_usuario_id_idx (usuario_id)`
- **Disparador** `despachos_exigir_aprobacion`: BEFORE INSERT → `erp.despachos_exigir_aprobacion()`

## Facturas de proveedor, correo y notificaciones

Facturas recibidas por correo (XML + PDF), cola de correos y avisos en la app.

```mermaid
erDiagram
  correos_entrantes {
    bigint id PK
    text message_id UK
    text remitente
    text asunto
    timestamptz recibido_en
    boolean procesado
    text error
    timestamptz created_at
    timestamptz updated_at
  }
  facturas_proveedor {
    bigint id PK
    bigint proveedor_id FK
    text proveedor_ruc
    bigint orden_id FK
    text numero_factura
    text clave_acceso UK
    date fecha_emision
    numeric subtotal
    numeric iva
    numeric total
    numeric total_esperado
    numeric diferencia
    bigint archivo_xml_id FK
    bigint archivo_pdf_id FK
    bigint correo_entrante_id FK
    text origen
    text fuente_n_orden
    jsonb info_adicional
    text estado
    bigint revisado_por FK
    timestamptz revisado_en
    text observacion
    timestamptz created_at
    timestamptz updated_at
  }
  factura_proveedor_detalles {
    bigint id PK
    bigint factura_id FK
    text codigo
    text descripcion
    numeric cantidad
    numeric precio_unitario
    numeric descuento
    numeric subtotal
    bigint producto_id FK
    numeric costo_esperado
    numeric diferencia
    timestamptz created_at
    timestamptz updated_at
  }
  correos_salientes {
    bigint id PK
    text tipo
    bigint orden_id FK
    bigint proveedor_id FK
    text destinatario
    text asunto
    bigint archivo_adjunto_id FK
    text estado
    integer intentos
    text error
    timestamptz enviado_en
    timestamptz created_at
    timestamptz updated_at
  }
  plantillas_correo {
    bigint id PK
    text tipo UK
    text asunto
    text cuerpo_html
    timestamptz created_at
    timestamptz updated_at
  }
  notificaciones {
    bigint id PK
    bigint usuario_id FK
    text tipo
    text titulo
    text mensaje
    text entidad
    bigint entidad_id
    boolean leida
    timestamptz created_at
    timestamptz updated_at
  }
  archivos |o--o{ facturas_proveedor : "archivo_pdf_id"
  archivos ||--o{ facturas_proveedor : "archivo_xml_id"
  correos_entrantes |o--o{ facturas_proveedor : "correo_entrante_id"
  ordenes_pedido |o--o{ facturas_proveedor : "orden_id"
  usuarios |o--o{ facturas_proveedor : "revisado_por"
  proveedores |o..o{ facturas_proveedor : "proveedor_id"
  facturas_proveedor ||--o{ factura_proveedor_detalles : "factura_id"
  productos |o..o{ factura_proveedor_detalles : "producto_id"
  archivos |o--o{ correos_salientes : "archivo_adjunto_id"
  ordenes_pedido ||--o{ correos_salientes : "orden_id"
  proveedores |o..o{ correos_salientes : "proveedor_id"
  usuarios ||--o{ notificaciones : "usuario_id"
```

### `erp.correos_entrantes`

Correos leídos del buzón de facturas (IMAP).

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.correos_entrantes_id_seq'::regclass)` |  |
| `message_id` | `text` | No |  | Message-ID del correo. Único: evita procesar dos veces el mismo correo. |
| `remitente` | `text` | No |  |  |
| `asunto` | `text` | Sí |  |  |
| `recibido_en` | `timestamp with time zone` | No |  |  |
| `procesado` | `boolean` | No | `false` | TRUE cuando ya se extrajeron sus adjuntos. |
| `error` | `text` | Sí |  | Motivo si no se pudo procesar (p. ej. sin XML adjunto). |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `correos_entrantes_message_id_uk`: `message_id`

### `erp.facturas_proveedor`

Facturas electrónicas de proveedor (XML + PDF), extraídas del correo o subidas a mano, y su conciliación contra la orden.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.facturas_proveedor_id_seq'::regclass)` |  |
| `proveedor_id` | `bigint` | Sí |  | Referencia lógica a catalogo.proveedores, resuelta por el RUC del emisor. NULL si el RUC no está en el catálogo. |
| `proveedor_ruc` | `text` | No |  | RUC del emisor leído del XML. |
| `orden_id` | `bigint` | Sí |  | Orden de pedido a la que corresponde; NULL mientras está sin asociar. |
| `numero_factura` | `text` | No |  | Número de la factura: establecimiento-punto de emisión-secuencial. |
| `clave_acceso` | `text` | No |  | Clave de acceso del SRI (49 dígitos). Única: evita cargar dos veces la misma factura. |
| `fecha_emision` | `date` | No |  |  |
| `subtotal` | `numeric(12,2)` | No |  | Total sin impuestos del XML. |
| `iva` | `numeric(12,2)` | No |  |  |
| `total` | `numeric(12,2)` | No |  | Importe total de la factura (con IVA). |
| `total_esperado` | `numeric(12,2)` | Sí |  | Σ costo acordado × cantidad de los productos de ese proveedor en la orden (con IVA). |
| `diferencia` | `numeric(12,2)` | Sí |  | total − total_esperado. |
| `archivo_xml_id` | `bigint` | No |  | XML de la factura: de aquí se leen los valores (D18). |
| `archivo_pdf_id` | `bigint` | Sí |  | PDF (RIDE): respaldo visual para la revisión. |
| `correo_entrante_id` | `bigint` | Sí |  |  |
| `origen` | `text` | No |  | CORREO (leída del buzón) o MANUAL (subida desde la app). Valores: `CORREO`, `MANUAL`. |
| `fuente_n_orden` | `text` | Sí |  | De dónde salió el N.º de orden: INFO_ADICIONAL, PDF, ASUNTO o MANUAL (D16). Valores: `INFO_ADICIONAL`, `PDF`, `ASUNTO`, `MANUAL`. |
| `info_adicional` | `jsonb` | Sí |  | Campos de "Información adicional" del XML, tal como vinieron. |
| `estado` | `text` | No | `'RECIBIDA'::text` | RECIBIDA → ASOCIADA \| SIN_ASOCIAR → CONFORME \| OBSERVADA. Valores: `RECIBIDA`, `ASOCIADA`, `SIN_ASOCIAR`, `CONFORME`, `OBSERVADA`. |
| `revisado_por` | `bigint` | Sí |  | Usuario de Contabilidad que la marcó CONFORME u OBSERVADA. |
| `revisado_en` | `timestamp with time zone` | Sí |  |  |
| `observacion` | `text` | Sí |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `facturas_proveedor_clave_acceso_uk`: `clave_acceso`
- **Llave foránea:** `archivo_pdf_id` → `erp.archivos` (`id`)
- **Llave foránea:** `archivo_xml_id` → `erp.archivos` (`id`)
- **Llave foránea:** `correo_entrante_id` → `erp.correos_entrantes` (`id`)
- **Llave foránea:** `orden_id` → `erp.ordenes_pedido` (`id`)
- **Llave foránea:** `revisado_por` → `erp.usuarios` (`id`)
- **Referencia lógica (sin llave foránea):** `proveedor_id` → `catalogo.proveedores`
- **Regla** `facturas_proveedor_asociacion_ck`: `CHECK ((((estado = ANY (ARRAY['RECIBIDA'::text, 'SIN_ASOCIAR'::text])) AND (orden_id IS NULL)) OR ((estado = ANY (ARRAY['ASOCIADA'::text, 'CONFORME'::text, 'OBSERVADA'::text])) AND (orden_id IS NOT NULL) AND (fuente_n_orden IS NOT NULL))))`
- **Regla** `facturas_proveedor_clave_acceso_formato_ck`: `CHECK ((clave_acceso ~ '^[0-9]{49}$'::text))`
- **Regla** `facturas_proveedor_estado_ck`: `CHECK ((estado = ANY (ARRAY['RECIBIDA'::text, 'ASOCIADA'::text, 'SIN_ASOCIAR'::text, 'CONFORME'::text, 'OBSERVADA'::text])))`
- **Regla** `facturas_proveedor_fuente_n_orden_ck`: `CHECK ((fuente_n_orden = ANY (ARRAY['INFO_ADICIONAL'::text, 'PDF'::text, 'ASUNTO'::text, 'MANUAL'::text])))`
- **Regla** `facturas_proveedor_origen_ck`: `CHECK ((origen = ANY (ARRAY['CORREO'::text, 'MANUAL'::text])))`
- **Regla** `facturas_proveedor_revision_ck`: `CHECK (((estado <> ALL (ARRAY['CONFORME'::text, 'OBSERVADA'::text])) OR ((revisado_por IS NOT NULL) AND (revisado_en IS NOT NULL))))`
- **Regla** `facturas_proveedor_ruc_formato_ck`: `CHECK ((proveedor_ruc ~ '^[0-9]{13}$'::text))`
- **Índice:** `facturas_proveedor_correo_entrante_id_idx (correo_entrante_id)`
- **Índice:** `facturas_proveedor_estado_idx (estado)`
- **Índice:** `facturas_proveedor_orden_id_idx (orden_id)`
- **Índice:** `facturas_proveedor_proveedor_id_idx (proveedor_id)`

### `erp.factura_proveedor_detalles`

Líneas de la factura del proveedor leídas del XML, con su comparación contra el costo acordado.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.factura_proveedor_detalles_id_seq'::regclass)` |  |
| `factura_id` | `bigint` | No |  |  |
| `codigo` | `text` | Sí |  | Código principal del producto en el XML; se compara con el SKU. |
| `descripcion` | `text` | No |  |  |
| `cantidad` | `numeric(18,6)` | No |  | Cantidad facturada. El XML del SRI admite hasta 6 decimales. |
| `precio_unitario` | `numeric(18,6)` | No |  | Precio unitario SIN impuestos del XML (hasta 6 decimales). |
| `descuento` | `numeric(12,2)` | No | `0` |  |
| `subtotal` | `numeric(12,2)` | No |  | Precio total sin impuestos de la línea. |
| `producto_id` | `bigint` | Sí |  | Referencia lógica a catalogo.productos, si el código se reconoce. |
| `costo_esperado` | `numeric(12,2)` | Sí |  | Costo acordado de la línea llevado a base sin IVA (costo / 1.15 × cantidad). |
| `diferencia` | `numeric(12,2)` | Sí |  | subtotal − costo_esperado. |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Llave foránea:** `factura_id` → `erp.facturas_proveedor` (`id`) — al borrar: CASCADE
- **Referencia lógica (sin llave foránea):** `producto_id` → `catalogo.productos`
- **Índice:** `factura_proveedor_detalles_factura_id_idx (factura_id)`

### `erp.correos_salientes`

Cola y bitácora de correos enviados por orden. Un fallo de envío no revierte la orden: queda en ERROR y se puede reenviar.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.correos_salientes_id_seq'::regclass)` |  |
| `tipo` | `text` | No |  | ORDEN_CLIENTE, ORDEN_PROVEEDOR (uno por proveedor), ORDEN_VENDEDOR (respaldo) o AVISO_BODEGA. Valores: `ORDEN_CLIENTE`, `ORDEN_PROVEEDOR`, `ORDEN_VENDEDOR`, `AVISO_BODEGA`. |
| `orden_id` | `bigint` | No |  |  |
| `proveedor_id` | `bigint` | Sí |  | Referencia lógica a catalogo.proveedores; solo en ORDEN_PROVEEDOR. |
| `destinatario` | `text` | No |  |  |
| `asunto` | `text` | No |  |  |
| `archivo_adjunto_id` | `bigint` | Sí |  | PDF adjunto (D12). AVISO_BODEGA puede no llevar adjunto. |
| `estado` | `text` | No | `'PENDIENTE'::text` | Valores: `PENDIENTE`, `ENVIADO`, `ERROR`. |
| `intentos` | `integer` | No | `0` | Número de intentos de envío realizados. |
| `error` | `text` | Sí |  |  |
| `enviado_en` | `timestamp with time zone` | Sí |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Llave foránea:** `archivo_adjunto_id` → `erp.archivos` (`id`)
- **Llave foránea:** `orden_id` → `erp.ordenes_pedido` (`id`)
- **Referencia lógica (sin llave foránea):** `proveedor_id` → `catalogo.proveedores`
- **Regla** `correos_salientes_enviado_en_ck`: `CHECK (((estado <> 'ENVIADO'::text) OR (enviado_en IS NOT NULL)))`
- **Regla** `correos_salientes_estado_ck`: `CHECK ((estado = ANY (ARRAY['PENDIENTE'::text, 'ENVIADO'::text, 'ERROR'::text])))`
- **Regla** `correos_salientes_intentos_ck`: `CHECK ((intentos >= 0))`
- **Regla** `correos_salientes_proveedor_ck`: `CHECK (((tipo = 'ORDEN_PROVEEDOR'::text) = (proveedor_id IS NOT NULL)))`
- **Regla** `correos_salientes_tipo_ck`: `CHECK ((tipo = ANY (ARRAY['ORDEN_CLIENTE'::text, 'ORDEN_PROVEEDOR'::text, 'ORDEN_VENDEDOR'::text, 'AVISO_BODEGA'::text])))`
- **Índice:** `correos_salientes_orden_id_idx (orden_id)`
- **Índice:** `correos_salientes_pendientes_idx (created_at) WHERE (estado <> 'ENVIADO'::text)`

### `erp.plantillas_correo`

Plantilla (asunto y cuerpo) por tipo de correo. Provisionales hasta recibir los formatos definitivos.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.plantillas_correo_id_seq'::regclass)` |  |
| `tipo` | `text` | No |  | Valores: `ORDEN_CLIENTE`, `ORDEN_PROVEEDOR`, `ORDEN_VENDEDOR`, `AVISO_BODEGA`. |
| `asunto` | `text` | No |  |  |
| `cuerpo_html` | `text` | No |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `plantillas_correo_tipo_uk`: `tipo`
- **Regla** `plantillas_correo_tipo_ck`: `CHECK ((tipo = ANY (ARRAY['ORDEN_CLIENTE'::text, 'ORDEN_PROVEEDOR'::text, 'ORDEN_VENDEDOR'::text, 'AVISO_BODEGA'::text])))`

### `erp.notificaciones`

Avisos dentro de la app (campana), p. ej. al encargado de bodega cuando se aprueba un despacho (D13).

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.notificaciones_id_seq'::regclass)` |  |
| `usuario_id` | `bigint` | No |  |  |
| `tipo` | `text` | No |  | Clase de aviso, p. ej. DESPACHO_APROBADO. |
| `titulo` | `text` | No |  |  |
| `mensaje` | `text` | No |  |  |
| `entidad` | `text` | Sí |  | Entidad a la que lleva el aviso, p. ej. ordenes_pedido. |
| `entidad_id` | `bigint` | Sí |  | Id de esa entidad. |
| `leida` | `boolean` | No | `false` |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Llave foránea:** `usuario_id` → `erp.usuarios` (`id`) — al borrar: CASCADE
- **Índice:** `notificaciones_no_leidas_idx (usuario_id) WHERE (NOT leida)`
- **Índice:** `notificaciones_usuario_id_idx (usuario_id, created_at DESC)`

## Transversal

Archivos, auditoría, numeración y parámetros.

```mermaid
erDiagram
  archivos {
    bigint id PK
    text nombre_original
    text mime
    bigint tamano
    text sha256 UK
    text ruta_almacenamiento
    bigint creado_por FK
    timestamptz created_at
    timestamptz updated_at
  }
  auditoria {
    bigint id PK
    bigint usuario_id FK
    text entidad
    bigint entidad_id
    text accion
    jsonb datos_antes
    jsonb datos_despues
    timestamptz created_at
  }
  secuencias {
    text codigo PK
    integer anio PK
    integer ultimo_valor
    timestamptz created_at
    timestamptz updated_at
  }
  parametros {
    text clave PK
    text valor
    text descripcion
    timestamptz created_at
    timestamptz updated_at
  }
  usuarios |o--o{ archivos : "creado_por"
  usuarios |o--o{ auditoria : "usuario_id"
```

### `erp.archivos`

Archivos guardados en disco: PDF de órdenes, comprobantes de pago, XML y PDF de facturas.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.archivos_id_seq'::regclass)` |  |
| `nombre_original` | `text` | No |  |  |
| `mime` | `text` | No |  |  |
| `tamano` | `bigint` | No |  |  |
| `sha256` | `text` | No |  | Huella del contenido (hex). Única: el mismo archivo no se guarda dos veces. |
| `ruta_almacenamiento` | `text` | No |  | Ruta relativa en el almacenamiento, con nombre aleatorio (nunca el nombre original). |
| `creado_por` | `bigint` | Sí |  | Usuario que lo subió; NULL si lo generó el sistema (PDF, adjuntos del correo). |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Única** `archivos_sha256_uk`: `sha256`
- **Llave foránea:** `creado_por` → `erp.usuarios` (`id`)
- **Regla** `archivos_sha256_formato_ck`: `CHECK ((sha256 ~ '^[0-9a-f]{64}$'::text))`
- **Regla** `archivos_tamano_ck`: `CHECK ((tamano >= 0))`
- **Índice:** `archivos_creado_por_idx (creado_por)`

### `erp.auditoria`

Bitácora de cambios de estado y ediciones; alimenta el historial. Solo inserción (sin updated_at).

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `id` | `bigint` | No | `nextval('erp.auditoria_id_seq'::regclass)` |  |
| `usuario_id` | `bigint` | Sí |  | Quién hizo el cambio; NULL si fue un proceso del sistema (p. ej. lector de correo). |
| `entidad` | `text` | No |  | Tabla o entidad afectada, p. ej. ordenes_pedido. |
| `entidad_id` | `bigint` | Sí |  |  |
| `accion` | `text` | No |  | Acción realizada, p. ej. CREAR, EDITAR, CAMBIO_ESTADO. |
| `datos_antes` | `jsonb` | Sí |  |  |
| `datos_despues` | `jsonb` | Sí |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `id`
- **Llave foránea:** `usuario_id` → `erp.usuarios` (`id`)
- **Índice:** `auditoria_created_at_idx (created_at)`
- **Índice:** `auditoria_entidad_idx (entidad, entidad_id)`
- **Índice:** `auditoria_usuario_id_idx (usuario_id)`
- **Disparador** `auditoria_solo_insercion`: BEFORE DELETE OR UPDATE → `erp.bloquear_modificacion()`

### `erp.secuencias`

Último número emitido por tipo de documento y año (COT = cotización, OP = orden de pedido).

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `codigo` | `text` | No |  | Valores: `COT`, `OP`. |
| `anio` | `integer` | No |  |  |
| `ultimo_valor` | `integer` | No | `0` |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `codigo`, `anio`
- **Regla** `secuencias_codigo_ck`: `CHECK ((codigo = ANY (ARRAY['COT'::text, 'OP'::text])))`
- **Regla** `secuencias_ultimo_valor_ck`: `CHECK (((ultimo_valor >= 0) AND (ultimo_valor <= 999999)))`

### `erp.parametros`

Parámetros de negocio configurables, p. ej. IVA_PORCENTAJE = 15.

| Columna | Tipo | Nulo | Por defecto | Descripción |
|---|---|:-:|---|---|
| `clave` | `text` | No |  |  |
| `valor` | `text` | No |  |  |
| `descripcion` | `text` | Sí |  |  |
| `created_at` | `timestamp with time zone` | No | `now()` |  |
| `updated_at` | `timestamp with time zone` | No | `now()` |  |

- **Llave primaria:** `clave`
