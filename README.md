# Prototipo ERP Positronics

Prototipo de ERP web: cotización → orden de pedido → registro de cliente → aprobación de despacho → despacho, más la recepción de facturas de proveedor por correo.

- **Qué se construye:** [PLAN.md](PLAN.md) · **Decisiones:** [MEMORY.md](MEMORY.md) · **Reglas de trabajo:** [AGENTS.md](AGENTS.md)
- **Base de datos (diagrama ER + diccionario):** [erp_api/docs/base-de-datos.md](erp_api/docs/base-de-datos.md)

| Carpeta | Qué es |
|---|---|
| `erp_prototipo/` | Front-end — Vite + React + TypeScript |
| `erp_api/` | Back-end — Node.js + TypeScript (Fastify, Kysely, PostgreSQL) |
| `docker-compose.yml` | Servicios de desarrollo: PostgreSQL y GreenMail (correo de pruebas) |

## Requisitos

Node.js 24+, pnpm y Docker Desktop.

## Puesta en marcha

1. Crea el archivo `.env` a partir de `.env.example` y define **`DB_PASSWORD`** (cualquier contraseña local). El resto puede quedar vacío: usa los valores por defecto.
2. Instala dependencias, levanta los servicios y crea la base con datos de ejemplo:

   ```
   pnpm install
   pnpm servicios:up
   pnpm db:reset
   ```

3. Arranca la API y el front:

   ```
   pnpm dev
   ```

   - Front: <http://localhost:5173> (las llamadas a `/api` se redirigen a la API)
   - API: <http://127.0.0.1:3001/api/salud>

## Iniciar sesión

Abre <http://localhost:5173> y entra con uno de los usuarios de ejemplo: `admin`, `vendedor1`, `vendedor2`, `contabilidad`, `finanzas`, `bodega` o `multirol` (Contabilidad + Finanzas). Sus contraseñas se generan al sembrar y quedan en `erp_api/.credenciales-seed.local`, un archivo local que git ignora.

- El menú y las pantallas dependen de los permisos del usuario; la API vuelve a comprobarlos en cada petición.
- A los 5 intentos fallidos seguidos el usuario queda bloqueado. Lo desbloquea un administrador en **Usuarios → Desbloquear** (o `pnpm db:seed`, que restablece a los usuarios de ejemplo con contraseñas nuevas).
- `admin` crea y edita usuarios en **Usuarios**; un usuario puede tener varios roles.
- Ajustes opcionales en `.env`: `JWT_SECRET` (obligatoria solo en producción), `AUTH_ACCESO_MINUTOS`, `AUTH_SESION_HORAS`, `AUTH_MAX_INTENTOS`.

## Cotizar

Con `vendedor1`, `vendedor2` o `admin`: **Cotizaciones → Nueva cotización**.

1. **Cliente:** escribe la cédula o el RUC y pulsa **Buscar** (trae al cliente si ya existe, con el descuento de su última cotización aprobada) o **Consultar SRI** (autocompleta nombre, dirección y ciudad). Todo se puede corregir; el correo es obligatorio.
2. **Productos y Posi Box:** el buscador solo muestra productos con stock. Una Posi Box preestablecida tiene contenido y precio fijos; si le cambias un producto pasa a personalizada y puedes ajustar su precio. Máximo 4 unidades por box.
3. **Guardar borrador** y, cuando esté lista, **Aprobar y generar orden**: crea la orden de pedido (`OP-AAAA-NNNNNN`) y la cotización ya no se puede editar.

Los importes (descuento, base imponible, IVA y total) los calcula siempre la API.

## Orden de pedido: PDF, correos y notificaciones

Al aprobar una cotización la API genera los PDF, los guarda en `erp_api/almacenamiento/` (carpeta local, ignorada por git) y envía:

- al **cliente** y al **vendedor**, el PDF de la orden (precios de venta, descuento, IVA y total);
- a **cada proveedor**, un PDF solo con sus productos y el precio acordado.

En la pantalla de la orden están **Descargar PDF** y **Correos de la orden**: a quién se envió cada correo, si salió y, si no, el motivo. Un correo que falla no deshace la orden: se reintenta solo (3 intentos, uno por minuto). Si aun así no sale, el vendedor de la orden recibe un aviso en **Notificaciones** (la campana del menú) y él o un administrador lo pueden **Reenviar** desde la orden.

**Ver los correos enviados:** el prototipo no envía nada a internet; todo llega a GreenMail, el servidor de correo de pruebas. Para mirar un buzón:

```
curl http://127.0.0.1:8081/api/user/compras@losandes.cliente.test/messages/INBOX
```

La respuesta trae cada mensaje completo (asunto, texto y el PDF adjunto en base64). `http://127.0.0.1:8081/api/user` lista los buzones que han recibido algo.

