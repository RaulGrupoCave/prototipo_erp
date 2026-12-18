# MEMORY.md — Memoria del proyecto Positronics ERP

Registro vivo de **decisiones confirmadas**, **estado actual** y **glosario**. Debe coincidir siempre con [PLAN.md](PLAN.md). Reglas de trabajo en [AGENTS.md](AGENTS.md).

---

## 1. Estado actual

| Campo | Valor |
|---|---|
| Fase | **Fases 1 y 2 terminadas** (infraestructura base y base de datos). Sigue la **Fase 3 — Autenticación y permisos**. |
| Código | Workspace pnpm en la raíz. `erp_api/` creado (Fastify + Kysely + PostgreSQL) con migraciones, seeds y 42 pruebas pasando. `erp_prototipo/` solo cambió `vite.config.ts` (proxy `/api`). |
| Base de datos | 36 tablas en los esquemas `catalogo` y `erp`. Diagrama ER y diccionario: `erp_api/docs/base-de-datos.md` (generado). |
| Plan | `PLAN.md` v5 — **aprobado el 2026-12-18** (el usuario pidió comenzar las Fases 1 y 2). |
| Dependencias | Instaladas las de `PLAN.md` §5 que necesitan las Fases 1–2 (ver §3 abajo). Las demás se instalan en su fase. |
| Preguntas abiertas | **Ninguna** (1–33 respondidas). Hay supuestos de implementación por confirmar en §3. |
| Formatos de correo | Pendientes — el usuario los enviará más adelante |
| Pendiente de la Fase 0 | 0.3 Validar el servicio de consulta de RUC del SRI (se necesita antes de la Fase 4). |

---

## 2. Decisiones confirmadas (todas del 2026-12-18)

### Base de datos y catálogo
| ID | Decisión | Impacto |
|---|---|---|
| D1 | **Solo PostgreSQL** en el prototipo. | Sin MySQL ni `mysql2`. |
| D2 | **Toda la BD se crea desde cero con datos de ejemplo.** Al aprobarse el prototipo se apuntará a la BD real del e-commerce propio (BD directa o API, a decidir). | Esquema `catalogo` con datos de ejemplo + interfaz `CatalogoProvider` intercambiable. |
| D3 | **1 proveedor → N productos; un producto → un solo proveedor.** | `catalogo.productos.proveedor_id` NOT NULL. Snapshot del proveedor en cada ítem. |
| D17 | El **costo de proveedor** (valor acordado) es distinto del precio de venta y está en la BD. | `catalogo.productos.costo_proveedor`; snapshot `costo_unitario` al aprobar; base de la conciliación de facturas. |
| D31 | El costo acordado **incluye IVA**. | Se compara con el importe total de la factura; por línea se lleva a base (`/ 1.15`). |

### Cotización y Posi Box
| ID | Decisión | Impacto |
|---|---|---|
| D4 | Precios de venta **incluyen IVA**; la cotización **muestra IVA 15 %**. | `IVA_PORCENTAJE` en `parametros`. |
| D24 | Redondeo de IVA **por línea**. | Cada línea (producto individual o Posi Box) guarda total, descuento, base e IVA; el documento suma las líneas. |
| D5 | Descuento solo **%**, sin límite, sin aprobación, sobre el total de productos. | `CHECK 0–100`. |
| D23 | El cliente guarda el % de su **última cotización aprobada** y se precarga en las siguientes. | `clientes.descuento_porcentaje` se actualiza al aprobar. |
| D6 | Posi Box: máx. **4 unidades**; repetidos cuentan por unidad; varias boxes iguales. | Trigger `Σ cantidad ≤ 4`; `cotizacion_boxes.cantidad`. |
| D7 | Tipos **Preestablecida** (precio fijo) y **Personalizada** (precio del vendedor). | Campo `tipo`; única excepción a "precio no editable". |
| D25 | Precio de la Personalizada: **por box completa**. | `cotizacion_boxes.precio_unitario`. |
| D22 | Preestablecidas definidas en la BD con **contenido fijo**; si el vendedor cambia productos, **se registra como Personalizada**. | `posi_box_origen_id` conserva el origen. |
| D29 | Al convertirse en Personalizada, el precio se **precarga con el de la Preestablecida** y es editable. | — |
| D8 | El vendedor **puede corregir** datos del SRI; correo **obligatorio** si no viene. | `datos_corregidos`; email NOT NULL. |
| D9 | Productos **sin stock no aparecen**; se valida stock al cotizar. | Filtro `stock > 0`; validación al agregar y al aprobar. |

