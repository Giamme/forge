// Writes the part of the extensions' kit that comes from a package: ~kit/html.js, lit-html as one plain
// module, so an extension's pages render templates with no build step and load nothing from elsewhere.
//
//   node scripts/kit.mjs           write it (npm run kit)
//   node scripts/kit.mjs --check   fail when it is not what the installed version gives
import { readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'

const target = fileURLToPath(new URL('../../internal/extensions/kit/html.js', import.meta.url))
const { version } = JSON.parse(readFileSync(fileURLToPath(new URL('../node_modules/lit-html/package.json', import.meta.url)), 'utf8'))

const ENTRY = `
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
`

const HEAD = `// html.js: templates for an extension's pages: html\`<p>\${text}</p>\` and render(template, element). What
// is put in a template is set as text or as an attribute, never read as HTML.
//
// This is lit-html ${version} (https://lit.dev), written here by dash/web/scripts/kit.mjs. Do not edit.
// BSD-3-Clause. Copyright (c) 2017 Google LLC. All rights reserved. THIRD_PARTY_NOTICES.md has the text.
`

const bundle = await rolldown({
  input: 'kit-html',
  plugins: [
    {
      name: 'entry',
      resolveId: (id) => (id === 'kit-html' ? id : null),
      load: (id) => (id === 'kit-html' ? ENTRY : null),
    },
  ],
  // The entry is no file, so its packages are looked for from here.
  cwd: fileURLToPath(new URL('..', import.meta.url)),
  resolve: { conditionNames: ['default'] },
})
const { output } = await bundle.generate({ format: 'esm', minify: true, comments: false })
const text = HEAD + output[0].code.trim() + '\n'

if (process.argv.includes('--check')) {
  if (readFileSync(target, 'utf8') !== text) {
    console.error('internal/extensions/kit/html.js is not what lit-html gives: run npm run kit')
    process.exit(1)
  }
} else {
  writeFileSync(target, text)
  console.log(`html.js: ${text.length} bytes`)
}
