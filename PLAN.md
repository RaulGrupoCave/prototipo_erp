# PLAN — Prototipo ERP Posi

> Estado: **v5 — APROBADO (2026-12-18).** ✅ Fases 1, 2, 3, 4, 5, 6, 7, 8, 9 y 10 terminadas. Siguiente: Fase 11.
> Última actualización: 2026-12-20 — implementada la Fase 10. Las decisiones técnicas tomadas al implementar están en `MEMORY.md` §3 (T1–T15), §3.1 (T16–T28), §3.2 (T29–T43), §3.3 (T44–T57), §3.4 (T58–T72), §3.5 (T73–T85), §3.6 (T86–T97), §3.7 (T98–T115) y §3.8 (T116–T125).
> Documentos relacionados: [AGENTS.md](AGENTS.md) (reglas de trabajo) · [MEMORY.md](MEMORY.md) (registro de decisiones).

---

## 0. Decisiones confirmadas

### 0.1 Base de datos y catálogo
| # | Tema | Decisión |
|---|---|---|
| D1 | Motor | **Solo PostgreSQL** para el prototipo. |
| D2 | Origen de datos | **Toda la base de datos se crea desde cero con datos de ejemplo** (incluidos productos, proveedores, stock, costos y Posi Box). Cuando el prototipo se apruebe, se ajustará para apuntar a la BD real del e-commerce propio (BD directa o API, a decidir entonces). |
| D3 | Proveedor | Relación **1 proveedor → N productos**. **Un producto tiene un solo proveedor.** |
| D17 | Valor acordado | Cada producto tiene un **costo de proveedor** (valor acordado) **distinto del precio de venta**, guardado en la BD. |
| D31 | Costo con IVA | El costo acordado **incluye IVA**. |

### 0.2 Cotización y Posi Box
| # | Tema | Decisión |
|---|---|---|
| D4 | IVA | Los precios de venta **incluyen IVA**. La cotización **muestra el IVA 15 %** desglosado. |
| D24 | Redondeo | Redondeo de IVA **por línea**. |
| D5 | Descuento | Solo en **%**, **sin límite**, **sin aprobación**, sobre el total de productos. |
| D23 | Descuento recordado | Se guarda en el cliente el % de su **última cotización aprobada** y se **precarga** en las siguientes. |
| D6 | Posi Box — conteo | Máximo **4 unidades** por box; repetidos cuentan por unidad; se pueden pedir **varias boxes iguales**. |
| D7 | Posi Box — tipos | **Preestablecida** (precio propio fijo) y **Personalizada** (precio escrito por el vendedor). |
| D25 | Precio Personalizada | El vendedor escribe el precio **por box completa**. |
| D22 | Preestablecida modificada | Las Preestablecidas se definen en la BD con **contenido fijo**. Si el vendedor cambia sus productos, **internamente se registra como Personalizada**. |
| D29 | Precio al convertir | Al convertirse en Personalizada, el precio se **precarga con el de la Preestablecida** y el vendedor lo ajusta. |
| D8 | Datos del cliente | El vendedor **puede corregir** lo que trae el SRI; si no hay correo, **debe** ingresarlo. |
| D9 | Stock | Productos **sin stock no aparecen** en el buscador; se valida stock suficiente al cotizar. |

> Excepción a "el precio no es editable": aplica **solo** al precio de la Posi Box Personalizada (D7, D25).

### 0.3 Correos y notificaciones
| # | Tema | Decisión |
|---|---|---|
| D12 | Formato de la orden | La orden de pedido se envía como **PDF adjunto**. |
| D26 | Correo al proveedor | **Cada proveedor recibe un correo solo con sus productos** (una orden puede tener productos de varios proveedores). |
| D27 | PDF del proveedor | El PDF del proveedor muestra **solo el precio acordado** (costo), no el precio de venta ni el descuento del cliente. |
| D13 | Aviso a Bodega | Cuando **Finanzas aprueba el pago**: **notificación en la aplicación** y **correo al usuario encargado** de bodega (correo registrado en su usuario). |
| D14 | Servidor de correo | Aún no definido. **Para el prototipo se simula con GreenMail** (SMTP + IMAP en Docker). Se usan protocolos estándar para adaptarlo luego a Microsoft 365 / Google Workspace / cPanel. |

### 0.4 Finanzas, Bodega y Facturas
| # | Tema | Decisión |
|---|---|---|
| D28 | Condición de pago | **Contabilidad**, al registrar al cliente, define **cómo va a pagar**: **completo** o **por partes**. **Finanzas revisa** que los pagos estén bien según esa condición. *Desde el 2026-12-21 el vendedor registra la forma de pago en la cotización y Contabilidad la aprueba o la cambia (D35).* |
| D32 | Partes de pago | En producción dependerá del **tipo de cliente**. **Para el prototipo es simple**: número de partes y monto de cada una. |
| D15 | Registro de pago | **Finanzas registra** cada pago con **forma de pago, referencia y comprobante adjunto** (D33). |
| D34 | Aprobación de despacho | **Finanzas aprueba cuándo se puede despachar, sin importar el estado del pago.** El sistema muestra pagos y saldo como información, pero **no bloquea** la aprobación por saldo pendiente. **Sin esa aprobación no se despacha.** |
| D19 | Despacho | Bodega **marca la orden como despachada** y registra **guía y transportista**. |
| D16 | N.º de orden en factura | Viene en un campo de la factura; **provisionalmente en "Información adicional"**. |
| D18 | XML + PDF | Se procesan **ambos**: el XML para leer valores, el PDF (RIDE) como respaldo visual. |

### 0.5 Usuarios
| # | Tema | Decisión |
|---|---|---|
| D20 | Roles | Admin, Vendedor, Contabilidad, Finanzas, Bodega (son todos). **Un usuario puede tener varios roles.** |
| D21 | Visibilidad | Un vendedor **solo ve sus propias** cotizaciones y órdenes. |

---

## 1. Arquitectura

### 1.1 Estado actual del repositorio

