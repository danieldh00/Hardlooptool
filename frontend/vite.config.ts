import { fileURLToPath, URL } from 'node:url'

import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'

// https://vite.dev/config/
// In development /api and /sanctum are proxied to the Laravel backend so the SPA and the API
// share one origin. That keeps Sanctum's cookie-based SPA authentication working (see ADR 0002).
const backendUrl = process.env.VITE_BACKEND_URL ?? 'http://localhost:8000'

export default defineConfig({
  plugins: [vue()],
  resolve: {
    alias: {
      '@': fileURLToPath(new URL('./src', import.meta.url)),
    },
  },
  server: {
    proxy: {
      '/api': backendUrl,
      '/sanctum': backendUrl,
    },
  },
})
