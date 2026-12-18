// Debe importarse ANTES que cualquier módulo de `src/`: redirige las pruebas a una
// base de datos propia (`<DB_NAME>_test`) para no tocar los datos de desarrollo.
import { existsSync } from 'node:fs'
import path from 'node:path'

const archivoEnv = path.resolve(import.meta.dirname, '../../.env')
if (existsSync(archivoEnv)) process.loadEnvFile(archivoEnv)

const base = process.env.DB_NAME || 'positronics_erp'
process.env.DB_NAME = base.endsWith('_test') ? base : `${base}_test`
process.env.NODE_ENV = 'test'
// Las pruebas nunca usan una contraseña fija para los usuarios de ejemplo.
delete process.env.SEED_PASSWORD_USUARIOS