### Correos y notificaciones
| ID | Decisión | Impacto |
|---|---|---|
| D12 | La orden de pedido se envía como **PDF adjunto**. | Módulo `documentos` + librería de PDF (pendiente de autorización). |
| D26 | **Cada proveedor recibe un correo solo con sus productos.** | Un PDF por proveedor (`orden_proveedor_documentos`); una orden con N proveedores espera N facturas. |
| D27 | El PDF del proveedor muestra **solo el precio acordado**. | Sin precios de venta ni descuento del cliente. |
| D13 | Aviso a Bodega **cuando Finanzas aprueba el pago**: **notificación en la app + correo al usuario encargado**. | `bodegas.encargado_usuario_id`; tabla `notificaciones`. |
| D14 | Servidor de correo aún no definido → **GreenMail** (SMTP + IMAP) para simular. | Se usan protocolos estándar para adaptarlo luego. |

### Finanzas, Bodega y Facturas
| ID | Decisión | Impacto |
|---|---|---|
| D28 | **Contabilidad**, al registrar al cliente, define la **condición de pago**: completo o por partes. | `ordenes_pedido.condicion_pago`, `orden_partes_pago`. |
| D32 | Las partes de pago dependerán del **tipo de cliente**; **en el prototipo basta con número de partes y monto de cada una**. | Sin reglas por tipo de cliente en el prototipo. |
| D15 / D33 | **Finanzas registra** cada pago con **forma de pago, referencia y comprobante adjunto**. | Tablas `formas_pago`, `pagos`. |
| D34 | **Finanzas aprueba cuándo se puede despachar, sin importar el pago**; el encargado sabe cuándo despachar. | Estado `OP_DESPACHO_APROBADO`; tabla `aprobaciones_despacho`; el saldo pendiente es solo informativo. |
| D19 | Bodega marca **despachada** y registra **guía y transportista**. | `despachos.transportista`, `despachos.numero_guia`. |
| D16 | N.º de orden en un campo de la factura; **provisionalmente "Información adicional"**. | Búsqueda de `OP-AAAA-NNNNNN` en `infoAdicional` del XML; respaldo en PDF y asunto. |
| D18 | Se procesan **XML y PDF** de la factura. | `fast-xml-parser` (pendiente de autorización); `factura_proveedor_detalles`. |

### Usuarios
| ID | Decisión | Impacto |
|---|---|---|
| D20 | Roles: Admin, Vendedor, Contabilidad, Finanzas, Bodega. **Un usuario puede tener varios roles.** | Tabla `usuario_roles`; permisos = unión. |
| D21 | El vendedor **solo ve sus** cotizaciones y órdenes. | Filtro en el back-end. |

### Del requerimiento inicial
- Precio de productos **no editable**; descuento opcional sobre el total de productos.
- La cotización solo se edita en borrador; al aprobarla se convierte en **Orden de pedido** y se envía a **cliente**, **proveedor** y **vendedor** (respaldo).
- **Contabilidad** registra al cliente: Tipo de cliente, Vendedor (de la sesión, editable solo por Contabilidad) y Bodega (una por defecto, con opción de agregar más).
- **Sin aprobación de Finanzas no se despacha** (la aprobación es del despacho, no depende del saldo — D34).
- Bodega ve en la app la orden con el contenido de cada Posi Box.
- Contabilidad revisa que la factura del proveedor y los valores a pagar coincidan con lo acordado; Finanzas y Contabilidad la consultan.
- Contabilidad y Finanzas ven el historial (vendedor, cliente, N.º de orden).

