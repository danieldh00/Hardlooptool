/**
 * Compares e2e/baseline/out/old with e2e/baseline/out/new pixel by pixel (local use only, see ADR 0012).
 * Writes a diff image to out/diff/ per screen that differs; exit code 1 when any screen differs.
 * Usage: npm run baseline:compare [-- <screen-prefix>]
 */
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs'
import pixelmatch from 'pixelmatch'
import { PNG } from 'pngjs'

const out = new URL('./out/', import.meta.url).pathname
const filter = process.argv[2] ?? ''
mkdirSync(`${out}diff`, { recursive: true })

let failures = 0
for (const file of readdirSync(`${out}old`).filter((name) => name.endsWith('.png') && name.startsWith(filter))) {
  if (!existsSync(`${out}new/${file}`)) {
    console.log(`MISSING ${file}`)
    failures++
    continue
  }
  const before = PNG.sync.read(readFileSync(`${out}old/${file}`))
  const after = PNG.sync.read(readFileSync(`${out}new/${file}`))
  if (before.width !== after.width || before.height !== after.height) {
    console.log(`SIZE    ${file}: ${String(before.width)}x${String(before.height)} -> ${String(after.width)}x${String(after.height)}`)
    failures++
    continue
  }
  const diff = new PNG({ width: before.width, height: before.height })
  const pixels = pixelmatch(before.data, after.data, diff.data, before.width, before.height, { threshold: 0 })
  if (pixels > 0) {
    writeFileSync(`${out}diff/${file}`, PNG.sync.write(diff))
    console.log(`DIFF    ${file}: ${String(pixels)} px`)
    failures++
  } else console.log(`OK      ${file}`)
}
process.exit(failures > 0 ? 1 : 0)
