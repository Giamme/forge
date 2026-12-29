// The size of the built page (Z32): what the browser loads at start (the scripts and styles that
// index.html names, and the scripts they preload) and everything in dist/, raw and gzipped. With
// --base, another build to compare with (dev's, for a pull request), as a Markdown table.
//
//   npm run build && node scripts/bundle.mjs [--base ../../other/dash/web/dist]
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { gzipSync } from 'node:zlib'

const here = dirname(fileURLToPath(import.meta.url))
const args = process.argv.slice(2)
const baseAt = args.indexOf('--base')
const base = baseAt >= 0 ? resolve(args[baseAt + 1] ?? '') : null
const dist = resolve(args.find((a, i) => !a.startsWith('--') && i !== baseAt + 1) ?? join(here, '..', 'dist'))

function files(dir) {
  return readdirSync(dir, { recursive: true })
    .map((name) => join(dir, String(name)))
    .filter((path) => statSync(path).isFile() && /\.(js|css)$/.test(path))
}

function size(paths) {
  let raw = 0
  let gzip = 0
  for (const path of paths) {
    const bytes = readFileSync(path)
    raw += bytes.length
    gzip += gzipSync(bytes, { level: 9 }).length
  }
  return { raw, gzip }
}

// measure is a build's sizes: at start, and in all.
function measure(dir) {
  const html = readFileSync(join(dir, 'index.html'), 'utf8')
  const named = [...html.matchAll(/(?:src|href)="\/?([^"]+\.(?:js|css))"/g)].map((m) => join(dir, m[1]))
  return { start: size(named), all: size(files(dir)), count: files(dir).length }
}

const kb = (n) => `${(n / 1024).toFixed(1)} KB`
const delta = (a, b) => {
  const d = a - b
  return `${d >= 0 ? '+' : '−'}${kb(Math.abs(d))} (${d >= 0 ? '+' : '−'}${((Math.abs(d) / b) * 100).toFixed(1)}%)`
}

const now = measure(dist)
if (!base) {
  console.log(`At start: ${kb(now.start.raw)}, ${kb(now.start.gzip)} gzipped`)
  console.log(`In all:   ${kb(now.all.raw)}, ${kb(now.all.gzip)} gzipped, in ${now.count} scripts and styles`)
} else {
  const was = measure(base)
  console.log('| | Before | After | Change |\n|---|---:|---:|---:|')
  console.log(`| At start | ${kb(was.start.raw)} | ${kb(now.start.raw)} | ${delta(now.start.raw, was.start.raw)} |`)
  console.log(`| At start, gzipped | ${kb(was.start.gzip)} | ${kb(now.start.gzip)} | ${delta(now.start.gzip, was.start.gzip)} |`)
  console.log(`| In all | ${kb(was.all.raw)} | ${kb(now.all.raw)} | ${delta(now.all.raw, was.all.raw)} |`)
  console.log(`| In all, gzipped | ${kb(was.all.gzip)} | ${kb(now.all.gzip)} | ${delta(now.all.gzip, was.all.gzip)} |`)
  console.log(`| Scripts and styles | ${was.count} | ${now.count} | ${now.count - was.count >= 0 ? '+' : ''}${now.count - was.count} |`)
}
