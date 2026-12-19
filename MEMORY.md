# MEMORY.md — Memoria del proyecto Positronics ERP

Registro vivo de **decisiones confirmadas**, **estado actual** y **glosario**. Debe coincidir siempre con [PLAN.md](PLAN.md). Reglas de trabajo en [AGENTS.md](AGENTS.md).

---

## 1. Estado actual

| Campo | Valor |
|---|---|
| Fase | **Fases 1 a 7 terminadas** (infraestructura, base de datos, autenticación y permisos, cotización → orden de pedido, PDF + correos + notificaciones, registro del cliente en Contabilidad, pagos y aprobación del despacho en Finanzas). Sigue la **Fase 8 — Bodega: despacho**. |
| Código | Workspace pnpm en la raíz. `erp_api/`: migraciones, seeds y módulos `auth`, `usuarios`, `auditoria`, `sri`, `clientes`, `catalogo`, `cotizaciones` (crear, editar, aprobar, anular), `ordenes` (consulta con líneas), `archivos`, `documentos` (PDF de la orden), `correo` (cola SMTP + bitácora), `notificaciones`, `contabilidad` (registro del cliente y condición de pago), `maestros` (alta de bodegas) y `finanzas` (pagos con comprobante, aprobar / rechazar el despacho y aviso a Bodega); **299 pruebas pasando**. `erp_prototipo/`: login, menú por permisos, Inicio, usuarios, listados, editor de cotización, detalle de cotización / orden con **descarga del PDF y bitácora de correos**, **campana de notificaciones**, **registro de clientes** (bandeja de Contabilidad + formulario de registro) y **pagos y despacho** (bandeja de Finanzas + pantalla de pagos de la orden). |
| Base de datos | 36 tablas en los esquemas `catalogo` y `erp`. Diagrama ER y diccionario: `erp_api/docs/base-de-datos.md` (generado). |
| Plan | `PLAN.md` v5 — **aprobado el 2026-12-18** (el usuario pidió comenzar las Fases 1 y 2). |
| Dependencias | Instaladas las de `PLAN.md` §5 que necesitan las Fases 1–6 (ver §3 abajo; la Fase 5 agregó `pdfkit` y `nodemailer`; la Fase 6 no agregó ninguna; la Fase 7 agregó `@fastify/multipart`). Las demás se instalan en su fase. |
| Preguntas abiertas | **Cuatro** (`PLAN.md` §6): n.º 34, avisos en la campana para Contabilidad, Finanzas y el vendedor (orden asignada, despacho rechazado o aprobado); n.º 35, pantalla para gestionar maestros (editar / desactivar bodegas, bodega por defecto, tipos de cliente, formas de pago); n.º 36, anular o corregir un pago y aceptar pagos mayores que lo pendiente; n.º 37, retirar una aprobación de despacho. No bloquean. Hay supuestos de implementación por confirmar en §3, §3.1, §3.2, §3.3, §3.4 y §3.5. |
| Formatos de correo y del PDF | Pendientes — el usuario los enviará más adelante. Mientras tanto: plantillas y diseño provisionales (T45, T53). |
| Pendiente de la Fase 0 | 0.3 Validar el servicio de consulta de RUC del SRI. **Sigue pendiente:** el 2026-12-18 el servicio público no respondió desde el equipo de desarrollo (timeout). La Fase 4 funciona con el SRI de ejemplo (`SRI_MODO=mock`); el adaptador `real` está escrito pero **sin probar contra el servicio** (T34). |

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
| D12 | La orden de pedido se envía como **PDF adjunto**. | Módulo `documentos` + `pdfkit` (T45). |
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

**Dependencias instaladas en `erp_api`:** `fastify`, `@fastify/cookie`, `@fastify/multipart` (Fase 7), `kysely`, `pg`, `zod`, `argon2`, `jose`, `pdfkit`, `nodemailer` (estas dos en la Fase 5) · dev: `tsx`, `vitest`, `typescript`, `@types/node`, `@types/pg`, `@types/pdfkit`, `@types/nodemailer`, y ESLint (T14). Docker: `postgres:17-alpine`, `greenmail/standalone:2.1.3`.

**Dependencias instaladas en `erp_prototipo` (Fase 3):** `react-router`, `@tanstack/react-query`.

**Pendientes de instalar en su fase:** `imapflow`, `mailparser`, `fast-xml-parser`, `pdf-parse`/`unpdf`, `@playwright/test`.

### 3.1 Decisiones técnicas de la Fase 3 (2026-12-18)

