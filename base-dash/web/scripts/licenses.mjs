// Checks the licence of every package in package-lock.json.
//
// What the page ships (the dependencies, all bundled into the binary) must be MIT, BSD, Apache-2.0
// or ISC, and be named in ../THIRD_PARTY_NOTICES.md with its licence text. Build and test tools never
// reach the binary; they may also carry the licences listed in TOOL_EXCEPTIONS, each for the packages
// named there, so a new licence among the tools still stops the check until someone looks at it.
//
// The typefaces are files of the app, not packages: the notices must name each of them too.
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'

const ALLOWED = new Set(['MIT', 'ISC', 'Apache-2.0', 'BSD-2-Clause', 'BSD-3-Clause', '0BSD'])

const TOOL_EXCEPTIONS = {
  // Tailwind's CSS engine, run unmodified at build time, and the accessibility checker the
  // end-to-end pass puts in the page under test.
  'MPL-2.0': [/^lightningcss(-.*)?$/, /^axe-core$/],
  // Browser support data that the build reads.
  'CC-BY-4.0': [/^caniuse-lite$/],
  // A permissive licence, used by these file-matching helpers of the tools.
  'BlueOak-1.0.0': [/^@isaacs\/nonrecursive-glob-match$/, /^graceful-fs$/, /^lru-cache$/, /^minimatch$/],
}

// Packages whose code never reaches the page: type declarations.
const TYPES_ONLY = [/^@types\//, /^csstype$/]

const lock = JSON.parse(readFileSync(fileURLToPath(new URL('../package-lock.json', import.meta.url)), 'utf8'))
const notices = readFileSync(fileURLToPath(new URL('../../THIRD_PARTY_NOTICES.md', import.meta.url)), 'utf8')
const problems = []
let count = 0

// named is whether a heading of the notices names this package at this version.
function named(name, version) {
  const escape = (text) => text.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')
  return new RegExp(`^###.*[ ,]${escape(name)} ${escape(version)}[ ,]`, 'm').test(notices)
}
for (const [path, info] of Object.entries(lock.packages)) {
  if (!path) continue
  count++
  const name = path.slice(path.lastIndexOf('node_modules/') + 'node_modules/'.length)
  const licence = info.license ?? '(none)'
  const shipped = !info.dev && !TYPES_ONLY.some((pattern) => pattern.test(name))
  if (shipped && !named(name, info.version)) {
    problems.push(`${name} ${info.version}: shipped in the binary but not in THIRD_PARTY_NOTICES.md`)
  }
  if (ALLOWED.has(licence)) continue
  const exception = TOOL_EXCEPTIONS[licence]?.some((pattern) => pattern.test(name))
  if (info.dev && exception) continue
  problems.push(`${name} ${info.version}: ${licence}${info.dev ? ' (a build tool)' : ' (shipped in the binary)'}`)
}
const faces = readdirSync(fileURLToPath(new URL('../src/theme/fonts', import.meta.url)))
for (const file of faces) {
  if (!notices.includes(`web/src/theme/fonts/${file}`)) problems.push(`${file}: a typeface of the app, not in THIRD_PARTY_NOTICES.md`)
}
if (problems.length) {
  console.error(`Licences that need a look:\n  ${problems.join('\n  ')}`)
  process.exit(1)
}
console.log(`${count} packages, ${faces.length} typefaces: licences OK`)