| Elemento | Estado actual |
|---|---|
| Repositorio | `positronics_erp/` (rama `dev`) |
| Front-end | `erp_prototipo/` — Vite 8 + React 19 + TypeScript 6, **pnpm**, ESLint. `react-router` + `@tanstack/react-query`, CSS propio. Login, guardas de ruta, menú por permisos, Inicio y administración de usuarios (Fase 3); editor de cotización, detalle de cotización y de orden de pedido (Fase 4); descarga del PDF y bitácora de correos en la orden, campana y pantalla de notificaciones (Fase 5); bandeja de Contabilidad, pantalla de registro del cliente (con condición de pago y alta de bodegas) y bloque "Registro en Contabilidad" en la orden (Fase 6); bandeja de Finanzas, pantalla de pagos de la orden (registro de pagos con comprobante, aprobar / rechazar el despacho) y bloque "Pagos y despacho" en la orden (Fase 7); bandeja de Bodega, orden de empaque imprimible con el registro del despacho y bloque "Despacho" en la orden (Fase 8); bandeja de facturas de proveedor (con "Revisar el buzón ahora" y carga manual), pantalla de revisión con el PDF al lado de la orden y la comparación, y bloque "Facturas de proveedor" en la orden (Fase 9); historial con filtros y línea de tiempo de cada orden (Fase 10). |
| Back-end | `erp_api/` — Fastify + Kysely + PostgreSQL. Migraciones y seeds (Fases 1–2); módulos `auth`, `usuarios`, `auditoria` (Fase 3); `sri`, `clientes`, `catalogo` (`CatalogoProvider` + `CatalogoLocal`), `cotizaciones` (crear, editar, aprobar, anular) y `ordenes` (consulta con líneas) (Fase 4); `archivos` (almacenamiento en disco), `documentos` (PDF de la orden), `correo` (cola SMTP, plantillas, bitácora) y `notificaciones`, más el reintento automático en `jobs/` (Fase 5); `contabilidad` (registro del cliente de la orden y condición de pago) y `maestros` (alta de bodegas) (Fase 6); `finanzas` (pagos con comprobante adjunto, aprobación / rechazo del despacho y aviso al encargado de bodega) (Fase 7); `bodega` (órdenes por despachar, orden de empaque y registro del despacho con guía y transportista) (Fase 8); `facturas-proveedor` (lector del XML, búsqueda del N.º de orden, conciliación, carga manual, revisión y facturas de ejemplo), `correo/buzon.ts` (buzón IMAP) y la revisión periódica del buzón en `jobs/` (Fase 9); `historial` (búsqueda de órdenes y línea de tiempo a partir de la auditoría) (Fase 10). |
| Base de datos | 36 tablas en `catalogo` y `erp`. Ver [erp_api/docs/base-de-datos.md](erp_api/docs/base-de-datos.md). |
| Pruebas | Vitest en `erp_api/tests/`: estructura, reglas en BD, seeds, autenticación, permisos por rol, usuarios, visibilidad, cálculo, identificación / SRI, cotizaciones, documentos (PDF), correos, notificaciones, contabilidad, finanzas, bodega, facturas de proveedor e historial (424 pruebas). |
| UI kit | **No existe** (CSS propio; ver §5). |

Se respeta la estructura del front (Vite + React + TS + pnpm) y se agrega el back-end como módulo hermano, sin tocar la configuración base salvo lo necesario (proxy a la API).

### 1.2 Estructura propuesta

```
positronics_erp/
├── PLAN.md  AGENTS.md  MEMORY.md
├── docker-compose.yml          # Solo desarrollo: PostgreSQL + GreenMail (SMTP + IMAP)
├── .env.example                # Variables SIN valores reales
├── erp_prototipo/              # FRONT-END (existente)
│   └── src/
│       ├── app/                # router, layout, guardas por permiso, campana de notificaciones
│       ├── features/
│       │   ├── auth/
│       │   ├── cotizaciones/   # Vendedor
│       │   ├── ordenes/        # vista compartida de la orden
│       │   ├── contabilidad/   # registro de cliente + revisión de facturas
│       │   ├── finanzas/       # registro y aprobación de pago
│       │   ├── bodega/         # despacho
│       │   ├── facturas/       # facturas de proveedor
│       │   ├── notificaciones/
│       │   └── historial/
│       ├── shared/             # componentes, cliente API, tipos
│       └── main.tsx
└── erp_api/                    # BACK-END (nuevo) — Node.js + TypeScript
    ├── src/
    │   ├── config/             # lectura de .env
    │   ├── db/                 # conexión PostgreSQL
    │   ├── migrations/ seeds/
    │   ├── modules/
    │   │   ├── auth/ usuarios/
    │   │   ├── sri/            # adaptador consulta RUC (real + mock)
    │   │   ├── catalogo/       # productos, proveedores, costos, stock, Posi Box preestablecidas
    │   │   ├── cotizaciones/ ordenes/
    │   │   ├── clientes/ contabilidad/ finanzas/ bodega/
    │   │   ├── documentos/     # generación del PDF de la orden de pedido
    │   │   ├── correo/         # salida (SMTP) + entrada (IMAP) + plantillas
    │   │   ├── notificaciones/ # avisos dentro de la app
    │   │   ├── facturas-proveedor/  # lectura XML/PDF, asociación y conciliación
    │   │   └── auditoria/
    │   ├── jobs/               # lector del buzón de facturas
    │   └── server.ts
    └── tests/
```

**Patrón:** API REST (JSON) + SPA. Back-end por módulo `routes → service → repository`. Las reglas de negocio viven en los *services* y se refuerzan en BD con restricciones.

### 1.3 Base de datos (D1, D2)

Una instancia **PostgreSQL** creada desde cero, con dos esquemas:

- **`catalogo`** → productos, proveedores, costos, stock y Posi Box preestablecidas. En el prototipo se llena con **datos de ejemplo**; representa lo que en producción vendrá del e-commerce real. El resto del ERP lo **lee** a través de la interfaz `CatalogoProvider`.
- **`erp`** → todo lo transaccional del ERP.

`CatalogoProvider` (`buscarProductos`, `obtenerProducto`, `obtenerProveedor`, `listarPosiBoxPreestablecidas`, `verificarStock`). Implementación del prototipo: `CatalogoLocal` (esquema `catalogo`). Al aprobar el prototipo se agrega `CatalogoEcommerceDb` o `CatalogoEcommerceApi` sin tocar el resto del sistema.

### 1.4 Flujo de negocio y estados

```mermaid
stateDiagram-v2
    [*] --> COT_BORRADOR: Vendedor crea cotización
    COT_BORRADOR --> COT_BORRADOR: Edita productos / Posi Box / descuento / datos cliente
    COT_BORRADOR --> OP_ENVIADA: Vendedor aprueba → revalida stock → crea Orden de Pedido\n→ PDF adjunto a cliente, proveedor(es) y vendedor
    COT_BORRADOR --> COT_ANULADA: Vendedor anula
    OP_ENVIADA --> OP_CLIENTE_REGISTRADO: Contabilidad revisa y registra cliente\n(tipo cliente, vendedor, bodega, condición de pago: completo / por partes)
    OP_CLIENTE_REGISTRADO --> OP_DESPACHO_APROBADO: Finanzas registra/revisa pagos y aprueba el despacho\n(a su criterio, sin importar el saldo)\n→ notificación + correo al encargado de bodega
    OP_CLIENTE_REGISTRADO --> OP_DESPACHO_RECHAZADO: Finanzas rechaza con comentario
    OP_DESPACHO_RECHAZADO --> OP_DESPACHO_APROBADO: Finanzas aprueba luego
    OP_DESPACHO_APROBADO --> OP_DESPACHADA: Bodega empaca, registra guía y transportista
    OP_DESPACHADA --> [*]
```

Flujo paralelo — **Factura de proveedor:**

