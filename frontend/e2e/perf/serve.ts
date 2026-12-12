// Static file server for the performance check. Mimics production (ops/docker/web/Caddyfile): gzip, hashed
// /assets/* cached forever, everything else `no-cache` with an ETag. Used for the old and the new app alike,
// so differences in the measurement come from the apps, not from the server.
import {
  createServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { createHash } from "node:crypto";
import { readFile, stat } from "node:fs/promises";
import { extname, join, normalize } from "node:path";
import { gzipSync } from "node:zlib";

const types: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".css": "text/css",
  ".json": "application/json",
  ".png": "image/png",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".webmanifest": "application/manifest+json",
};
const compressible = new Set([
  ".html",
  ".js",
  ".css",
  ".json",
  ".svg",
  ".webmanifest",
]);

interface Entry {
  body: Buffer;
  gz: Buffer | null;
  type: string;
  etag: string;
}

/** `root` is the directory to serve; `index.html` is also the fallback for unknown paths without extension. */
export function createStaticServer(root: string): Server {
  const cache = new Map<string, Entry>();
  const handle = async (
    req: IncomingMessage,
    res: ServerResponse,
  ): Promise<void> => {
    const pathname = decodeURIComponent(
      new URL(req.url ?? "/", "http://x").pathname,
    );
    let file = normalize(
      join(root, pathname === "/" ? "index.html" : pathname),
    );
    if (!file.startsWith(root)) return void res.writeHead(403).end();
    try {
      if (!(await stat(file)).isFile()) throw new Error("not a file");
    } catch {
      if (extname(file) !== "") return void res.writeHead(404).end();
      file = join(root, "index.html");
    }
    let entry = cache.get(file);
    if (!entry) {
      const body = await readFile(file);
      const ext = extname(file);
      const gz = compressible.has(ext) ? gzipSync(body) : null;
      entry = {
        body,
        gz,
        type: types[ext] ?? "application/octet-stream",
        etag: `"${createHash("sha1").update(body).digest("hex").slice(0, 16)}"`,
      };
      cache.set(file, entry);
    }
    const immutable = pathname.startsWith("/assets/");
    const headers: Record<string, string> = {
      "Content-Type": entry.type,
      ETag: entry.etag,
      "Cache-Control": immutable
        ? "public, max-age=31536000, immutable"
        : "no-cache",
      Vary: "Accept-Encoding",
    };
    if (req.headers["if-none-match"] === entry.etag)
      return void res.writeHead(304, headers).end();
    const useGzip =
      entry.gz !== null &&
      (req.headers["accept-encoding"] ?? "").includes("gzip");
    if (useGzip) headers["Content-Encoding"] = "gzip";
    res.writeHead(200, headers).end(useGzip ? entry.gz : entry.body);
  };
  return createServer((req, res) => void handle(req, res));
}