| ID | Decisión | Motivo |
|---|---|---|
| T16 | **Sesión:** JWT de acceso (HS256, 15 min) en la cookie `erp_acceso` (`Path=/api`) + **refresh token** opaco en la cookie `erp_refresco` (`Path=/api/auth`). Ambas `httpOnly` y `SameSite=Strict` (protege de CSRF); `Secure` en producción. En `erp.sesiones` solo se guarda el **SHA-256** del refresh token, que **rota** en cada renovación. La sesión dura **12 h** como máximo y renovar no la alarga. | PLAN §2 ("cookie httpOnly + JWT de corta duración"). Duraciones configurables (`AUTH_ACCESO_MINUTOS`, `AUTH_SESION_HORAS`). **(confirmar duraciones)** |
| T17 | `JWT_SECRET` es **obligatoria en producción**. En desarrollo y pruebas puede faltar: la API genera un secreto aleatorio en memoria al arrancar (las sesiones abiertas se renuevan solas con el refresh token). | Ninguna credencial en el repositorio y el `.env` de desarrollo sigue funcionando sin cambios. |
| T18 | **Bloqueo:** a los **5** intentos fallidos seguidos (`AUTH_MAX_INTENTOS`) el usuario queda bloqueado **hasta que un Admin lo desbloquee** (botón "Desbloquear") o le asigne una contraseña nueva. No hay desbloqueo automático por tiempo. `pnpm db:seed` también deja en cero a los usuarios de ejemplo. | El modelo aprobado solo tiene `intentos_fallidos` (sin fecha de bloqueo). El plan no fijaba N ni cómo se desbloquea. **(confirmar)** |
| T19 | Los roles y permisos **se leen de la base en cada petición**; no viajan dentro del JWT. | Un cambio de roles, una desactivación o un cierre de sesión tienen efecto **inmediato**, sin esperar a que venza el JWT. |
| T20 | La guarda se llama `requierePermiso('a', 'b')` (el plan la escribía `requirePermission`) y deja pasar con **cualquiera** de los permisos indicados. 401 sin sesión, 403 sin permiso. | Dominio en español (AGENTS §6). |
| T21 | **Visibilidad (D21):** `alcanceDeOrdenes(usuario)` traduce los permisos `orden.ver_*` a un alcance que los repositorios aplican en el `WHERE` (listado y consulta por id). Un documento ajeno responde **404**, igual que uno inexistente. Con varios roles el alcance **se suma** (Vendedor + Bodega = lo propio + lo que está por despachar). Bodega no ve cotizaciones. | PLAN §2 y 3.3. |
| T22 | Para aplicar y probar el filtro se adelantaron las consultas de **solo lectura** `GET /api/cotizaciones[/:id]` y `GET /api/ordenes[/:id]` (solo la cabecera). Crear, editar y el detalle con líneas llegan en la Fase 4. | Sin ningún endpoint no había dónde aplicar el punto 3.3. |
| T23 | **Usuarios:** no se borran, **se desactivan** (quedan referenciados por cotizaciones, órdenes y auditoría). El nombre de usuario no se cambia. Contraseña mínima de **8** caracteres; **la define el Admin** al crear o editar (no hay "cambiar mi contraseña" ni recuperación por correo: no están en el plan). Un Admin no puede desactivarse ni quitarse el rol ADMIN (siempre queda uno activo). Cambiar la contraseña o desactivar cierra las sesiones de ese usuario. | PLAN 3.5. **(confirmar si se necesita que cada usuario cambie su contraseña)** |
| T24 | **Auditoría:** función `registrarAuditoria` (módulo `auditoria`), siempre dentro de la transacción del cambio. En esta fase registra `CREAR`, `EDITAR` y `DESBLOQUEAR` de usuarios y `BLOQUEAR` (sistema). Nunca guarda contraseñas ni hashes. Los inicios de sesión no se auditan (queda `ultimo_login`). | AGENTS §6; el historial completo es la Fase 10. |
| T25 | **Formato de la API:** JSON en *camelCase*; errores como `{ error: { codigo, mensaje, campos? } }` (`campos` = mensaje por campo de formulario). El dinero viaja como texto con 2 decimales. | Un solo formato para que el front muestre los errores junto a cada campo. |
| T26 | **Front:** `react-router` + `@tanstack/react-query`. El menú y las guardas de ruta salen de una sola lista (`app/navegacion.ts`). Si el acceso vence, el cliente de API lo renueva solo y repite la petición. Cerrar sesión recarga la aplicación en el login (no queda nada del usuario anterior en memoria). Los códigos de rol y permiso se importan **solo como tipos** desde `erp_api`. `zod` todavía no se usa en el front: valida la API y el front muestra sus mensajes. | PLAN 3.4. Compartir esquemas completos se evaluará en la Fase 4, con los formularios de cotización. |
| T27 | **Aspecto visual provisional:** CSS propio, fuentes del sistema (no se descarga nada de terceros), azul marino + amarillo de etiqueta. Los colores están en variables al inicio de `erp_prototipo/src/index.css`. | No hay manual de marca. **(confirmar o enviar colores y logo de Positronics)** |
| T28 | El front no tiene pruebas automatizadas todavía: la Fase 3 se verificó a mano en el navegador (login, bloqueo y desbloqueo, alta con varios roles, menú por rol, vista móvil). Las E2E con Playwright son de la Fase 11. | PLAN 11.3. |

### 3.2 Decisiones técnicas de la Fase 4 (2026-12-18)

