// Serves the old static frontend (hardlopen/frontend) for the visual baseline. No backend: the API is mocked per test.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { extname, join, normalize } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = fileURLToPath(new URL('../../../hardlopen/frontend/', import.meta.url))
const port = Number(process.env.PORT ?? 4180)
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' }

createServer((req, res) => {
  const pathname = new URL(req.url ?? '/', 'http://x').pathname
  const file = normalize(join(root, pathname === '/' ? 'index.html' : pathname))
  if (!file.startsWith(root)) {
    res.writeHead(403).end()
    return
  }
  readFile(file)
    .then((body) => res.writeHead(200, { 'Content-Type': types[extname(file)] ?? 'application/octet-stream', 'Cache-Control': 'no-store' }).end(body))
    .catch(() => res.writeHead(404).end())
}).listen(port, '127.0.0.1')
