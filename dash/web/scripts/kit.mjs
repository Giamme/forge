// Writes the modules of the extensions that come from packages, each as one plain module, so an extension's
// pages load them with no build step and nothing from elsewhere: ~kit/html.js, which is lit-html, and the SVG
// studio's geo/path-bool.js.
//
//   node scripts/kit.mjs           write them (npm run kit)
//   node scripts/kit.mjs --check   fail when one is not what the installed version gives
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'

const at = (path) => fileURLToPath(new URL(path, import.meta.url))
const versionOf = (name) => JSON.parse(readFileSync(at(`../node_modules/${name}/package.json`), 'utf8')).version

const MODULES = [
  {
    file: 'kit/html.js',
    entry: `
export { html, svg, render, nothing, noChange } from 'lit-html'
export { repeat } from 'lit-html/directives/repeat.js'
export { classMap } from 'lit-html/directives/class-map.js'
export { styleMap } from 'lit-html/directives/style-map.js'
export { ifDefined } from 'lit-html/directives/if-defined.js'
export { live } from 'lit-html/directives/live.js'
export { ref, createRef } from 'lit-html/directives/ref.js'
export { keyed } from 'lit-html/directives/keyed.js'
export { guard } from 'lit-html/directives/guard.js'
export { until } from 'lit-html/directives/until.js'
export { typing } from ${JSON.stringify(at('typing.js'))}
`,
    head: `// html.js: templates for an extension's pages: html\`<p>\${text}</p>\` and render(template, element). What
// is put in a template is set as text or as an attribute, never read as HTML.
//
// This is lit-html ${versionOf('lit-html')} (https://lit.dev), and typing of dash/web/scripts/typing.js, written here by
// dash/web/scripts/kit.mjs. Do not edit.
// BSD-3-Clause. Copyright (c) 2017 Google LLC. All rights reserved. THIRD_PARTY_NOTICES.md has the text.
`,
  },
  {
    file: 'builtin/svg/geo/path-bool.js',
    entry: `export { FillRule, PathBoolean, PathBooleanOperation, pathFromPathData, pathToPathData } from 'path-bool'`,
    head: `// path-bool.js: what two or more shapes make together: their union, their difference, what they share.
//
// This is path-bool ${versionOf('path-bool')} (https://github.com/r-flash/PathBool.js) with what it takes of gl-matrix ${versionOf('gl-matrix')},
// written here by dash/web/scripts/kit.mjs. Do not edit. Both MIT. Copyright (c) 2024 Adam Platkevič, and (c) 2015-2025
// Brandon Jones and Colin MacKenzie IV. THIRD_PARTY_NOTICES.md has the texts.
`,
  },
]

let stale = false
for (const { file, entry, head } of MODULES) {
  const target = at(`../../internal/extensions/${file}`)
  const bundle = await rolldown({
    input: 'kit-entry',
    plugins: [
      {
        name: 'entry',
        resolveId: (id) => (id === 'kit-entry' ? id : null),
        load: (id) => (id === 'kit-entry' ? entry : null),
      },
    ],
    // The entry is no file, so its packages are looked for from here.
    cwd: at('..'),
    resolve: { conditionNames: ['default'] },
  })
  const { output } = await bundle.generate({ format: 'esm', minify: true, comments: false })
  const text = head + output[0].code.trim() + '\n'
  if (!process.argv.includes('--check')) {
    writeFileSync(target, text)
    console.log(`${file}: ${text.length} bytes`)
  } else if (readFileSync(target, 'utf8') !== text) {
    console.error(`internal/extensions/${file} is not what its package gives: run npm run kit`)
    stale = true
  }
}
if (stale) process.exit(1)