- Los textos de los correos están en la tabla `erp.plantillas_correo` (los carga `pnpm db:seed`); son provisionales, igual que el diseño del PDF.
- Ajustes opcionales en `.env`: `CORREO_REMITENTE`, `CORREO_MAX_INTENTOS`, `CORREO_REINTENTO_SEGUNDOS`, `ALMACENAMIENTO_DIR` y, para un servidor de correo real, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASSWORD` y `SMTP_SEGURO`.

**SRI:** por defecto es un SRI de ejemplo (`SRI_MODO=mock`) que no sale a internet. Conoce a los clientes de ejemplo y a dos contribuyentes ficticios que aún no son clientes: `1799900064001` y `1710000058001` (este trae correo). `SRI_MODO=real` usa el servicio público del SRI, que **todavía no está validado** (ver `MEMORY.md`, T34).

## Registrar al cliente (Contabilidad)

Con `contabilidad`, `multirol` o `admin`: **Registro de clientes** muestra las órdenes recién enviadas, de la más antigua a la más nueva. Al abrir una:

1. **Datos del cliente:** se ven junto a lo que respondió el SRI (y si el vendedor lo cambió). Se pueden corregir; la cédula o el RUC no.
2. **Tipo de cliente, vendedor y bodega:** el vendedor viene de la cotización y la bodega es la de por defecto; si el cliente ya estaba registrado, se precargan su tipo y su bodega. **Agregar bodega** crea una nueva con su encargado. Si se cambia el vendedor, la orden pasa a ser del nuevo.
3. **Condición de pago:** pago completo o por partes (de 2 a 12). Las partes deben sumar el total de la orden; la suma y lo que falta los calcula la API.
4. **Registrar cliente:** el cliente queda registrado y la orden pasa a `Cliente registrado`, lista para Finanzas. Después ya no se cambia desde esa pantalla.

La orden muestra desde entonces el bloque **Registro en Contabilidad** (tipo de cliente, bodega, condición de pago y quién la registró).

## Pagos y aprobación del despacho (Finanzas)

Con `finanzas`, `multirol` o `admin`: **Pagos y despacho** es la bandeja de Finanzas. Reúne, de la más antigua a la más nueva, las órdenes **por aprobar** (Contabilidad ya registró al cliente), las de **despacho rechazado** y las **aprobadas con saldo por cobrar**, cada una con su condición de pago, lo pagado y el saldo. Al abrir una:

1. **Registrar un pago:** forma de pago, referencia, monto y el **comprobante adjunto** (PDF, PNG o JPG, hasta 5 MB). Si la orden es por partes, se elige la parte que cubre. Se admiten abonos, pero un pago no puede superar lo que falta por cobrar. Un pago registrado no se corrige ni se borra desde la aplicación.
2. **Aprobar despacho:** Finanzas decide cuándo; el saldo pendiente se muestra pero **no impide aprobar**. Al aprobar, el encargado de la bodega recibe una notificación en la aplicación y un correo, y Bodega ya puede ver la orden.
3. **Rechazar despacho:** exige un motivo. Una orden rechazada se puede aprobar más adelante.

Los pagos se pueden seguir registrando después de aprobar e incluso con la orden ya despachada. **Sin la aprobación de Finanzas no se despacha.** La orden muestra a quien pueda verla el bloque **Pagos y despacho** (pagado, saldo y la decisión de Finanzas con su comentario); el detalle de cada pago y su comprobante solo se ve en la pantalla de Finanzas.

Para ver el correo de aviso: `curl http://127.0.0.1:8081/api/user/bodega@positronics.test/messages/INBOX`. El tamaño máximo del comprobante se cambia con `ARCHIVO_MAX_MB` en `.env`.

## Despachar (Bodega)

Con `bodega` o `admin`: **Despachos** es la bandeja de Bodega. Muestra las órdenes con el despacho aprobado por Finanzas, en el orden en que se aprobaron, con la bodega de la que salen, el comentario de Finanzas y cuántas unidades y Posi Box hay que empacar. El encargado de la bodega llega también desde su notificación (**Abrir la orden de empaque**). Al abrir una:

1. **Orden de empaque:** a quién se entrega, los productos sueltos, cada Posi Box con su contenido y cuántas hay que armar, y el total por producto. No lleva precios. **Imprimir** saca solo la hoja (sin menú ni botones), con una casilla por producto para ir marcando; **Descargar PDF de la orden** baja el PDF de la orden de pedido.
2. **Registrar despacho:** transportista y número de guía (la observación es opcional). La orden pasa a `Despachada`, sale de la bandeja y ya no cambia; el despacho no se corrige ni se anula desde la aplicación.

Bodega solo ve las órdenes con despacho aprobado o ya despachadas. La orden muestra desde entonces el bloque **Despacho** (transportista, guía, bodega, quién y cuándo) a quien pueda verla. Despachar no envía correos ni descuenta stock.

## Comandos (desde la raíz)

| Comando | Qué hace |
|---|---|
| `pnpm dev` | API + front en modo desarrollo |
| `pnpm build` | Verifica tipos de la API y compila el front |
| `pnpm lint` | ESLint en ambos proyectos |
| `pnpm test` | Pruebas (usan una base aparte, `<DB_NAME>_test`, y no envían correos: solo una prueba habla con GreenMail, y se omite si no está levantado) |
| `pnpm servicios:up` / `servicios:down` | Levanta / detiene PostgreSQL y GreenMail |
| `pnpm db:migrate` | Aplica las migraciones pendientes (`erp_api/src/migrations/*.sql`) |
| `pnpm db:seed` | Carga los datos de ejemplo (regenera las contraseñas de ejemplo) |
| `pnpm db:reset` | **Borra todo**, migra y siembra. Solo desarrollo |
| `pnpm db:docs` | Regenera los tipos de Kysely y el diccionario de datos desde la base |

Después de agregar o cambiar una migración: `pnpm db:migrate && pnpm db:docs`.

## Puertos por defecto

| Servicio | Puerto | Variable |
|---|---|---|
| Front (Vite) | 5173 | — |
| API | 3001 | `API_PORT` |
| PostgreSQL | **5433** | `DB_PORT` |
| GreenMail SMTP / IMAP | 3025 / 3143 | `SMTP_PORT` / `IMAP_PORT` |
| GreenMail API REST | 8081 | `GREENMAIL_API_PORT` |