```mermaid
stateDiagram-v2
    [*] --> RECIBIDA: XML + PDF extraídos del correo (o subidos a mano)
    RECIBIDA --> ASOCIADA: N.º de orden encontrado en "Información adicional" (o asignado a mano)
    RECIBIDA --> SIN_ASOCIAR: No se encontró N.º de orden
    SIN_ASOCIAR --> ASOCIADA: Contabilidad asigna la orden
    ASOCIADA --> CONFORME: Valores coinciden con los costos acordados
    ASOCIADA --> OBSERVADA: Hay diferencias
    OBSERVADA --> CONFORME: Se corrige / nueva factura
```

**Regla dura:** el despacho se rechaza si la orden no está en `OP_DESPACHO_APROBADO` (servicio **y** BD). Los pagos se pueden seguir registrando en cualquier estado posterior al registro del cliente, incluso después del despacho.

### 1.5 Reglas de cálculo — redondeo por línea (D4, D5, D24, D25)

Precios **con IVA incluido**, `IVA = 15 %` (parámetro). Se llama **línea** a cada producto individual y a cada Posi Box de la cotización (los productos dentro de una box no son líneas con precio).

```
Por cada línea:
  total_linea      = precio_unitario × cantidad                (precio de la box × N.º de boxes)
  descuento_linea  = redondear(total_linea × descuento_% / 100, 2)
  neto_linea       = total_linea − descuento_linea
  base_linea       = redondear(neto_linea / 1.15, 2)
  iva_linea        = neto_linea − base_linea

Totales del documento = suma de las líneas:
  total_productos, descuento_total, base_imponible, iva_total, total_pagar
```

- El descuento se aplica con el mismo % a todas las líneas, así su suma corresponde al descuento sobre el total de productos.
- Los totales se calculan **siempre en el back-end**; el front solo los muestra.

### 1.6 Reglas de Posi Box (D6, D7, D22, D25)

- Máximo **4 unidades** por box (`Σ cantidad ≤ 4`); un producto puede repetirse.
- Cada box tiene `cantidad` (N boxes iguales).
- Varias Posi Box y productos individuales pueden convivir en la misma cotización.
- **Preestablecida:** se elige de la BD; contenido y precio fijos, no editables.
- **Si el vendedor cambia productos de una Preestablecida:** se convierte en **Personalizada** (se guarda de qué preestablecida salió). Su precio pasa a ser editable, **precargado con el precio de la preestablecida** (D29).
- **Personalizada:** el vendedor arma el contenido y escribe el **precio por box completa**; se muestra como referencia la suma de los precios de sus productos.

### 1.7 Reglas de stock (D9)

- El buscador **excluye** productos con `stock ≤ 0`.
- Al agregar o cambiar cantidades: cantidad total pedida por producto (individual + dentro de boxes × N.º de boxes) **≤ stock**.
- Al **aprobar** se revalida el stock; si falta, no se aprueba y se indica qué producto falla.
- El ERP **no reserva ni descuenta** stock (pendiente para la integración real).

### 1.8 Conciliación de factura de proveedor (D16, D17, D18)

1. Del **XML** de la factura se leen: RUC del emisor, número de factura, clave de acceso, fecha, detalles (código, descripción, cantidad, precio, descuento), subtotal, IVA, total y **campos de "Información adicional"**.
2. Se busca el patrón `OP-AAAA-NNNNNN` en "Información adicional". Respaldo: texto del PDF y asunto del correo.
3. Se identifica el proveedor por el RUC del emisor.
4. **Valor esperado** de ese proveedor en esa orden = `Σ costo_unitario × cantidad total` de **sus** productos (individuales + dentro de boxes × N.º de boxes). Se usa el costo copiado al aprobar la cotización. El costo **incluye IVA** (D31), así que se compara con el **importe total** de la factura; por línea, el costo se lleva a base sin IVA (`costo / 1.15`, redondeo por línea) para compararlo con el precio sin impuestos del XML.
5. Se compara línea a línea (por código de producto) y en total → muestra diferencias → Contabilidad marca `CONFORME` u `OBSERVADA`.
6. Cada factura corresponde a **un proveedor y una orden**: como cada proveedor recibe su propia orden (D26), una orden con N proveedores espera N facturas.

### 1.9 Condición de pago y aprobación de despacho (D28, D32, D15, D34)

1. **Contabilidad**, al registrar al cliente en la orden, define la **condición de pago**: `COMPLETO` o `POR_PARTES`. En el prototipo, por partes = **número de partes + monto de cada una** (la suma debe igualar el total). La regla por tipo de cliente queda para después del prototipo.
2. **Finanzas registra** cada pago recibido con **forma de pago, referencia, monto y comprobante adjunto**, y revisa que coincida con la condición definida.
3. La orden muestra **total pagado y saldo pendiente** solo como información.
4. **Finanzas aprueba el despacho cuando lo decide**, sin importar si el pago está completo. Con esa aprobación la orden pasa a `OP_DESPACHO_APROBADO` y se avisa a Bodega.

---

## 2. Roles y matriz de permisos

Usuario + contraseña (hash Argon2id, nunca en texto plano). Sesión con cookie `httpOnly` + JWT de corta duración. **Un usuario puede tener varios roles** (D20): sus permisos son la **unión** de los permisos de sus roles.

| Permiso | Admin | Vendedor | Contabilidad | Finanzas | Bodega |
|---|:-:|:-:|:-:|:-:|:-:|
| Gestionar usuarios y sus roles | ✅ | | | | |
| Gestionar bodegas (y su encargado), tipos de cliente, formas de pago | ✅ | | ✅ | | |
| Consultar SRI | ✅ | ✅ | ✅ | | |
| Crear / editar cotización propia (productos, Posi Box, descuento, datos del cliente) | ✅ | ✅ | | | |
| Editar precio de Posi Box Personalizada | ✅ | ✅ | | | |
| Aprobar cotización → Orden de pedido | ✅ | ✅ (propias) | | | |
| Ver cotizaciones / órdenes | ✅ | **Solo propias** | Todas | Todas | Solo `DESPACHO_APROBADO` / `DESPACHADA` |
| Registrar / revisar cliente | ✅ | | ✅ | | |
| Definir condición de pago (completo / por partes) | ✅ | | ✅ | | |
| Cambiar vendedor asignado | ✅ | | ✅ | | |
| Registrar y revisar pagos (forma, referencia, comprobante) | ✅ | | | ✅ | |
| Aprobar / rechazar despacho | ✅ | | | ✅ | |
| Despachar (guía y transportista) | ✅ | | | | ✅ |
| Ver / subir facturas de proveedor | ✅ | | ✅ | ✅ (ver) | |
| Revisar / conciliar factura de proveedor | ✅ | | ✅ | | |
| Ver historial (vendedor, cliente, N.º orden) | ✅ | | ✅ | ✅ | |
| Recibir notificaciones en la app | ✅ | ✅ | ✅ | ✅ | ✅ |

> El **proveedor no es usuario**: recibe la orden por correo y envía su factura por correo.

---

## 3. Modelo de datos (PostgreSQL, creado desde cero)

Convenciones: `id BIGSERIAL` PK; `created_at`, `updated_at` en todas; dinero `NUMERIC(12,2)`; porcentajes `NUMERIC(5,2)`; precios, costos y datos de producto/proveedor se **copian (snapshot)** a cotización/orden.