| ID | Decisión | Motivo |
|---|---|---|
| T29 | **La cotización se guarda completa**: `POST /api/cotizaciones` crea el borrador y `PUT /api/cotizaciones/:id` lo reemplaza (cliente, descuento, productos y Posi Box). Mientras se arma, `POST /api/cotizaciones/calcular` devuelve importes por línea, totales y stock **sin guardar**. El navegador solo envía qué productos y cuántos; precios, costos, totales y tipo de box salen siempre del back-end. | "Totales siempre en el back-end" (AGENTS §6) y una auditoría legible: una fila por guardado, no por tecla. |
| T30 | **El tipo de la Posi Box lo decide el back-end**: una box con origen cuyo contenido es idéntico al de la preestablecida es `PREESTABLECIDA` (nombre y precio del catálogo; lo que envíe el navegador se ignora). Si cambia un producto o una cantidad es `PERSONALIZADA`, conserva `posi_box_origen_id` y su precio parte del de la preestablecida (D22, D29). Si el vendedor vuelve a dejar el contenido original, vuelve a ser Preestablecida con su precio fijo. | D22: "internamente se registra como Personalizada". |
| T31 | **Snapshot:** precio, costo y proveedor se toman del catálogo en cada guardado del borrador y **otra vez al aprobar** (ese es el definitivo). Si al aprobar cambió el total a pagar o el tipo de alguna box respecto de lo guardado, **no se aprueba** (409) y se pide abrir, revisar y guardar de nuevo. Un cambio solo de costo no detiene la aprobación: se copia el costo vigente. | Que el cliente nunca reciba una orden con un total distinto al que vio el vendedor. **(confirmar)** |
| T32 | **Quién modifica una cotización:** su vendedor, o un **Administrador** (edita, aprueba y anula las de cualquiera; la orden queda a nombre del vendedor original). Contabilidad y Finanzas las ven pero no las cambian (403). Un vendedor que además tiene un rol que "ve todas" sigue sin poder tocar las ajenas (403). Una cotización que el usuario no puede ver responde 404. | La matriz de PLAN §2 marca editar y aprobar para Admin sin decir "propias". **(confirmar)** |
| T33 | **Cliente:** se crea o actualiza **al guardar la cotización** (misma transacción). Nuevo → `PRE_REGISTRO` con el vendedor de la sesión. El vendedor puede corregir nombre, dirección, ciudad, correo y teléfono **también de un cliente ya REGISTRADO**; no toca tipo de cliente, vendedor asignado, bodega ni estado (eso es de Contabilidad, Fase 6). `datos_corregidos` = lo guardado difiere de lo que respondió el SRI (lo que el SRI no trae, como el correo, no cuenta). `sri_raw` guarda los datos leídos + la respuesta original. | D8, PLAN 4.2–4.3. **(confirmar que el vendedor pueda corregir a un cliente ya registrado)** |
| T34 | **SRI:** adaptador `mock` (por defecto) o `real` según `SRI_MODO`. El `mock` conoce a los 3 clientes del seed y a 2 contribuyentes nuevos (uno con correo). El `real` usa el servicio público "SRI en línea" (`SRI_URL_BASE`): solo consulta por RUC —una cédula se prueba como `cédula + 001`—, no devuelve correo y **no está validado contra el servicio** (pendiente 0.3). Caché **en memoria** de 24 h (`SRI_CACHE_MINUTOS`), también del "no existe"; un fallo del SRI responde 503 y no bloquea: el vendedor escribe los datos a mano. La identificación viaja en el cuerpo de un `POST`, no en la dirección. | PLAN 4.4. La caché se pierde al reiniciar la API (suficiente para el prototipo). |
| T35 | **Dígito verificador** estricto: cédula y RUC de persona natural (módulo 10), sociedad privada y entidad pública (módulo 11). | PLAN 4.1. Aviso para producción: el SRI ha informado de RUC de sociedades que no cumplen el módulo 11; habría que relajar esa validación con datos reales. **(verificar al pasar a producción)** |
| T36 | **Stock:** la vista previa lista los faltantes (pedido vs. disponible, sumando individual + dentro de boxes × N.º de boxes); **guardar y aprobar** los rechazan con 409 `STOCK_INSUFICIENTE` nombrando el producto. El ERP no reserva stock: por eso se revalida al aprobar. Una preestablecida sin stock de algún producto aparece deshabilitada en el selector. | D9, PLAN §1.7. |
| T37 | Un borrador **se puede guardar sin productos** (para dejar listo al cliente), pero no se aprueba vacío. | El plan no lo definía. **(confirmar)** |
| T38 | Se incluyó **anular** el borrador (`POST /api/cotizaciones/:id/anular` → `COT_ANULADA`), con el mismo permiso que editar. | Está en el diagrama de estados de PLAN §1.4 y no tenía tarea propia. |
| T39 | **Aprobar** (una transacción): revalida stock, rehace el snapshot, pasa a `COT_APROBADA`, crea la orden `OP-AAAA-NNNNNN` en `OP_ENVIADA` con la copia inmutable de las líneas, guarda el % en el cliente (D23) y crea `orden_proveedor_documentos` con **el total que se espera que facture cada proveedor**. Bodega y condición de pago quedan vacías (Fase 6). **El PDF y los correos de 4.12 quedan para la Fase 5**: sus librerías (`pdfkit`, `nodemailer`) se instalan en esa fase; las órdenes ya creadas tienen todo lo necesario para generarlos. | Orden de las fases del plan. |
| T40 | **Errores de formulario con la ruta completa del dato** (`cliente.email`, `boxes.1.precioUnitario`, `items.0.cantidad`) para marcarlos en su campo. Códigos nuevos: `STOCK_INSUFICIENTE` (409), `SRI_SIN_DATOS` (404), `SRI_NO_DISPONIBLE` (503). | Formularios con listas (T25). |
| T41 | **El costo del proveedor no sale por la API** en catálogo, vista previa, cotización ni orden. Se guarda en las líneas para los PDF de proveedor (Fase 5) y la conciliación (Fase 9). | Quien cotiza no lo necesita. |
| T42 | **Front:** el editor guarda en memoria lo elegido, pide la vista previa a la API con un pequeño retraso y **guarda solo con el botón** (Enter no envía nada). Para aprobar hay que tener el borrador guardado; "Aprobar y generar orden" guarda lo pendiente, pide confirmación y lleva a la orden. Cotizaciones aprobadas / anuladas y órdenes se ven en un detalle de solo lectura compartido. Los esquemas `zod` siguen solo en la API (T26): el front muestra sus mensajes. | PLAN 4.5–4.12. |
| T43 | **Pruebas:** 74 nuevas (180 en total): unitarias de cálculo, dinero, identificación y SRI; integración de catálogo, cliente, Posi Box, stock, permisos, visibilidad, aprobación y anulación. Para dejar la base de pruebas como estaba, la ayuda `borrarCotizaciones` levanta —solo ahí— el candado de líneas inmutables. El front se verificó a mano en el navegador (sigue T28). | AGENTS §7. |

