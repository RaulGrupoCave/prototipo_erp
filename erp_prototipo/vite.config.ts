import react from '@vitejs/plugin-react'
import { defineConfig, loadEnv } from 'vite'

// https://vite.dev/config/
export default defineConfig(({ mode }) => {
  // El .env vive en la raíz del repositorio; solo se lee el puerto de la API.
  const env = loadEnv(mode, '..', 'API_')
  const apiPort = env.API_PORT || '3001'

  return {
    plugins: [react()],
    server: {
      proxy: {
        '/api': `http://127.0.0.1:${apiPort}`,
      },
    },
  }
})