### 3.0 Esquema `catalogo` (datos de ejemplo; en producción vendrá del e-commerce)
| Tabla | Campos principales |
|---|---|
| `catalogo.proveedores` | id, ruc (único), razon_social, email_pedidos, email_facturacion, telefono, activo |
| `catalogo.productos` | id, sku (único), nombre, descripcion, **precio_venta** (con IVA), **costo_proveedor** (valor acordado, con IVA — D17, D31), stock, **proveedor_id** (FK, NOT NULL — D3), imagen_url, activo |
| `catalogo.posi_box_preestablecidas` | id, codigo, nombre, precio_venta (con IVA), activo |
| `catalogo.posi_box_preestablecida_items` | posi_box_id, producto_id, cantidad — `Σ cantidad ≤ 4` |

### 3.1 Seguridad (`erp`)
| Tabla | Campos principales |
|---|---|
| `roles` | id, codigo (`ADMIN`,`VENDEDOR`,`CONTABILIDAD`,`FINANZAS`,`BODEGA`), nombre |
| `permisos` | id, codigo (ej. `despacho.aprobar`), descripcion |
| `rol_permisos` | rol_id, permiso_id (PK compuesta) |
| `usuarios` | id, username (único), **email** (obligatorio — usado para avisos), nombre, password_hash, activo, intentos_fallidos, ultimo_login |
| `usuario_roles` | usuario_id, rol_id (PK compuesta) — **varios roles por usuario** (D20) |
| `sesiones` | id, usuario_id, refresh_token_hash, expira_en, ip, user_agent, revocada |

### 3.2 Maestros (`erp`)
| Tabla | Campos principales |
|---|---|
| `tipos_cliente` | id, nombre, activo |
| `bodegas` | id, codigo, nombre, direccion, **es_default** (único parcial), **encargado_usuario_id** (FK usuarios — D13), activo |
| `formas_pago` | id, nombre (datos de ejemplo: transferencia, depósito, tarjeta, efectivo — *a confirmar*), activo |
| `clientes` | id, tipo_identificacion (`RUC`/`CEDULA`), identificacion (único), razon_social/nombres, direccion, ciudad, **email** (obligatorio), telefono, **descuento_porcentaje** (de la última cotización aprobada — D23), tipo_cliente_id, vendedor_id, bodega_id, estado (`PRE_REGISTRO`/`REGISTRADO`), sri_raw (JSONB), datos_corregidos (bool), registrado_por, registrado_en |

### 3.3 Ventas (`erp`)
| Tabla | Campos principales |
|---|---|
| `cotizaciones` | id, numero (`COT-AAAA-NNNNNN`), cliente_id, vendedor_id (de la sesión), estado, descuento_porcentaje, total_productos, descuento_total, base_imponible, iva_porcentaje, iva_total, total_pagar, observacion, aprobada_en |
| `cotizacion_boxes` | id, cotizacion_id, **tipo** (`PREESTABLECIDA`/`PERSONALIZADA`), **posi_box_origen_id** (preestablecida elegida o de la que salió una personalizada), nombre, cantidad (N.º de boxes), precio_unitario, precio_referencia (suma de productos), total_linea, descuento_linea, base_linea, iva_linea, posicion |
| `cotizacion_items` | id, cotizacion_id, **box_id** (NULL = producto individual), producto_id, sku, nombre, proveedor_id, proveedor_ruc, proveedor_nombre, proveedor_email, cantidad, precio_unitario (snapshot), **costo_unitario** (snapshot — D17), total_linea, descuento_linea, base_linea, iva_linea *(campos de línea solo para individuales)* |
| `ordenes_pedido` | id, numero (`OP-AAAA-NNNNNN`), cotizacion_id (único), cliente_id, vendedor_id, bodega_id, estado, totales (copiados), **condicion_pago** (`COMPLETO`/`POR_PARTES` — la define Contabilidad, D28), archivo_pdf_id (PDF del cliente/vendedor), creada_en |
| `orden_proveedor_documentos` | id, orden_id, proveedor_id, archivo_pdf_id (PDF **solo con sus productos y costo acordado** — D26, D27), total_costo_esperado — una fila por proveedor de la orden |
| `orden_boxes` / `orden_items` | Copia inmutable de `cotizacion_boxes` / `cotizacion_items` al aprobar |

Restricciones: trigger `Σ cantidad ≤ 4` por `box_id`; `CHECK (descuento_porcentaje BETWEEN 0 AND 100)`; `CHECK (cantidad > 0)`; precio de box `PREESTABLECIDA` no modificable (servicio).

### 3.4 Contabilidad, Finanzas y Bodega (`erp`)
| Tabla | Campos principales |
|---|---|
| `revisiones_contables` | id, orden_id, usuario_id, observacion, vendedor_anterior_id, vendedor_nuevo_id, creado_en |
| `orden_partes_pago` | id, orden_id, numero_parte, monto — solo cuando `condicion_pago = POR_PARTES`; la suma debe igualar el total de la orden. Definida por Contabilidad |
| `pagos` | id, orden_id, parte_pago_id (NULL si es pago completo), **forma_pago_id**, **referencia**, **comprobante_archivo_id**, monto, registrado_por, registrado_en |
| `aprobaciones_despacho` | id, orden_id, usuario_id (Finanzas), **decision** (`APROBADO`/`RECHAZADO`), comentario, saldo_pendiente_al_aprobar (informativo), creado_en |
| `despachos` | id, orden_id (único), bodega_id, usuario_id, **transportista**, **numero_guia**, despachado_en, observacion |

### 3.5 Facturas de proveedor, archivos, correo y notificaciones (`erp`)
| Tabla | Campos principales |
|---|---|
| `archivos` | id, nombre_original, mime, tamano, sha256 (único), ruta_almacenamiento, creado_por |
| `correos_entrantes` | id, message_id (único), remitente, asunto, recibido_en, procesado, error |
| `facturas_proveedor` | id, proveedor_id, proveedor_ruc, orden_id (NULL si sin asociar), numero_factura, **clave_acceso** (único — evita duplicados), fecha_emision, subtotal, iva, total, **total_esperado**, **diferencia**, **archivo_xml_id**, **archivo_pdf_id**, correo_entrante_id, origen (`CORREO`/`MANUAL`), **fuente_n_orden** (`INFO_ADICIONAL`/`PDF`/`ASUNTO`/`MANUAL`), info_adicional (JSONB), estado, revisado_por, revisado_en, observacion |
| `factura_proveedor_detalles` | id, factura_id, codigo, descripcion, cantidad, precio_unitario, descuento, subtotal, producto_id (si se reconoce), costo_esperado, diferencia |
| `correos_salientes` | id, tipo (`ORDEN_CLIENTE`/`ORDEN_PROVEEDOR`/`ORDEN_VENDEDOR`/`AVISO_BODEGA`), orden_id, proveedor_id (solo `ORDEN_PROVEEDOR`), destinatario, asunto, **archivo_adjunto_id**, estado (`PENDIENTE`/`ENVIADO`/`ERROR`), intentos, error, enviado_en |
| `plantillas_correo` | id, tipo, asunto, cuerpo_html (provisional hasta recibir los formatos) |
| `notificaciones` | id, usuario_id, tipo, titulo, mensaje, entidad, entidad_id, leida, creado_en — avisos en la app (D13) |

