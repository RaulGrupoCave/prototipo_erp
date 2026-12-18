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

**SRI:** por defecto es un SRI de ejemplo (`SRI_MODO=mock`) que no sale a internet. Conoce a los clientes de ejemplo y a dos contribuyentes ficticios que aún no son clientes: `1799900064001` y `1710000058001` (este trae correo). `SRI_MODO=real` usa el servicio público del SRI, que **todavía no está validado** (ver `MEMORY.md`, T34).

## Comandos (desde la raíz)

| Comando | Qué hace |
|---|---|
| `pnpm dev` | API + front en modo desarrollo |
| `pnpm build` | Verifica tipos de la API y compila el front |
| `pnpm lint` | ESLint en ambos proyectos |
| `pnpm test` | Pruebas (usan una base aparte, `<DB_NAME>_test`; no tocan los datos de desarrollo) |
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