### 3.3 Decisiones técnicas de la Fase 5 (2026-12-18)

| ID | Decisión | Motivo |
|---|---|---|
| T44 | **Archivos:** módulo `archivos` (`crearAlmacen`). Se guardan en `erp_api/almacenamiento/` (`ALMACENAMIENTO_DIR`, ignorada por git) con **nombre aleatorio** dentro de una carpeta `AAAA-MM/`; el nombre original, el tipo y la huella **SHA-256** quedan en `erp.archivos`. El mismo contenido no se guarda dos veces. Solo admite PDF, XML, PNG y JPG. Las pruebas usan `almacenamiento/pruebas`, que se borra al terminar. | PLAN §8. Servirá igual para comprobantes (Fase 7) y facturas (Fase 9). |
| T45 | **PDF de la orden** con `pdfkit` (fuentes estándar, tamaño A4), en `modules/documentos/orden-pdf.ts`. Son dos documentos: el de **cliente / vendedor** (líneas, cada Posi Box con su contenido, precio, importe, descuento, base, IVA y total) y el de **cada proveedor** (solo sus productos, con la cantidad total, el precio acordado y el total). La función del PDF de proveedor **no recibe precios de venta**, así que no puede mostrarlos (D27). El diseño es **provisional**: usa los colores de la app y solo el nombre "Positronics". | PLAN 5.1. **(enviar el formato y los datos de Positronics que deban ir: RUC, dirección, logo)** |
| T46 | En el PDF del proveedor **no van datos del cliente** (ni nombre ni dirección) y sí un recuadro que le pide **escribir el N.º de orden en "Información adicional"** de su factura. Lo mismo dice su correo. | D27 solo habla de precios; lo del cliente es un supuesto. **(confirmar)** D16: de ahí leerá el número la Fase 9. |
| T47 | Un producto que va suelto y además dentro de Posi Box sale en **una sola línea** del PDF del proveedor, con la cantidad total (sueltos + por box × N.º de boxes). El total coincide con `orden_proveedor_documentos.total_costo_esperado`. | PLAN 5.1 y §1.8. |
| T48 | Los PDF se generan **dentro de la transacción que aprueba** la cotización y llevan la **fecha de la orden**: volver a generarlos da exactamente el mismo archivo. Una orden creada antes de esta fase (sin PDF) lo recibe la primera vez que alguien lo descarga. | PLAN 4.12. Lo segundo cubre las órdenes de prueba ya existentes. |
| T49 | **Cola de correos:** `erp.correos_salientes` es a la vez la cola y la bitácora. Los correos se **encolan dentro de la transacción** de aprobar y se **envían después**, con la orden ya confirmada: el primer intento es inmediato y la respuesta de "aprobar" dice cuántos salieron. Lo que falla queda en `ERROR` con su motivo y se reintenta solo cada **60 s** (`CORREO_REINTENTO_SEGUNDOS`) hasta **3 intentos** (`CORREO_MAX_INTENTOS`); después espera un reenvío manual. El reintento automático solo corre en el servidor (`jobs/cola-correos.ts`), no en las pruebas. | PLAN 5.2: un fallo del correo no revierte la orden. **(confirmar número de intentos e intervalo)** |
| T50 | Cada correo se envía tomando su fila con `FOR UPDATE SKIP LOCKED`: la cola y un reenvío manual nunca mandan dos veces el mismo. Un correo `ENVIADO` **no se vuelve a enviar** (409). | Evitar duplicados. **(confirmar si se quiere poder repetir un correo ya enviado)** |
| T51 | **Reenviar** (`POST /api/ordenes/:id/correos/:correoId/reenviar`): el **vendedor de la orden** o un **Administrador**; queda en `auditoria` (`REENVIAR`). Contabilidad, Finanzas y Bodega ven la bitácora pero no reenvían. | La matriz de PLAN §2 no tiene este permiso; se usó el mismo criterio que para aprobar (T32). **(confirmar)** |
| T52 | **Quién ve qué:** el PDF de la orden (`GET /api/ordenes/:id/pdf`) y la bitácora (`GET /api/ordenes/:id/correos`) los ve quien puede ver la orden. El **PDF de un proveedor** (`/api/ordenes/:id/proveedores/:proveedorId/pdf`) lleva costos: solo con `factura_proveedor.ver` (Admin, Contabilidad, Finanzas); al vendedor la bitácora no le da ese enlace. | T41: el costo no se muestra a quien cotiza. **(confirmar)** |
| T53 | **Plantillas** en `erp.plantillas_correo` (una por tipo), con variables `{{numeroOrden}}`, `{{clienteNombre}}`, `{{vendedorNombre}}`, `{{totalPagar}}`, `{{proveedorNombre}}`, `{{bodegaNombre}}` y `{{encargadoNombre}}`. Las provisionales están en `modules/correo/plantillas.ts` y las carga `pnpm db:seed` (que **sobrescribe** lo que haya). El asunto se fija al encolar; el cuerpo se arma al enviar, con los datos escapados, en HTML y en texto plano. Ya está la plantilla de `AVISO_BODEGA`, que se usará en la Fase 7. | PLAN 5.4: cambiar el formato es editar la tabla, sin tocar código. |
| T54 | **SMTP** con `nodemailer` detrás de la interfaz `TransporteCorreo`. Con GreenMail no pide credenciales; para un servidor real basta `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD`, `SMTP_SEGURO` y `CORREO_REMITENTE`. Remitente por defecto: `Positronics ERP <no-responder@positronics.test>`. | D14. **(definir el remitente real al elegir servidor de correo)** |
| T55 | **Notificaciones:** `GET /api/notificaciones` (las 50 más recientes + cuántas hay sin leer), `POST …/:id/leer` y `POST …/leer-todas`. Cada usuario ve solo las suyas (una ajena responde 404). Otros módulos las crean con `notificar()`, dentro de su transacción. **Hoy solo existe un aviso:** `CORREO_NO_ENVIADO`, al vendedor de la orden, cuando un correo agota sus intentos automáticos. El aviso a Bodega (D13) se conecta en la Fase 7. | PLAN 5.5. Sin ese aviso el vendedor no se enteraría de un correo fallido. Ver pregunta 34 de PLAN §6. |
| T56 | **Front:** la campana es un renglón más del menú, con contador (consulta cada 30 s) y lleva a `/notificaciones`; abrir el documento de un aviso lo marca como leído. La orden tiene "Descargar PDF" y la sección "Correos de la orden" (estado, intentos, motivo del fallo, PDF adjunto y "Reenviar"). Las descargas se piden con la sesión (`fetch` + archivo), no con un enlace directo, para que renueven el acceso si venció. | PLAN 5.5 y 5.6. |
| T57 | **Pruebas:** 54 nuevas (234 en total). Los PDF se revisan **leyendo su texto** (`tests/ayudas-pdf.ts`), no solo los datos con que se arman. El correo de las pruebas va a un transporte en memoria; hay además una prueba de **envío real por SMTP a GreenMail**, que comprueba que el adjunto llega idéntico y se omite sola si GreenMail no está levantado. El front se verificó a mano en el navegador (sigue T28). Se instalaron `@types/pdfkit` y `@types/nodemailer` (tipos de dos paquetes ya aprobados). | AGENTS §7. |