### 3.6 Transversal (`erp`)
| Tabla | Campos principales |
|---|---|
| `auditoria` | id, usuario_id, entidad, entidad_id, accion, datos_antes (JSONB), datos_despues (JSONB), creado_en — alimenta el **historial** |
| `secuencias` | codigo (`COT`, `OP`), anio, ultimo_valor |
| `parametros` | clave, valor (ej. `IVA_PORCENTAJE = 15`) |

> ✅ Entregado en la Fase 2: diagrama entidad-relación (Mermaid `erDiagram`) y diccionario de datos en [erp_api/docs/base-de-datos.md](erp_api/docs/base-de-datos.md); scripts SQL en `erp_api/src/migrations/`. Ese documento es la referencia exacta del modelo (las tablas de arriba son el resumen del diseño).

---

## 4. Plan de implementación por fases

### Fase 0 — Decisiones previas (bloqueante)
0.1 ✅ Preguntas 1–33 respondidas (sección 0). No quedan preguntas abiertas.
0.2 ✅ Lista de dependencias (sección 5) aprobada junto con el plan.
0.3 ✅ Validar el servicio de consulta de RUC del SRI (disponibilidad, campos, límites). *El servicio público normalmente **no devuelve correo** → el vendedor lo ingresa (D8).* **Validado el 2026-12-21** con el adaptador `real` (ver `MEMORY.md`, T34). El modo por defecto sigue siendo `mock`.
0.4 ✅ Plan aprobado (2026-12-18).

### Fase 1 — Infraestructura base ✅
1.1 Crear `erp_api/` (Node + TypeScript, pnpm) y `pnpm` workspace en la raíz.
1.2 `docker-compose.yml` de desarrollo: **PostgreSQL** y **GreenMail** (SMTP + IMAP, D14).
1.3 `.env.example` con todas las variables **sin valores**; `.env` en `.gitignore`.
1.4 Proxy de Vite `/api → erp_api` (único cambio en `vite.config.ts`).
1.5 Scripts: `dev`, `build`, `lint`, `test`, `db:reset`, `db:migrate`, `db:seed` (+ `db:docs`, `servicios:up`, `servicios:down`).

### Fase 2 — Base de datos desde cero ✅
2.1 Migraciones de los esquemas `catalogo` y `erp` (sección 3) con FK, índices, `CHECK` y trigger de máx. 4 unidades por box.
2.2 Seeds de ejemplo:
- Usuarios: uno por rol + **uno con varios roles** (contraseñas generadas localmente, no en el repo); todos con correo del dominio de GreenMail.
- Bodega default con **encargado**; tipos de cliente; formas de pago; `IVA_PORCENTAJE = 15`.
- `catalogo`: 3–4 proveedores, ~20 productos con precio de venta y **costo de proveedor** (algunos **sin stock**), 2–3 Posi Box preestablecidas.
- Clientes de ejemplo (uno con descuento previo para probar la precarga).
2.3 Diagrama ER + diccionario de datos.

### Fase 3 — Autenticación y permisos ✅
3.1 Login / logout / refresh; hash Argon2id; bloqueo tras N intentos fallidos.
3.2 Middleware por permiso (`requirePermission('despacho.aprobar')`) con **unión de permisos de todos los roles** del usuario.
3.3 Filtro de visibilidad: el vendedor solo obtiene sus cotizaciones y órdenes (D21) — aplicado en el back-end.
3.4 Front: login, guardas de ruta y menú según permisos.
3.5 Admin: CRUD de usuarios con asignación de **varios roles**.

> Cómo quedó implementada (cookies, duración de la sesión, bloqueo y desbloqueo, usuarios que se desactivan en vez de borrarse): `MEMORY.md` §3.1 (T16–T28).

### Fase 4 — Ventas: Cotización ✅
4.1 Cliente: RUC/cédula (validación de dígito verificador) + botón **"Consultar SRI"** → autocompleta nombres, dirección, ciudad (y correo si existe).
4.2 Datos del cliente **editables**; **correo obligatorio**; se marca si se corrigió lo del SRI.
4.3 Cliente existente: cargar datos y **precargar el % de descuento de su última cotización aprobada** (D23).
4.4 Adaptador SRI `real` | `mock` (por variable de entorno) + caché.
4.5 Buscador de productos vía `CatalogoProvider`: **solo con stock**; precio con IVA **no editable**.
4.6 Productos **individuales** con cantidad (validación de stock).
4.7 **Posi Box Preestablecida:** elegir, indicar N.º de boxes; precio fijo.
4.8 Cambiar productos de una Preestablecida → pasa a **Personalizada** (D22), conservando `posi_box_origen_id` y con el precio precargado de la Preestablecida, editable (D29).
4.9 **Posi Box Personalizada:** nombre, productos (máx. 4 unidades, repetibles), N.º de boxes y **precio por box completa** (con suma de referencia).
4.10 Descuento en % (0–100); desglose por línea y totales (sección 1.5) calculados en el back-end.
4.11 Edición en `BORRADOR`: productos, boxes, cantidades, descuento y datos del cliente.
4.12 **"Aprobar"** → transacción: revalida stock, copia precios y **costos**, crea Orden de pedido, guarda el % en el cliente, genera el PDF y encola los correos.

> Cómo quedó implementada: `MEMORY.md` §3.2 (T29–T43). De 4.12, **generar el PDF y encolar los correos se completó en la Fase 5**; desde entonces aprobar hace todo lo que dice 4.12. También se agregó **anular** un borrador (estado `COT_ANULADA` de §1.4).

### Fase 5 — Documentos, correos y notificaciones ✅
5.1 Generación de PDFs de la orden de pedido:
- **PDF cliente / vendedor:** número, cliente, vendedor, líneas individuales, cada Posi Box con su contenido, precios de venta, descuento, desglose de IVA y totales.
- **PDF por proveedor (D26, D27):** número de orden, **solo los productos de ese proveedor** (sueltos y los que van dentro de Posi Box, con cantidades totales) y **precio acordado**; sin precios de venta ni descuento del cliente.
5.2 Servicio SMTP + cola `correos_salientes` con reintentos (un fallo del correo no revierte la orden; queda en `ERROR` y se puede reenviar).
5.3 Al aprobar: correo con PDF adjunto al **cliente**, al **vendedor** (respaldo) y **un correo a cada proveedor** con su propio PDF.
5.4 Plantillas de correo **provisionales**, reemplazables cuando lleguen los formatos.
5.5 Módulo de **notificaciones en la app** (campana con contador, lista, marcar como leída).
5.6 Bitácora de correos por orden.

