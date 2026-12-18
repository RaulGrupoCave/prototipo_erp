import { defineConfig } from 'vitest/config'

export default defineConfig({
  test: {
    include: ['tests/**/*.test.ts'],
    // Prepara la base de datos de pruebas (<DB_NAME>_test) una sola vez.
    globalSetup: ['tests/preparacion-global.ts'],
    setupFiles: ['tests/entorno.ts'],
    // Todas las pruebas comparten la misma base: se ejecutan en serie.
    fileParallelism: false,
    testTimeout: 20_000,
    hookTimeout: 60_000,
  },
})