### 3.4 Decisiones técnicas de la Fase 6 (2026-12-19)

| ID | Decisión | Motivo |
|---|---|---|
| T58 | **Bandeja de cada área = el listado de órdenes filtrado por estado**: `GET /api/ordenes?estado=OP_ENVIADA` (la de Contabilidad). El filtro no amplía lo que cada usuario puede ver (sigue aplicando T21) y devuelve las órdenes **de la más antigua a la más nueva**, para atenderlas en orden de llegada. Servirá igual para las bandejas de Finanzas (Fase 7) y Bodega (Fase 8). | PLAN 6.1; evita una ruta distinta por área. |
| T59 | **Rutas del registro** (módulo `contabilidad`): `GET /api/ordenes/:id/registro-cliente` (la orden, el cliente, lo que dijo el SRI, las precargas y las listas para elegir), `POST …/registro-cliente/partes` (vista previa del pago por partes, no guarda) y `POST …/registro-cliente` (registra). Las tres piden `cliente.registrar` (Admin, Contabilidad); guardar exige además `orden.condicion_pago`, y cambiar el vendedor, `orden.cambiar_vendedor`. | Matriz de PLAN §2: son tres permisos distintos aunque hoy los tengan los mismos roles. |
| T60 | **Registrar es una sola transacción** con la orden bloqueada: datos revisados del cliente, tipo de cliente, vendedor y bodega → cliente `REGISTRADO`; condición de pago y partes; orden → `OP_CLIENTE_REGISTRADO`; una fila en `revisiones_contables` (quién, observación, vendedor anterior y nuevo si cambió) y auditoría (`REGISTRAR_CLIENTE` en la orden; `REGISTRAR` en el cliente). Un segundo intento responde **409**. | PLAN 6.4. |
| T61 | **Una vez registrado, el registro no se corrige desde la aplicación** (no hay "editar registro" ni volver a `OP_ENVIADA`). La pantalla pide confirmación antes de guardar. | El plan y la máquina de estados (§1.4) no definen una corrección posterior. **(confirmar si Contabilidad necesita poder corregir la condición de pago o la bodega después)** |
| T62 | Contabilidad corrige nombre, dirección, ciudad, correo y teléfono del cliente; **la identificación no se cambia** (identifica al cliente y ya salió en la orden enviada). `datos_corregidos` se recalcula contra lo que respondió el SRI. La pantalla muestra **lo que dijo el SRI** junto a lo que escribió el vendedor, avisa si el vendedor lo cambió, y permite "Usar los datos del SRI" o consultarlo de nuevo. | PLAN 6.2 ("revisión de lo ingresado por el vendedor; edición de datos"), D8. **(confirmar que la identificación no deba ser editable)** |
| T63 | **Pago por partes: de 2 a 12 partes**, cada una mayor que cero, y la suma debe ser **exactamente** el total de la orden (se compara en centavos, sin float). Una sola parte es un pago completo. En `COMPLETO` no se guardan partes. Se valida en el servicio (T8); el error dice cuánto falta o sobra. | D28, D32, PLAN §1.9. El mínimo y el máximo son supuestos. **(confirmar el máximo de 12)** |
| T64 | **Las sumas de las partes las hace la API**: la vista previa devuelve cuánto suman los montos escritos, cuánto falta o sobra y el total repartido en partes iguales (los centavos que no se pueden repartir van a la última parte). El front solo muestra; acepta coma decimal. | "Totales siempre calculados en el back-end" (AGENTS §6), igual que T29. |
| T65 | **Cambio de vendedor:** la orden y el cliente pasan al vendedor nuevo; él la ve y el anterior deja de verla (D21). **La cotización sigue siendo de quien la hizo**: el vendedor nuevo ve la orden pero no la cotización (la orden indica `cotizacion.visible` y no le ofrece el enlace). El nuevo debe ser un usuario **activo con el rol Vendedor**; el vendedor que ya tiene la orden siempre se puede conservar (p. ej. si la cotizó un Administrador). | PLAN 6.2 y los comentarios del modelo (`ordenes_pedido.vendedor_id`, `clientes.vendedor_id`). **(confirmar que el vendedor original deba dejar de ver la orden y que la cotización no cambie de dueño)** |
| T66 | **Cliente que ya estaba registrado:** en cada orden nueva Contabilidad lo vuelve a revisar, con su tipo de cliente y su bodega **precargados** (si esa bodega ya no está activa, la de por defecto). `registrado_por` / `registrado_en` conservan el **primer** registro; las revisiones siguientes quedan en `revisiones_contables` y en la auditoría como `EDITAR`. | Toda orden nace en `OP_ENVIADA` y necesita bodega y condición de pago propias. |
| T67 | **"Se pueden agregar más" bodegas** = alta de bodegas desde la pantalla de registro: `POST /api/bodegas` (módulo `maestros`, permiso `maestros.gestionar`: Admin y Contabilidad). El **código `BOD-NN` lo asigna el sistema**; el **encargado es obligatorio** y debe ser un usuario activo con el rol Bodega (D13: es quien recibe el aviso); no se repite el nombre. No hay edición, desactivación ni cambio de la bodega por defecto. | PLAN 6.2 y el modelo aprobado (una sola bodega por cliente y por orden). **(confirmar la interpretación; el resto de la gestión de maestros es la pregunta 35 de PLAN §6)** |
| T68 | **La orden muestra lo que definió Contabilidad** ("Registro en Contabilidad": tipo de cliente, bodega, condición de pago con sus partes, quién y cuándo registró, observación y vendedor anterior) a todo el que puede ver la orden, incluido su vendedor. | Finanzas lo necesita en la Fase 7 y Bodega en la 8. **(confirmar que el vendedor pueda ver la condición de pago y la observación)** |
| T69 | **Registrar no envía correos ni avisos.** Finanzas encuentra la orden en su bandeja (Fase 7); tampoco se avisa al vendedor al que se le asigna una orden. | Pregunta 34 de PLAN §6, sin responder. |
| T70 | El vendedor y Bodega se ofrecen en la pantalla solo si están **activos**; un tipo de cliente o una bodega desactivados no se pueden asignar (400 con el mensaje en su campo). Los errores llevan la ruta completa del dato (`cliente.email`, `partes.1`), como en la cotización (T40). | Coherencia con T23 y T40. |
| T71 | **Front:** sección **"Registro de clientes"** (`/contabilidad`, bandeja) y `/contabilidad/ordenes/:id` (formulario: datos del cliente con el recuadro del SRI, tipo / vendedor / bodega con "Agregar bodega", condición de pago con número de partes, "Repartir en partes iguales" y la suma en vivo, observación). La orden tiene el botón "Registrar cliente" para quien puede hacerlo. Se agregaron estilos de `<select>` y de botones de opción a `index.css`. | PLAN 6.1–6.3. |
| T72 | **Pruebas:** 33 nuevas (267 en total): unitarias de las partes de pago (reparto, suma, validación) e integración de la bandeja, la pantalla de registro, permisos por rol (200 / 403 / 401), validaciones, registro completo y por partes, cambio de vendedor y su efecto en la visibilidad, cliente ya registrado, auditoría y alta de bodegas. El front se verificó a mano en el navegador (sigue T28). | AGENTS §7. |