> Cómo quedó implementada: `MEMORY.md` §3.3 (T44–T57). Los PDF y las plantillas de correo son **provisionales** (faltan los formatos). El módulo de notificaciones avisa de un correo que no se pudo enviar y, desde la Fase 7, al encargado de bodega cuando Finanzas aprueba el despacho (D13); los demás avisos son la pregunta 34 de §6.

### Fase 6 — Contabilidad: registro de cliente ✅
6.1 Bandeja de órdenes `OP_ENVIADA`.
6.2 Revisión de lo ingresado por el vendedor; edición de datos; asignación de **Tipo de cliente**, **Vendedor** (precargado, editable solo por Contabilidad/Admin) y **Bodega** (default precargada; se pueden agregar más).
6.3 Definir la **condición de pago** de la orden: **completo** o **por partes** (número de partes y monto de cada una; la suma debe igualar el total).
6.4 Guardar → cliente `REGISTRADO`, orden `OP_CLIENTE_REGISTRADO`, auditoría.

> Cómo quedó implementada: `MEMORY.md` §3.4 (T58–T72). "Se pueden agregar más" bodegas se resolvió como **alta de bodegas desde la pantalla de registro**; editar o desactivar maestros no está en ninguna fase (pregunta 35 en §6). Registrar no envía avisos (pregunta 34).

### Fase 7 — Pagos y revisión de Finanzas ✅
7.1 Bandeja de órdenes `OP_CLIENTE_REGISTRADO` con su condición de pago y saldo pendiente.
7.2 **Finanzas registra** cada pago: **forma de pago**, **referencia**, **monto**, **comprobante adjunto** (PDF/imagen), vinculado a la parte que cubre si es por partes. Se puede registrar en cualquier momento, incluso después del despacho.
7.3 Finanzas **aprueba / rechaza el despacho** con comentario, **a su criterio y sin importar el saldo** (se muestra pagado y pendiente como información). **Sin aprobación no hay despacho.**
7.4 Al aprobar → **notificación en la app + correo al encargado de la bodega** de la orden (D13).

> Cómo quedó implementada: `MEMORY.md` §3.5 (T73–T85). La bandeja reúne las órdenes por aprobar, las rechazadas y las ya aprobadas que tienen saldo por cobrar. Se admiten abonos, pero un pago no puede superar lo pendiente, y un pago registrado no se corrige ni se anula (pregunta 36 en §6). Una aprobación no se deshace (pregunta 37). Rechazar no envía avisos (pregunta 34).

### Fase 8 — Bodega: despacho ✅
8.1 Bandeja de órdenes `OP_DESPACHO_APROBADO` (+ notificaciones).
8.2 Vista de **orden de empaque**: productos individuales y cada Posi Box con su contenido y N.º de boxes.
8.3 Vista imprimible / descarga del PDF de la orden.
8.4 Registrar despacho con **transportista** y **número de guía** → `OP_DESPACHADA`.

> Cómo quedó implementada: `MEMORY.md` §3.6 (T86–T97). La orden de empaque no lleva precios y suma además el total por producto (sueltos + dentro de Posi Box). La "vista imprimible" es esa misma pantalla con el botón **Imprimir**; el PDF que se descarga es el de la orden (Fase 5), no uno propio de empaque. La orden se despacha completa, una sola vez, desde la bodega que le asignó Contabilidad, y el despacho no se corrige ni se anula (pregunta 39 en §6). Despachar no envía correos ni avisos (pregunta 38) y no descuenta stock (§1.7). Bodega ve las órdenes de todas las bodegas (pregunta 40).

### Fase 9 — Facturas de proveedor (extracción desde correo) ⭐ ✅
9.1 *Job* que revisa el buzón de facturas (IMAP — GreenMail en el prototipo) cada N minutos.
9.2 Por cada correo nuevo (deduplicado por `message_id`): extrae los adjuntos **XML** y **PDF**, los guarda (SHA-256) y registra en `correos_entrantes` / `archivos`.
9.3 Lee el XML de la factura electrónica: emisor, número, clave de acceso (evita duplicados), detalles, totales e **Información adicional**.
9.4 Busca `OP-AAAA-NNNNNN` en Información adicional → respaldo en texto del PDF y asunto. Identifica el proveedor por RUC.
9.5 `ASOCIADA` o `SIN_ASOCIAR` (asignación manual).
9.6 Calcula **total esperado** con los costos acordados (con IVA) de los productos de ese proveedor y las diferencias por línea (sección 1.8).
9.7 Carga **manual** de XML + PDF desde la app (respaldo).
9.8 Pantalla de revisión (Contabilidad): PDF al lado de la orden (vendedor, cliente, productos / Posi Box del proveedor, costos esperados vs facturados) → `CONFORME` u `OBSERVADA`.
9.9 Finanzas: vista de solo lectura.
9.10 Facturas XML + PDF de ejemplo (ficticias) para pruebas y demo.

> Cómo quedó implementada: `MEMORY.md` §3.7 (T98–T115). El buzón se revisa solo cada 5 minutos y también con el botón **Revisar el buzón ahora**. Una factura se asocia sola si su N.º de orden existe **y** a ese proveedor se le pidió algo en esa orden; si no, queda `SIN_ASOCIAR` con el motivo a la vista y Contabilidad le asigna la orden. La comparación es **exacta** (sin tolerancia) y **quien decide es Contabilidad**: el sistema no marca nada por su cuenta, y dejarla conforme con diferencias exige una observación (pregunta 41 en §6). Una factura asociada no se cambia de orden y una conforme no se reabre (pregunta 42). No se envían avisos (pregunta 43). Cada factura se compara contra todo lo pedido a ese proveedor en una orden (pregunta 44). Se acepta cualquier remitente y solo facturas en XML suelto (pregunta 45). Las facturas de ejemplo se generan con `pnpm facturas:ejemplo`.

### Fase 10 — Historial y auditoría ✅
10.1 Registro automático en `auditoria` de cada cambio de estado y edición.
10.2 Historial (Contabilidad y Finanzas): filtros por N.º de orden, cliente, vendedor, estado y fechas; línea de tiempo por orden (incluye pago, despacho y facturas).

> Cómo quedó implementada: `MEMORY.md` §3.8 (T116–T125). Casi todo ya se auditaba desde las fases anteriores; se completó lo que faltaba (envíos de correo, el % de descuento que se guarda en el cliente y qué productos cambian al editar una cotización). El historial busca **órdenes de pedido**: las cotizaciones que no llegaron a orden y la auditoría de usuarios y bodegas se guardan, pero no tienen pantalla (pregunta 46 en §6). Contabilidad ve cuánto se pagó, pero no la forma de pago ni la referencia.

