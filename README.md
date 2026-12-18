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

Las contraseñas de los usuarios de ejemplo (`admin`, `vendedor1`, `vendedor2`, `contabilidad`, `finanzas`, `bodega`, `multirol`) se generan al sembrar y quedan en `erp_api/.credenciales-seed.local`, un archivo local que git ignora.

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
