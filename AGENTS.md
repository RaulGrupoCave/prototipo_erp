# AGENTS.md — Reglas de trabajo para agentes y desarrolladores

Este archivo indica **cómo** trabajar en el repositorio `positronics_erp`. El **qué** está en [PLAN.md](PLAN.md) y el **por qué** (decisiones tomadas) en [MEMORY.md](MEMORY.md). Léelos antes de cualquier cambio.

## 1. Proyecto

Prototipo de ERP web para **Posi** que cubre el flujo completo:
Vendedor (cotización) → Orden de pedido + correos → Contabilidad (registro de cliente) → Finanzas (aprobación de pago) → Bodega (despacho), y en paralelo la recepción y revisión de **facturas de proveedor** extraídas del correo.

## 2. Stack

| Capa | Tecnología | Carpeta |
|---|---|---|
| Front-end | Vite + React 19 + TypeScript, pnpm | `erp_prototipo/` (existente) |
| Back-end | Node.js + TypeScript (API REST): Fastify + Kysely | `erp_api/` |
| Base de datos | **Solo PostgreSQL**, creada **desde cero con datos de ejemplo**: esquema `catalogo` (productos, proveedores, costos, stock, Posi Box) + esquema `erp` (transaccional) | `erp_api/src/migrations/` |
| Correo | SMTP (salida) + IMAP (entrada) — **GreenMail** en Docker para el prototipo | `erp_api/src/modules/correo/` |

## 3. Flujo de trabajo obligatorio

1. **Analizar** la arquitectura y el estado actual.
2. **Planificar**: toda funcionalidad nueva debe estar en `PLAN.md`.
3. **Esperar aprobación** explícita del usuario antes de modificar código.
4. **Implementar** solo lo aprobado, fase por fase.
5. **Probar y documentar**: pruebas de la fase + actualizar `MEMORY.md` (y `CHANGELOG` cuando exista).

> Estado actual: plan aprobado; **Fases 1 a 10 terminadas**. El estado al día está en `MEMORY.md` §1.

## 4. Restricciones (no negociables)

- Respetar la arquitectura existente (`erp_prototipo/` Vite + React + TS + pnpm).
- No modificar funcionalidades ajenas al módulo en el que se trabaja.
- **No exponer credenciales ni claves API**: solo `.env` (en `.gitignore`) y `.env.example` sin valores. Nunca credenciales en código, seeds versionados, logs ni commits.
- **No agregar dependencias sin autorización previa.** La lista propuesta está en `PLAN.md` §5; cualquier otra requiere pedir permiso.
- **No asumir requisitos no definidos.** Si algo no está en `PLAN.md` §0 / `MEMORY.md`, se agrega como pregunta en `PLAN.md` §6 y se pregunta al usuario.

## 5. Reglas de negocio clave (resumen — fuente: PLAN.md §0 y §1.5–1.8)

- **Precios con IVA incluido**; la cotización muestra base imponible + **IVA 15 %** (parámetro `IVA_PORCENTAJE`), con **redondeo por línea**.
- **Descuento solo en %**, sin límite ni aprobación, sobre el total de productos. Se **precarga** el % de la última cotización aprobada del cliente.
- **Precio no editable**, excepto el de la **Posi Box Personalizada** (precio por box completa).
- **Posi Box**: máximo **4 unidades** (repetidos cuentan por unidad); varias boxes iguales; `PREESTABLECIDA` (contenido y precio fijos) y `PERSONALIZADA`. Si se cambian productos de una Preestablecida, se registra como Personalizada.
- **Stock**: productos sin stock no aparecen; se valida al agregar y al aprobar. El ERP no escribe en el catálogo.
- **1 proveedor → N productos; un producto → un proveedor.** Cada producto tiene un **costo acordado** distinto del precio de venta.
- Datos del SRI editables por el vendedor; **correo y teléfono del cliente obligatorios** para guardar la cotización.
- La orden de pedido se envía como **PDF adjunto** a cliente y vendedor; **cada proveedor recibe su propio correo y PDF solo con sus productos y el precio acordado** (costo con IVA).
- **El vendedor registra la forma de pago en la cotización; Contabilidad la aprueba o la cambia** al definir la condición de pago (completo / por partes, con las cuotas que ella escriba, sin máximo): tiene la última palabra. **Finanzas registra** cada pago (forma, referencia, comprobante) y **aprueba el despacho a su criterio, sin importar el saldo**. **Sin esa aprobación no se despacha** (servicio y BD).
- Bodega recibe **notificación en la app + correo al encargado**; registra **guía y transportista** al despachar.
- Facturas de proveedor: se procesan **XML + PDF**; el N.º de orden se busca en **Información adicional**; se concilia contra los costos acordados.
- **Usuarios con varios roles** (permisos = unión). El vendedor solo ve lo suyo.
- Precios, costos, productos y proveedor se guardan como **snapshot** en cotización/orden.

## 6. Convenciones de código

- TypeScript estricto en front y back. Sin `any` salvo justificación.
- **Dominio en español** (tablas, columnas, entidades, rutas de API: `cotizaciones`, `ordenes_pedido`, `posi_box`…); código técnico genérico en inglés si aplica.
- Back-end por módulo: `routes → service → repository`. La lógica de negocio va en `service`, nunca en `routes` ni en el front.
- **Totales siempre calculados en el back-end**; el front solo muestra.
- Dinero `NUMERIC(12,2)`, porcentajes `NUMERIC(5,2)`; en TS, no usar `float` para cálculos de dinero sin redondeo controlado.
- El e-commerce se accede **solo** a través de la interfaz `CatalogoProvider` (permite cambiar entre BD directa y API).
- El SRI se accede solo vía su adaptador (`real` | `mock`, por variable de entorno).
- Cada cambio de estado o edición relevante registra en `auditoria`.
- Validación de entrada con esquemas (zod, si se aprueba) compartidos entre front y back.

## 7. Pruebas

- Unitarias para reglas de negocio (totales, IVA, descuento, Posi Box, stock, estados, parser de N.º de orden).
- Integración de API por rol (200 / 403) y casos de bloqueo (sin stock, sin pago).
- E2E del flujo completo con un usuario de cada rol.
- Ninguna fase se da por terminada sin sus pruebas pasando.

## 8. Git

- Rama de trabajo: `dev`. Rama principal: `main`.
- Commits pequeños por fase/tarea, en español, en modo imperativo (ej. `Agrega migración de cotizaciones`).
- No commitear `.env`, archivos subidos, ni dumps de base de datos con datos reales.

## 9. Documentos del repositorio

| Archivo | Propósito | Quién lo actualiza |
|---|---|---|
| `PLAN.md` | Plan por fases, modelo de datos, preguntas abiertas | Se edita al cambiar alcance; requiere aprobación |
| `MEMORY.md` | Registro de decisiones, glosario y estado actual | Al confirmar una decisión o cerrar una fase |
| `AGENTS.md` | Reglas de trabajo | Solo si cambian las reglas |