---

## 3. Decisiones técnicas de las Fases 1 y 2 (2026-12-18)

Tomadas al implementar. No cambian reglas de negocio; las marcadas **(confirmar)** son supuestos que el usuario puede corregir.

| ID | Decisión | Motivo |
|---|---|---|
| T1 | PostgreSQL del prototipo en el puerto **5433** (`DB_PORT`). | El 5432 ya estaba ocupado en la máquina de desarrollo. |
| T2 | Las columnas de `erp` que apuntan al catálogo (`producto_id`, `proveedor_id`, `posi_box_origen_id`) son **referencias lógicas, sin llave foránea**. | En producción el catálogo vendrá del e-commerce (D2); por eso también se guarda el snapshot. |
| T3 | Estados de la cotización: `COT_BORRADOR`, **`COT_APROBADA`**, `COT_ANULADA`. Estados de la orden con prefijo `OP_`, como en el plan. | El plan no nombraba el estado de la cotización ya aprobada. **(confirmar)** |
| T4 | `created_at` reemplaza a `creado_en` / `creada_en` del plan. `erp.auditoria` no tiene `updated_at` (solo inserción). | Evitar columnas duplicadas. |
| T5 | Códigos de permiso definidos en `erp_api/src/seeds/datos.ts` (20 permisos). El permiso de Finanzas es `despacho.aprobar` (el plan usaba `pago.aprobar` como ejemplo, anterior a D34). La visibilidad usa `orden.ver_propias` / `orden.ver_todas` / `orden.ver_despacho`. | Reflejar la matriz de `PLAN.md` §2. |
| T6 | Migraciones en **SQL plano** (`erp_api/src/migrations/NNNN_*.sql`) con un ejecutor propio. Los **tipos de Kysely y el diccionario de datos se generan** desde la base con `pnpm db:docs`; una prueba falla si quedan desactualizados. | SQL legible para revisar el modelo; sin dependencias extra (no se usó `kysely-codegen`). |
| T7 | Reglas reforzadas en la BD con disparadores: máx. 4 unidades por box, despacho solo con aprobación de Finanzas, máquina de estados de la orden, líneas de orden inmutables, auditoría de solo inserción. | PLAN §1.2 ("se refuerzan en BD") y la regla dura de §1.4. |
| T8 | La suma de las partes de pago = total de la orden se validará **en el servicio** (Fase 6), no en la BD. | Mantener simple la BD; el plan no lo pedía en BD. |
| T9 | Numeración `COT/OP-AAAA-NNNNNN` con `erp.siguiente_numero()`; **reinicia cada año**, año según hora de Ecuador (`America/Guayaquil`). | Implícito en `secuencias(codigo, anio)`. **(confirmar)** |
| T10 | Contraseñas de los usuarios de ejemplo: aleatorias en cada `db:seed`, guardadas solo en `erp_api/.credenciales-seed.local` (ignorado por git). Opcional: `SEED_PASSWORD_USUARIOS` en `.env`. | Ninguna credencial en el repositorio. |
| T11 | Las pruebas usan una base aparte, `<DB_NAME>_test`, que se recrea en cada ejecución. | No tocar los datos de desarrollo. |
| T12 | Un solo `pnpm-lock.yaml` en la raíz (workspace); se eliminó el de `erp_prototipo/`. `allowBuilds` para `argon2` y `esbuild`. | Requisito del workspace de pnpm. |
| T13 | La API se ejecuta con `tsx`; su `build` solo verifica tipos (`tsc --noEmit`). | Suficiente para el prototipo. |
| T14 | `erp_api` usa ESLint con los mismos paquetes que ya usaba el front (`eslint`, `@eslint/js`, `typescript-eslint`, `globals`). | Necesario para el script `lint` de la Fase 1.5; no son paquetes nuevos en el repositorio. |
| T15 | Datos de ejemplo inventados: catálogo de **accesorios tecnológicos** (20 productos, 3 sin stock, 1 con stock bajo), 4 proveedores, 3 Posi Box, tipos de cliente (Consumidor final, Distribuidor, Mayorista, Corporativo), 2 bodegas y un segundo vendedor. | Plan 2.2. El rubro y los tipos de cliente son supuestos. **(confirmar o enviar datos reales de ejemplo)** |

