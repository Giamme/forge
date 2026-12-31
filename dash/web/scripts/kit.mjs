// Writes the modules of the extensions that come from packages, each as one plain module, so an extension's
// pages load them with no build step and nothing from elsewhere: ~kit/html.js, which is lit-html, the SVG
// studio's geo/path-bool.js, and what Model, the example in dash/extensions, brings in its folder vendor.
//
//   node scripts/kit.mjs           write them (npm run kit)
//   node scripts/kit.mjs --check   fail when one is not what the installed version gives
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { rolldown } from 'rolldown'

const at = (path) => fileURLToPath(new URL(path, import.meta.url))
const versionOf = (name) => JSON.parse(readFileSync(at(`../node_modules/${name}/package.json`), 'utf8')).version

// Each is a file below dash/ with what comes first in it, and either an entry to bundle or a file of a package to
// take as it is.
const MODULES = [
  {
    file: 'internal/extensions/kit/html.js',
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
    // Of what stands in a list, 3.3.3 takes the mark before it away with it and leaves the one behind it: a comment more on the page for
    // each thing that ever left a list. Once a version takes both, this finds nothing and says so: take it out then.
    mend: { file: 'lit-html/directive-helpers.js', from: '{o._$AR(),o._$AA.remove()}', to: '{o._$AR(),o._$AB?.remove(),o._$AA.remove()}' },
    head: `// html.js: templates for an extension's pages: html\`<p>\${text}</p>\` and render(template, element). What
// is put in a template is set as text or as an attribute, never read as HTML.
//
// This is lit-html ${versionOf('lit-html')} (https://lit.dev) with one mend, and typing of dash/web/scripts/typing.js, written here
// by dash/web/scripts/kit.mjs. Do not edit.
// BSD-3-Clause. Copyright (c) 2017 Google LLC. All rights reserved. THIRD_PARTY_NOTICES.md has the text.
`,
  },
  {
    file: 'internal/extensions/builtin/svg/geo/path-bool.js',
    entry: `export { FillRule, PathBoolean, PathBooleanOperation, pathFromPathData, pathToPathData } from 'path-bool'`,
    head: `// path-bool.js: what two or more shapes make together: their union, their difference, what they share.
//
// This is path-bool ${versionOf('path-bool')} (https://github.com/r-flash/PathBool.js) with what it takes of gl-matrix ${versionOf('gl-matrix')},
// written here by dash/web/scripts/kit.mjs. Do not edit. Both MIT. Copyright (c) 2024 Adam Platkevič, and (c) 2015-2025
// Brandon Jones and Colin MacKenzie IV. THIRD_PARTY_NOTICES.md has the texts.
`,
  },
  {
    file: 'extensions/model/vendor/three.js',
    entry: readFileSync(at('model-three.js'), 'utf8'),
    conditions: ['import', 'default'],
    head: `// three.js: what Model draws with, and what reads the files that others made.
//
// This is what dash/web/scripts/model-three.js names of three.js ${versionOf('three-0188')} (https://threejs.org), written here by
// dash/web/scripts/kit.mjs. Do not edit. MIT. Copyright (c) 2010-2026 three.js authors. THIRD_PARTY_NOTICES.md has the text.
`,
  },
  {
    file: 'extensions/model/vendor/earcut.js',
    entry: `export { default } from 'earcut'`,
    conditions: ['import', 'default'],
    head: `// earcut.js: cuts a flat shape into triangles.
//
// This is earcut ${versionOf('earcut')} (https://github.com/mapbox/earcut), written here by dash/web/scripts/kit.mjs. Do not edit.
// ISC. Copyright (c) Mapbox. THIRD_PARTY_NOTICES.md has the text.
`,
  },
  {
    file: 'extensions/model/vendor/manifold.js',
    copy: 'manifold-3d/manifold.js',
    head: `// manifold.js: joins solid bodies and cuts them from one another; manifold.wasm beside it does the work.
//
// This is Manifold ${versionOf('manifold-3d')} (https://github.com/elalish/manifold), taken from its package by dash/web/scripts/kit.mjs. Do
// not edit. Apache-2.0. Copyright (c) 2020-2026 The Manifold Authors. THIRD_PARTY_NOTICES.md has the text.
`,
  },
  { file: 'extensions/model/vendor/manifold.wasm', copy: 'manifold-3d/manifold.wasm' },
  {
    file: 'extensions/model/vendor/draco.js',
    copy: 'three-0188/examples/jsm/libs/draco/gltf/draco_wasm_wrapper.js',
    head: `// draco.js: unpacks bodies that were packed with Draco; draco.wasm beside it does the work.
//
// This is the decoder of Draco (https://github.com/google/draco) as three.js ${versionOf('three-0188')} has it for glTF, taken from its package
// by dash/web/scripts/kit.mjs, which makes a module of it: the next line and the last are its own. Do not edit.
// Apache-2.0. Copyright 2016 The Draco Authors. THIRD_PARTY_NOTICES.md has the text.
let exports, module
`,
    foot: `\nexport default DracoDecoderModule\n`,
  },
  { file: 'extensions/model/vendor/draco.wasm', copy: 'three-0188/examples/jsm/libs/draco/gltf/draco_decoder.wasm' },
]

// bundled is a module of an entry with all it imports. mend changes some text of one of those, which stands there once.
async function bundled(entry, conditions = ['default'], mend = null) {
  const bundle = await rolldown({
    input: 'kit-entry',
    plugins: [
      {
        name: 'entry',
        resolveId: (id) => (id === 'kit-entry' ? id : null),
        load: (id) => (id === 'kit-entry' ? entry : null),
        transform(code, id) {
          if (!mend || !id.replaceAll('\\', '/').endsWith(`/${mend.file}`)) return null
          if (code.split(mend.from).length !== 2) throw new Error(`${mend.file} does not say ${mend.from} once: see whether it still needs its mend`)
          mend.isDone = true
          return code.replace(mend.from, () => mend.to)
        },
      },
    ],
    // The entry is no file, so its packages are looked for from here.
    cwd: at('..'),
    resolve: { conditionNames: conditions },
  })
  const { output } = await bundle.generate({ format: 'esm', minify: true, comments: false })
  if (mend && !mend.isDone) throw new Error(`${mend.file} is not among what is bundled, so its mend was not made`)
  return output[0].code.trim() + '\n'
}

let stale = false
for (const { file, entry, copy, conditions, mend, head, foot = '' } of MODULES) {
  const target = at(`../../${file}`)
  const taken = copy && readFileSync(at(`../node_modules/${copy}`))
  const whole = head === undefined ? taken : Buffer.from(head + (taken ? taken.toString('utf8') : await bundled(entry, conditions, mend)) + foot)
  if (!process.argv.includes('--check')) {
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, whole)
    console.log(`${file}: ${whole.length} bytes`)
  } else if (!whole.equals(readFileSync(target))) {
    console.error(`${file} is not what its package gives: run npm run kit`)
    stale = true
  }
}
if (stale) process.exit(1)