### Proforma — formato de la cotización ✅ (pedido del usuario del 2026-12-21)
P.1 PDF **proforma** de cada cotización guardada, con el formato del Excel enviado por el usuario, más el desglose de base imponible e IVA (y descuento, si hay).
P.2 Todos sus datos se ingresan en la página: contacto, vigencia, forma y medio de pago, meses de crédito y plazo de entrega; el teléfono del vendedor, en Usuarios. Lo vacío dice "Por confirmar".
P.3 Al completar la cédula o el RUC se cargan solos los datos del cliente y del **SRI** (nombre, dirección, ciudad y representante legal como contacto).
P.4 El vendedor **registra la forma de pago**; Contabilidad la recibe cargada y la **aprueba o la cambia** al registrar al cliente. Contabilidad tiene la última palabra: **define a mano cuántas cuotas son y de cuánto**, sin máximo de meses ni de partes (D36).
P.5 **Correo y teléfono del cliente obligatorios** para guardar una cotización (D37).
P.6 Los **PDF que se envían por correo** (orden de pedido del cliente y vendedor, y la de cada proveedor) usan el **mismo formato** que la proforma (D38).
P.7 Botones para **enviar la proforma por correo** (al cliente, con el PDF adjunto) y **por WhatsApp** (se abre sin un chat fijado, para elegir el contacto; el PDF va adjunto con el menú Compartir del dispositivo o, si no lo admite, se descarga para adjuntarlo) (D40).

> Cómo quedó implementada: `MEMORY.md` §3.9 (T126–T136).

### Fase 11 — Pruebas y documentación
11.1 **Unitarias**: cálculo por línea (IVA incluido, descuento %, redondeo), máx. 4 unidades por box, conversión Preestablecida → Personalizada con precio precargado, stock agregado, precarga de descuento, unión de permisos de varios roles, validación RUC/cédula, máquina de estados, partes de pago que suman el total, agrupación de productos por proveedor, lector de XML y de N.º de orden, cálculo de total esperado con costo con IVA.
11.2 **Integración API**: permisos por rol (200/403), vendedor no ve cotizaciones ajenas, productos sin stock ocultos, aprobación bloqueada sin stock, despacho bloqueado sin aprobación de Finanzas, aprobación de despacho permitida con saldo pendiente, orden con 2 proveedores → 2 correos con PDF distinto (sin precios de venta), ingesta de un correo de prueba con XML + PDF → factura asociada y conciliada.
11.3 **E2E** del flujo completo con un usuario de cada rol y uno con varios roles.
11.4 Documentación: `README` de instalación, diccionario de datos, manual corto por rol, `CHANGELOG`; actualizar `MEMORY.md`.

---

## 5. Dependencias propuestas (requieren tu autorización)

| Paquete | Uso | Alternativa |
|---|---|---|
| `react-router` | Rutas y guardas en el front | — |
| `@tanstack/react-query` | Llamadas a la API y caché | `fetch` manual |
| `zod` | Validación compartida front/back | — |
| `fastify` (+ `@fastify/cookie`, `@fastify/multipart`) | Servidor API y subida de archivos | `express` |
| `kysely` + `pg` | SQL tipado sobre PostgreSQL | `prisma`, `drizzle` |
| `argon2` | Hash de contraseñas | `bcrypt` |
| `jose` | JWT | `jsonwebtoken` |
| `nodemailer` | Envío SMTP con adjuntos | — |
| `imapflow` + `mailparser` | Leer el buzón y extraer adjuntos | API de Microsoft Graph / Gmail |
| **`fast-xml-parser`** | Leer el XML de la factura electrónica (D18) | `xml2js` |
| `pdf-parse` (o `unpdf`) | Texto del PDF (respaldo para el N.º de orden) | — |
| **`pdfkit`** | Generar el PDF de la orden de pedido (D12) | `pdfmake`, `@react-pdf/renderer` |
| `vitest`, `@playwright/test`, `tsx` | Pruebas y ejecución TS en dev | — |
| Docker: imágenes `postgres` y `greenmail/standalone` | BD y correo de pruebas | Instalaciones locales |

No se agregará ninguna librería de UI sin aprobación; por defecto CSS propio.

---

## 6. Preguntas abiertas

Las preguntas 1–33 están respondidas (sección 0 y `MEMORY.md`). Si durante la implementación aparece un requisito no definido, se agrega aquí y se consulta antes de implementarlo.

| # | Pregunta | Dónde afecta | Mientras tanto |
|---|---|---|---|
| 34 | Además del aviso a Bodega (D13), ¿se avisa en la campana a **Contabilidad** cuando llega una orden nueva por registrar y a **Finanzas** cuando el cliente queda registrado? ¿Y al **vendedor** al que Contabilidad le asigna una orden que no cotizó él, o cuando Finanzas **rechaza o aprueba** el despacho de su orden? | Fases 6 y 7 | No se avisa: cada área ve su bandeja de órdenes y el vendedor ve la decisión de Finanzas en su orden. La campana avisa al encargado de bodega cuando se aprueba un despacho (D13) y al vendedor si un correo de su orden no se pudo enviar. |
| 35 | La matriz de permisos (§2) incluye "Gestionar bodegas (y su encargado), tipos de cliente, formas de pago", pero ninguna fase tiene esa pantalla. ¿Se necesita poder **editar o desactivar** bodegas, **cambiar la bodega por defecto** y administrar tipos de cliente y formas de pago desde la aplicación? | Fases 6 y 7 | Solo se pueden **agregar bodegas** desde el registro del cliente (Fase 6). Tipos de cliente, formas de pago y la bodega por defecto salen de los datos de ejemplo (`pnpm db:seed`). |
| 36 | ¿Se necesita poder **anular o corregir un pago** mal registrado (monto, referencia, comprobante o parte equivocados)? ¿Y registrar un pago **mayor** que lo pendiente (saldo a favor del cliente)? | Fase 7 | Un pago registrado no se cambia ni se borra desde la aplicación (la pantalla pide confirmación antes de guardarlo). Un pago no puede superar lo que falta por cobrar de la orden o de la parte. |
| 37 | ¿Finanzas debe poder **retirar una aprobación** de despacho mientras Bodega no haya despachado, o **rechazar** una orden ya aprobada? | Fases 7 y 8 | No: según el diagrama de §1.4, una orden aprobada solo pasa a despachada. Una orden rechazada sí se puede aprobar después. |
| 38 | Cuando Bodega despacha, ¿se envía un **correo al cliente** con el transportista y el número de guía? ¿Se avisa en la campana al **vendedor** de la orden (y a Finanzas o Contabilidad)? | Fase 8 | No se avisa a nadie: el despacho (transportista, guía, quién y cuándo) se ve en la orden, y la orden sale de la bandeja de Bodega. |
| 39 | ¿Se necesita poder **corregir o anular un despacho** mal registrado (guía o transportista equivocados)? ¿Y **despachos parciales** (una orden que sale en varios envíos, con varias guías)? | Fase 8 | Una orden se despacha completa y una sola vez (el modelo aprobado tiene un despacho por orden). El despacho no se cambia ni se borra desde la aplicación (la pantalla pide confirmación antes de guardarlo). |
| 40 | ¿Cada usuario de Bodega debe ver **solo las órdenes de su bodega** (la que tiene a cargo), o todas? | Fase 8 | Ve todas las órdenes con despacho aprobado o ya despachadas, como dice la matriz de §2; la bandeja indica de qué bodega sale cada una. |
| 41 | ¿Se acepta una **tolerancia de centavos** entre lo facturado y lo acordado (el proveedor puede redondear distinto el IVA)? ¿Y una factura que coincide debería quedar **`CONFORME` sola**, sin pasar por Contabilidad? | Fase 9 | La comparación es exacta y se muestra cada diferencia. Contabilidad marca siempre `CONFORME` u `OBSERVADA`; si el total no cuadra o hay cantidades o productos distintos, dejarla conforme exige una observación (centavos de redondeo por línea, con el total igual, no la exigen). |
| 42 | ¿Contabilidad debe poder **cambiar la orden** de una factura ya asociada (el proveedor escribió el número de otra orden suya), **reabrir** una factura `CONFORME` o **descartar** una factura cargada por error? | Fase 9 | No: según el diagrama de §1.4, una factura asociada solo pasa a conforme u observada, y conforme es el estado final. Si la orden es otra, se observa y se pide una factura nueva. |
| 43 | ¿Se avisa en la campana a **Contabilidad** cuando llega una factura (o cuando queda sin asociar o con diferencias)? ¿Se envía un **correo al proveedor** cuando su factura queda observada? | Fase 9 | No se avisa a nadie: las facturas aparecen en la bandeja "Facturas de proveedor" y en el bloque de facturas de la orden. |
| 44 | ¿Un proveedor puede facturar una orden en **varias facturas parciales** que sumen lo acordado? ¿Y emitir **una factura para varias órdenes**? | Fase 9 | Cada factura corresponde a un proveedor y una orden (§1.8.6) y se compara contra **todo** lo pedido a ese proveedor en esa orden. Si llegan varias, cada una muestra las demás; una factura con más de un N.º de orden queda sin asociar. |
| 45 | ¿Solo se aceptan facturas enviadas desde el **correo de facturación registrado** del proveedor? ¿Hay que procesar **notas de crédito**, o adjuntos comprimidos (**.zip**)? | Fase 9 | Se procesa cualquier correo que llegue al buzón (el proveedor se reconoce por el RUC del XML, no por el remitente). Solo se leen facturas en XML suelto; lo demás queda en "Correos con problema" con su motivo. |
| 46 | ¿El historial debe mostrar también las **cotizaciones que no llegaron a orden** (borradores y anuladas) y los **cambios en usuarios y bodegas**? ¿Se necesita **exportarlo** (Excel o PDF)? | Fase 10 | Solo órdenes de pedido, en pantalla. Lo demás queda guardado en `erp.auditoria`, sin pantalla. |
| 47 | ¿La forma de pago debe ser **obligatoria** para aprobar la cotización? *(Las cuotas y los meses ya se respondieron: D36.)* | Proforma | Es opcional: si falta, Contabilidad la define como antes. |