**Dependencias instaladas en `erp_api`:** `fastify`, `kysely`, `pg`, `zod`, `argon2` · dev: `tsx`, `vitest`, `typescript`, `@types/node`, `@types/pg`, y ESLint (T14). Docker: `postgres:17-alpine`, `greenmail/standalone:2.1.3`.

**Pendientes de instalar en su fase:** `react-router`, `@tanstack/react-query`, `@fastify/cookie`, `@fastify/multipart`, `jose`, `nodemailer`, `imapflow`, `mailparser`, `fast-xml-parser`, `pdf-parse`/`unpdf`, `pdfkit`, `@playwright/test`.

### Propuestas pendientes de confirmar

| Tema | Propuesta actual | Pregunta |
|---|---|---|
| Revalidación de stock | Al aprobar la cotización | — (incluida en el plan) |

---

## 4. Glosario

| Término | Significado |
|---|---|
| **Cotización** | Documento editable que crea el vendedor (`COT-AAAA-NNNNNN`). |
| **Orden de pedido (OP)** | Cotización aprobada, inmutable (`OP-AAAA-NNNNNN`). Se envía como PDF adjunto. |
| **Línea** | Cada producto individual o cada Posi Box de una cotización; unidad de cálculo y redondeo del IVA. |
| **Posi Box** | Grupo de hasta 4 unidades de productos vendido como una unidad. |
| **Posi Box Preestablecida** | Box definida en la BD con contenido y precio fijos. |
| **Posi Box Personalizada** | Box armada (o modificada) por el vendedor, con precio por box completa que él ingresa. |
| **Costo acordado** | Precio que se paga al proveedor por un producto; distinto del precio de venta. |
| **Snapshot** | Copia de precio, costo, producto y proveedor al momento de cotizar/aprobar. |
| **Encargado de bodega** | Usuario asignado a una bodega; recibe notificación y correo cuando hay una orden por despachar. |
| **SRI** | Servicio de Rentas Internas (Ecuador): fuente de datos del RUC. |
| **RIDE** | PDF de un comprobante electrónico del SRI; viene junto al XML. |
| **Información adicional** | Sección `infoAdicional` del XML de la factura; ahí se espera el N.º de orden. |
| **CatalogoProvider** | Interfaz del back-end para leer productos, proveedores, costos, stock y Posi Box. |
| **GreenMail** | Servidor de correo de pruebas (SMTP + IMAP) usado en el prototipo. |

---

## 5. Historial de cambios de este documento

| Fecha | Cambio |
|---|---|
| 2026-12-18 | Creación. PLAN v1; respuestas 1–9 → D1–D9; PLAN v2. |
| 2026-12-18 | Respuestas 10–24 → D12–D25; BD desde cero con datos de ejemplo (D2 actualizado); esquema `ecommerce` renombrado a `catalogo`; PLAN v3. |
| 2026-12-18 | Respuestas 31–33 → D32–D34 (partes de pago simples en el prototipo, Finanzas registra pagos, Finanzas aprueba el despacho sin importar el saldo); estado renombrado a `OP_DESPACHO_APROBADO`; PLAN v5 sin preguntas abiertas. |
| 2026-12-18 | Respuestas 25–30 → D26–D31 (correo y PDF por proveedor con costo acordado, aviso a Bodega al aprobar pago, precio precargado al convertir box, condición de pago definida por Contabilidad, costo con IVA); PLAN v4. |
| 2026-12-18 | Plan aprobado. **Fases 1 y 2 implementadas**: workspace, `erp_api/`, Docker (PostgreSQL + GreenMail), migraciones, seeds, diagrama ER y diccionario. Decisiones técnicas T1–T15 (§3). |