### 3.5 Decisiones técnicas de la Fase 7 (2026-12-19)

| ID | Decisión | Motivo |
|---|---|---|
| T73 | **Rutas de Finanzas** (módulo `finanzas`): `GET /api/finanzas/ordenes` (bandeja), `GET /api/ordenes/:id/finanzas` (la pantalla: condición de pago, partes, pagos, saldo, decisiones y formas de pago), `POST /api/ordenes/:id/pagos` (formulario con archivo), `GET …/pagos/:pagoId/comprobante`, `POST …/despacho/aprobar` y `POST …/despacho/rechazar`. Ver exige `pago.registrar` **o** `despacho.aprobar`; registrar un pago, `pago.registrar`; decidir, `despacho.aprobar` (hoy ambos son de Admin y Finanzas). | Matriz de PLAN §2: son dos permisos distintos. |
| T74 | **La bandeja de Finanzas tiene ruta propia** (no es `GET /api/ordenes?estado=…` como se previó en T58): trae la condición de pago, lo pagado y el saldo de cada orden, y reúne tres grupos, de la más antigua a la más nueva: **por aprobar** (`OP_CLIENTE_REGISTRADO`), **rechazadas** (`OP_DESPACHO_RECHAZADO`, se pueden aprobar luego) y **aprobadas o despachadas con saldo por cobrar**. Una orden aprobada y pagada por completo sale de la bandeja (sigue en "Órdenes de pedido"). | PLAN 7.1 pide condición de pago y saldo; y Finanzas sigue registrando pagos después de aprobar (7.2). |
| T75 | **Los pagos se registran desde que Contabilidad registra al cliente** (antes responde 409) y en cualquier estado posterior: rechazada, aprobada o despachada. Registrar un pago **no cambia el estado** de la orden. | PLAN §1.4 y 7.2. |
| T76 | **Abonos sí, sobrepagos no:** una orden (o una parte) puede recibir varios pagos, pero un pago **no puede superar lo pendiente** —de la parte, si la orden es `POR_PARTES`; de la orden, si es `COMPLETO`—. En `POR_PARTES` cada pago va a **una** parte de esa orden; en `COMPLETO` no va a ninguna. Con el saldo en cero ya no se registran pagos. | D15, D28 ("Finanzas revisa que los pagos estén bien según esa condición"). El plan no decía si un pago completo admite abonos ni qué hacer con un pago de más. **(confirmar; pregunta 36 de PLAN §6)** |
| T77 | **Un pago registrado no se corrige ni se anula** desde la aplicación; por eso la pantalla pide confirmación con el resumen del pago antes de guardarlo. | No está en el plan. **(pregunta 36)** |
| T78 | **Comprobante:** obligatorio; **PDF, PNG o JPG**, y el tipo se decide **leyendo el contenido** del archivo, no por lo que declara el navegador; tamaño máximo `ARCHIVO_MAX_MB` (**5 MB**). Llega por `@fastify/multipart` (un archivo por petición) y se guarda en el almacén de T44 con el nombre `Comprobante-OP-…-pago-N.ext` (en disco, nombre aleatorio). Como el almacén no repite archivos iguales, un mismo comprobante puede respaldar varios pagos. Solo lo descargan Admin y Finanzas. | D15 / D33, PLAN §8. **(confirmar tipos y tamaño)** |
| T79 | **Las cuentas las hace la API** (`modules/finanzas/pagos.ts`, en centavos): total pagado, saldo pendiente, estado del pago (`SIN_PAGOS` / `PARCIAL` / `PAGADO`) y, por parte, pagado, pendiente y estado (`PENDIENTE` / `PARCIAL` / `PAGADA`). El front solo muestra; el monto que propone el formulario es el pendiente que le dio la API. | "Totales siempre calculados en el back-end" (AGENTS §6). |
| T80 | **Aprobar y rechazar** son una transacción con la orden bloqueada: primero la fila en `aprobaciones_despacho` (guarda el saldo pendiente de ese momento, solo informativo) y después el cambio de estado —la base exige ese orden (T7)—, más la auditoría (`APROBAR_DESPACHO` / `RECHAZAR_DESPACHO`). **Aprobar no mira el saldo** (D34) y su comentario es opcional; **rechazar exige comentario**. Transiciones de PLAN §1.4: se aprueba desde `OP_CLIENTE_REGISTRADO` o `OP_DESPACHO_RECHAZADO`; se rechaza solo desde `OP_CLIENTE_REGISTRADO`. Una orden rechazada no se rechaza otra vez y **una aprobación no se deshace** (409). | PLAN 7.3, D34. **(confirmar; pregunta 37 de PLAN §6)** |
| T81 | **Aviso a Bodega (D13)** al aprobar, dentro de la misma transacción: notificación `DESPACHO_APROBADO` en la campana del **encargado de la bodega de la orden** (incluye el comentario de Finanzas) y un correo `AVISO_BODEGA` en cola, a la dirección registrada en su usuario, sin adjunto. El correo sale después de confirmada la aprobación: si falla, **la aprobación sigue en pie**, el correo se reintenta solo (T49) y aparece en la bitácora de la orden. Se avisa solo al encargado, no a todos los usuarios con rol Bodega. Si la bodega no tiene encargado se aprueba igual y la pantalla lo dice. Rechazar no avisa a nadie. | PLAN 7.4, D13. Si el correo agota sus intentos, el aviso de "correo no enviado" le llega al vendedor de la orden, como con los demás correos (T55), y lo reenvían él o un Admin (T51). **(confirmar si ese aviso debería ir a Finanzas; resto de avisos: pregunta 34)** |
| T82 | **Quién ve qué:** la orden muestra a todo el que puede verla (su vendedor, Contabilidad, Finanzas y Bodega) el bloque **"Pagos y despacho"**: pagado, saldo pendiente y la última decisión de Finanzas con su comentario. El **detalle de cada pago y los comprobantes** solo están en la pantalla de Finanzas (Admin y Finanzas). | PLAN §1.9 ("la orden muestra total pagado y saldo pendiente solo como información") y la matriz de §2 ("registrar y revisar pagos": Admin y Finanzas). **(confirmar que el vendedor y Bodega puedan ver el saldo y el comentario)** |
| T83 | **Auditoría:** cada pago queda como `REGISTRAR` en la entidad `pagos` (orden, parte, forma de pago, referencia, monto, comprobante y el saldo que dejó); las decisiones, en la entidad `ordenes_pedido`. | AGENTS §6; alimentará la línea de tiempo de la Fase 10. |
| T84 | **Front:** sección **"Pagos y despacho"** (`/finanzas`, bandeja en tres grupos) y `/finanzas/ordenes/:id` (saldo, condición de pago con sus partes, pagos registrados con su comprobante, formulario de pago, historial de decisiones y los botones de aprobar / rechazar, cada uno con su confirmación). La orden tiene el botón "Pagos y despacho" para quien puede usarlo. El cliente de la API (`shared/api.ts`) ahora también envía formularios con archivo (`FormData`). Se movió `enviarArchivo` a `modules/archivos/respuesta.ts` para compartirlo entre PDF y comprobantes. | PLAN 7.1–7.3. |
| T85 | **Pruebas:** 32 nuevas (299 en total): unitarias de las cuentas de pagos y del tipo de comprobante; integración de permisos por rol (200 / 403 / 401), bandeja, validaciones del pago y del archivo, abonos, pagos por partes, descarga del comprobante, aprobar con saldo pendiente y sin pagos, rechazar y aprobar después, aviso a Bodega (notificación + correo), correo que falla sin detener la aprobación, bodega sin encargado y auditoría. El front se verificó a mano en el navegador (sigue T28), incluido el correo recibido en GreenMail. | AGENTS §7. |

