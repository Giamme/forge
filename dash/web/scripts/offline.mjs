// The page must load with the network unplugged: no font, script, style or image from another host.
// This checks what the build wrote (dist/): every url() and @import in its CSS, and every src and href
// in its HTML, stays on this host. (The scripts hold URLs too, such as SVG namespaces and links to
// error pages, but they load nothing; the server's Content-Security-Policy stops any that tried.)
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { fileURLToPath } from 'node:url'

const dist = fileURLToPath(new URL('../dist', import.meta.url))

function walk(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? walk(join(dir, entry.name)) : [join(dir, entry.name)],
  )
}

const REFERENCES = {
  '.css': [/url\(\s*['"]?([^'")]+)/g, /@import\s+(?:url\()?\s*['"]?([^'");\s]+)/g],
  '.html': [/\s(?:src|href)\s*=\s*['"]([^'"]+)/g],
}

const remote = []
for (const file of walk(dist)) {
  const patterns = REFERENCES[file.slice(file.lastIndexOf('.'))]
  if (!patterns) continue
  const text = readFileSync(file, 'utf8')
  for (const pattern of patterns) {
    for (const match of text.matchAll(pattern)) {
      const target = match[1].trim()
      if (/^(?:[a-z][a-z0-9+.-]*:)?\/\//i.test(target)) remote.push(`${relative(dist, file)}: ${target}`)
    }
  }
}

if (remote.length) {
  console.error(`The page would load from another host:\n  ${remote.join('\n  ')}`)
  process.exit(1)
}
console.log('dist: every font, script and style is on this host')