Pendientes que **no son preguntas** sino aprobaciones / insumos:
- Confirmar los supuestos de implementación marcados **(confirmar)** en `MEMORY.md` §3 (estado `COT_APROBADA`, numeración que reinicia cada año, datos de ejemplo del catálogo), §3.1 (bloqueo a los 5 intentos con desbloqueo por un Admin, sesión de 12 h, contraseñas definidas por el Admin, aspecto visual provisional), §3.2 (el Admin edita y aprueba cotizaciones de cualquier vendedor; el vendedor puede corregir datos de un cliente ya registrado; si un precio cambió no se aprueba sin revisar; un borrador se puede guardar vacío), §3.3 (3 intentos automáticos de envío, uno por minuto; reenvía el vendedor de la orden o un Admin; el PDF del proveedor lo ven Admin, Contabilidad y Finanzas, y no lleva datos del cliente) y §3.4 (el registro no se corrige después de guardado; la identificación del cliente no se edita; las partes de pago son dos o más, sin máximo; al cambiar el vendedor la orden pasa al nuevo y la cotización queda con quien la hizo; el vendedor ve en su orden lo que definió Contabilidad; bodega nueva con código automático y encargado obligatorio) y §3.5 (abonos permitidos también en un pago completo; comprobante de hasta 5 MB en PDF, PNG o JPG; el detalle de pagos y los comprobantes solo los ven Admin y Finanzas; el vendedor y Bodega ven en la orden lo pagado, el saldo y el comentario de Finanzas; se avisa solo al encargado de la bodega, no a todos los usuarios de Bodega) y §3.6 (la vista imprimible es la pantalla de la orden de empaque, sin un PDF propio; la orden de empaque no muestra precios; transportista y número de guía son texto libre, sin catálogo de transportistas; la orden sale de la bodega que le asignó Contabilidad; el vendedor, Contabilidad y Finanzas ven el despacho en la orden) y §3.7 (el buzón se revisa cada 5 minutos y solo los correos de los últimos 30 días; un correo con problema no se reintenta; la factura se registra aunque llegue sin PDF; el PDF es opcional también en la carga manual; XML y PDF de hasta 5 MB; el bloque de facturas de la orden y el PDF de la factura los ven solo Admin, Contabilidad y Finanzas) y §3.8 (Contabilidad no ve la forma de pago ni la referencia de los pagos en el historial; el filtro de fechas usa la fecha de creación de la orden; 25 órdenes por página).
- Repetir la validación del SRI real (Fase 0.3) desde el servidor de producción antes de usar allí `SRI_MODO=real`.
- Formato del **texto de los correos** (el usuario lo enviará; mientras tanto se usan plantillas provisionales). El de los PDF ya está aplicado (D38). También los datos de Posi que deban ir en el PDF (RUC, dirección).
- Al pasar a producción: regla de partes de pago por tipo de cliente, servidor de correo real, ubicación definitiva del N.º de orden en la factura y conexión a la BD real del e-commerce.

---

## 7. Criterios de aceptación (mapeo)

| Criterio | Dónde se cumple | Cómo se verifica |
|---|---|---|
| Extraer PDF de un correo | Fase 9 (9.1–9.5) ✅ | Prueba de integración (`tests/facturas.test.ts`): correo de ejemplo con XML + PDF enviado por SMTP a GreenMail y leído por IMAP → la factura aparece asociada a la orden y su PDF se descarga idéntico al enviado. En la app: `pnpm facturas:ejemplo` + "Revisar el buzón ahora" |
| Usuario y contraseña con diferentes permisos | Fases 2–3, sección 2 | Pruebas por rol (200/403), usuario con varios roles, E2E con un usuario por rol |
| Definir base de datos con sus tablas | Sección 3 + Fase 2 | Migraciones desde cero ejecutables, seeds, diagrama ER y diccionario de datos |

## 8. Seguridad y restricciones
- Ninguna credencial en el repositorio: `.env` (ignorado) y `.env.example` sin valores.
- Datos de ejemplo **ficticios** (RUC, nombres, correos de dominio de prueba).
- El resto del ERP solo **lee** el catálogo a través de `CatalogoProvider`.
- Archivos subidos: solo PDF/XML/imagen, límite de tamaño, nombre aleatorio en disco.
- Toda acción sensible queda en `auditoria`.
- No se modifica nada fuera de `erp_prototipo/`, `erp_api/` y archivos raíz del workspace.
