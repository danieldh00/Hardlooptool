import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'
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

/** Everything the screens need to start without internet; pictures, routes and the export follow when they are first used. */
const inShell = (file: string): boolean => /\.(js|css|woff2)$/.test(file) && !/\/xlsx-/.test(file)

/** Writes /sw.js from service-worker.js, with the files of this build in it. */
function serviceWorker(): Plugin {
  return {
    name: 'service-worker',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_options, bundle) {
        const files = Object.keys(bundle).filter(inShell).sort().map((file) => `/${file}`)
        const source = readFileSync(new URL('./service-worker.js', import.meta.url), 'utf8')
        const version = createHash('sha256').update(source).update(files.join()).digest('hex').slice(0, 12)
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: source.replace('__FILES__', JSON.stringify(files)).replace('__VERSION__', version) })
      },
    },
  }
}

interface ModuleGraph {
  getModuleInfo: (id: string) => { isEntry: boolean; importedIds: readonly string[] } | null
}

/** Everything a module loads by itself, without what it only fetches later. */
function staticGraph(graph: ModuleGraph, start: string): Set<string> {
  const seen = new Set<string>()
  const queue = [start]
  for (let id = queue.pop(); id !== undefined; id = queue.pop()) {
    if (seen.has(id)) continue
    seen.add(id)
    queue.push(...(graph.getModuleInfo(id)?.importedIds ?? []))
  }
  return seen
}

/**
 * Bundles the small parts that screens share: `start` for what the start screen uses too (fetched on every first load), `ui`
 * for the building blocks of the other screens. Twenty separate requests for a few hundred bytes each cost more time on a
 * phone than the code in them. The drawing code stays apart, and what the main bundle holds stays there.
 */
function sharedPart(): (id: string, graph: ModuleGraph) => string | null {
  const root = fileURLToPath(new URL('.', import.meta.url)).replaceAll('\\', '/').replace(/\/$/, '')
  let main: Set<string> | undefined
  let start: Set<string> | undefined
  return (id, graph) => {
    main ??= staticGraph(graph, `${root}/src/main.ts`)
    start ??= new Set(PRELOADED_SOURCES.flatMap((source) => [...staticGraph(graph, root + source)]))
    if (main.has(id) || id.includes('/studio/')) return null
    if (start.has(id)) return 'start'
    return id.includes('/src/components/ui/') ? 'ui' : null
  }
}

// https://vite.dev/config/
// In development /api and /sanctum are proxied to the Laravel backend so the SPA and the API
// share one origin. That keeps Sanctum's cookie-based SPA authentication working (see ADR 0002).
const backendUrl = process.env.VITE_BACKEND_URL ?? 'http://localhost:8000'

export default defineConfig({
  plugins: [vue(), preloadStartScreen(), serviceWorker()],
  build: {
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            // Without this group the bundler cuts the main bundle in pieces, because the groups below import from it.
            { name: 'index', tags: ['$initial'], priority: 1, includeDependenciesRecursively: false },
            { name: sharedPart(), debugName: 'shared', minShareCount: 2, includeDependenciesRecursively: false },
          ],
        },
      },
    },
  },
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
