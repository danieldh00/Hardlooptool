import { fileURLToPath, URL } from 'node:url'

import { defineConfig, type Plugin, type Rollup } from 'vite'

type OutputBundle = Rollup.OutputBundle
type OutputChunk = Rollup.OutputChunk
import vue from '@vitejs/plugin-vue'

/** Source files whose chunks (with everything they import) are fetched right away, before any script runs. */
const PRELOADED_SOURCES = ['/src/views/HomeView.vue', '/src/api/sync.ts']

/**
 * Adds `<link rel="modulepreload">` for the start screen and the sync client to index.html. Vite only does this for
 * the entry chunk; lazy chunks would otherwise be discovered one network round later, when the entry script runs.
 */
function preloadStartScreen(): Plugin {
  return {
    name: 'preload-start-screen',
    apply: 'build',
    transformIndexHtml: {
      order: 'post',
      handler(html, context) {
        const bundle: OutputBundle | undefined = context.bundle
        if (!bundle) return undefined
        const chunks = Object.values(bundle).filter((item): item is OutputChunk => item.type === 'chunk')
        const byName = new Map(chunks.map((chunk) => [chunk.fileName, chunk]))
        const wanted = new Set<string>()
        const visit = (chunk: OutputChunk): void => {
          if (wanted.has(chunk.fileName)) return
          wanted.add(chunk.fileName)
          for (const name of chunk.imports) {
            const imported = byName.get(name)
            if (imported) visit(imported)
          }
        }
        for (const chunk of chunks) {
          if (chunk.facadeModuleId && PRELOADED_SOURCES.some((source) => chunk.facadeModuleId?.replaceAll('\\', '/').endsWith(source))) visit(chunk)
        }
        // The entry and its static imports already have a preload link; do not repeat them.
        const entry = chunks.find((chunk) => chunk.isEntry)
        const skip = new Set<string>()
        const collect = (chunk: OutputChunk): void => {
          if (skip.has(chunk.fileName)) return
          skip.add(chunk.fileName)
          for (const name of chunk.imports) {
            const imported = byName.get(name)
            if (imported) collect(imported)
          }
        }
        if (entry) collect(entry)
        const tags = [...wanted]
          .filter((file) => !skip.has(file))
          .sort()
          .map((file) => ({ tag: 'link', attrs: { rel: 'modulepreload', crossorigin: '', href: `/${file}` }, injectTo: 'head' as const }))
        return tags.length > 0 ? { html, tags } : undefined
      },
    },
  }
}

// https://vite.dev/config/
// In development /api and /sanctum are proxied to the Laravel backend so the SPA and the API
// share one origin. That keeps Sanctum's cookie-based SPA authentication working (see ADR 0002).
const backendUrl = process.env.VITE_BACKEND_URL ?? 'http://localhost:8000'

export default defineConfig({
  plugins: [vue(), preloadStartScreen()],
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
