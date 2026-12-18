# MEMORY.md — Memoria del proyecto Positronics ERP

Registro vivo de **decisiones confirmadas**, **estado actual** y **glosario**. Debe coincidir siempre con [PLAN.md](PLAN.md). Reglas de trabajo en [AGENTS.md](AGENTS.md).

---

## 1. Estado actual

| Campo | Valor |
|---|---|
| Fase | **Fases 1 a 4 terminadas** (infraestructura, base de datos, autenticación y permisos, cotización → orden de pedido). Sigue la **Fase 5 — Documentos, correos y notificaciones**. |
| Código | Workspace pnpm en la raíz. `erp_api/`: migraciones, seeds y módulos `auth`, `usuarios`, `auditoria`, `sri`, `clientes`, `catalogo`, `cotizaciones` (crear, editar, aprobar, anular) y `ordenes` (consulta con líneas); **180 pruebas pasando**. `erp_prototipo/`: login, menú por permisos, Inicio, usuarios, listados, **editor de cotización** y detalle de cotización / orden. |
| Base de datos | 36 tablas en los esquemas `catalogo` y `erp`. Diagrama ER y diccionario: `erp_api/docs/base-de-datos.md` (generado). |
| Plan | `PLAN.md` v5 — **aprobado el 2026-12-18** (el usuario pidió comenzar las Fases 1 y 2). |
| Dependencias | Instaladas las de `PLAN.md` §5 que necesitan las Fases 1–4 (ver §3 abajo; la Fase 4 no agregó ninguna). Las demás se instalan en su fase. |
| Preguntas abiertas | **Ninguna** (1–33 respondidas). Hay supuestos de implementación por confirmar en §3, §3.1 y §3.2. |
| Formatos de correo | Pendientes — el usuario los enviará más adelante |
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

**Dependencias instaladas en `erp_api`:** `fastify`, `@fastify/cookie`, `kysely`, `pg`, `zod`, `argon2`, `jose` · dev: `tsx`, `vitest`, `typescript`, `@types/node`, `@types/pg`, y ESLint (T14). Docker: `postgres:17-alpine`, `greenmail/standalone:2.1.3`.

**Dependencias instaladas en `erp_prototipo` (Fase 3):** `react-router`, `@tanstack/react-query`.

**Pendientes de instalar en su fase:** `@fastify/multipart`, `nodemailer`, `imapflow`, `mailparser`, `fast-xml-parser`, `pdf-parse`/`unpdf`, `pdfkit`, `@playwright/test`.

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
| 2026-12-18 | **Fase 3 implementada**: login / logout / refresh, bloqueo por intentos, guardas por permiso, filtro de visibilidad, CRUD de usuarios con varios roles y front (login, menú y rutas por permiso). Decisiones técnicas T16–T28 (§3.1). |
| 2026-12-18 | **Fase 4 implementada**: consulta al SRI (mock / real) con caché, cliente desde la cotización, `CatalogoProvider`, buscador solo con stock, productos individuales, Posi Box preestablecida y personalizada, cálculo por línea, borrador editable, aprobar → orden de pedido, anular, y el editor en el front. Decisiones técnicas T29–T43 (§3.2). Queda pendiente 0.3 (validar el SRI real). |