### Propuestas pendientes de confirmar

| Tema | Propuesta actual | Pregunta |
|---|---|---|
| Revalidación de stock | Al aprobar la cotización | — (incluida en el plan) |
| Avisos en la campana | Al encargado de bodega cuando Finanzas aprueba el despacho (D13, T81) y al vendedor si un correo de su orden no se pudo enviar (T55). | ¿También a Contabilidad (orden nueva), a Finanzas (cliente registrado) y al vendedor (orden asignada, despacho rechazado o aprobado)? — pregunta 34 de `PLAN.md` §6 |
| Gestión de maestros | Solo se pueden agregar bodegas, desde el registro del cliente (T67). | ¿Hace falta editar / desactivar bodegas, cambiar la de por defecto y administrar tipos de cliente y formas de pago? — pregunta 35 de `PLAN.md` §6 |
| Corrección de pagos | Un pago registrado no se cambia ni se anula; no se aceptan pagos mayores que lo pendiente (T76, T77). | ¿Se necesita anular / corregir pagos o registrar saldos a favor? — pregunta 36 de `PLAN.md` §6 |
| Aprobación de despacho | Una aprobación no se deshace; una orden rechazada se puede aprobar después (T80). | ¿Finanzas debe poder retirar una aprobación antes del despacho? — pregunta 37 de `PLAN.md` §6 |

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
| **Registro del cliente** | Paso de Contabilidad sobre cada orden: revisa los datos del cliente, asigna tipo de cliente, vendedor y bodega, y define la condición de pago. Deja al cliente `REGISTRADO` y la orden en `OP_CLIENTE_REGISTRADO`. |
| **Condición de pago** | Cómo va a pagar el cliente una orden: `COMPLETO` (un pago) o `POR_PARTES` (de 2 a 12 partes que suman el total). |
| **Pago** | Dinero recibido del cliente que Finanzas registra en una orden con forma de pago, referencia, monto y comprobante. Puede ser un abono. |
| **Comprobante** | Archivo (PDF o imagen) que respalda un pago; es obligatorio. |
| **Saldo pendiente** | Total de la orden menos lo pagado. Es informativo: no impide aprobar el despacho (D34). |
| **Aprobación de despacho** | Decisión de Finanzas que permite a Bodega despachar la orden (`OP_DESPACHO_APROBADO`). Sin ella no se despacha. |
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
| 2026-12-18 | **Fase 3 implementada**: login / logout / refresh, bloqueo por intentos, guardas por permiso, filtro de visibilidad, CRUD de usuarios con varios roles y front (login, menú y rutas por permiso). Decisiones técnicas T16–T28 (§3.1). |
| 2026-12-18 | **Fase 4 implementada**: consulta al SRI (mock / real) con caché, cliente desde la cotización, `CatalogoProvider`, buscador solo con stock, productos individuales, Posi Box preestablecida y personalizada, cálculo por línea, borrador editable, aprobar → orden de pedido, anular, y el editor en el front. Decisiones técnicas T29–T43 (§3.2). Queda pendiente 0.3 (validar el SRI real). |
| 2026-12-18 | **Fase 5 implementada**: almacenamiento de archivos, PDF de la orden (cliente / vendedor y uno por proveedor), cola de correos por SMTP con reintentos y reenvío, plantillas provisionales, bitácora de correos por orden y notificaciones en la app (campana). Decisiones técnicas T44–T57 (§3.3). Pregunta 34 abierta (avisos a Contabilidad y Finanzas). |
| 2026-12-19 | **Fase 6 implementada**: bandeja de Contabilidad (órdenes `OP_ENVIADA`), registro del cliente (revisión y corrección de datos, tipo de cliente, vendedor, bodega), condición de pago completa o por partes, alta de bodegas, revisión contable y auditoría; la orden muestra lo que definió Contabilidad. Decisiones técnicas T58–T72 (§3.4). Pregunta 35 abierta (gestión de maestros). |
| 2026-12-19 | **Fase 7 implementada**: bandeja de Finanzas (por aprobar, rechazadas y aprobadas con saldo), registro de pagos con forma de pago, referencia y comprobante adjunto (por orden o por parte), saldo pendiente informativo, aprobar / rechazar el despacho a criterio de Finanzas y aviso al encargado de bodega (notificación + correo); la orden muestra lo pagado, el saldo y la decisión. Decisiones técnicas T73–T85 (§3.5). Preguntas 36 y 37 abiertas. |
