// A page of a board as code: what React makes of it, and what Vue's template says, is the page again.
import { createElement, Fragment } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { afterEach, describe, expect, it } from 'vitest'
import { writtenAs } from '../../../internal/extensions/builtin/design/doc/written.js'
import { menuOf } from '../../../internal/extensions/builtin/design/view/menu.js'
import { boardOf, drawnFrame, studioOf } from './drawn-frame.js'

const BUTTON = `<!doctype html>
<html>
  <head><link rel="stylesheet" href="../components.css" /></head>
  <body>
    <button class="button" data-component="button" data-kind="primary"><svg data-icon="plus"><path d="M5 12h14" /></svg><span class="button-label">Save</span></button>
  </body>
</html>
`
const CARD = `<!doctype html>
<html>
  <head></head>
  <body>
    <section class="card" data-component="card"><h3 class="card-title">Title</h3><div class="card-body" data-slot="content"><p>Words</p></div><footer class="card-foot" data-slot="footer"></footer></section>
  </body>
</html>
`
const PARTS = {
  'shop/components/button.html': BUTTON,
  'shop/components/card.html': CARD,
  'shop/components.css': '.button { padding: 4px; }\n.button[data-kind="quiet"] { color: gray; }\n.card { padding: 8px; }\n',
}
const said = (components) => ({ 'shop/components.json': JSON.stringify({ forge_design_components: 1, components }) })
const IN_CODE = {
  button: { source: { file: 'src/ui/Button.tsx', export: 'Button', import: "import { Button } from '@/ui/Button'" } },
  card: { source: { file: 'src/ui/Card.vue', export: 'default', import: "import Card from '@/ui/Card.vue'" } },
}

let view
let key
const open = async (body, css = '', files = {}, more = {}) => {
  const { board } = await boardOf({ home: [body, css], bag: ['<p>Bag</p>'], ...more }, files)
  ;({ view, key } = drawnFrame(board, 'home'))
}
const written = (as, ...names) => writtenAs(view, names.length ? names.map(key) : null, as)
afterEach(() => document.body.replaceChildren())

// ---- React: the code runs, with stand-ins for what it imports

const problems = (text) => ts.transpileModule(text, { fileName: 'Part.jsx', reportDiagnostics: true, compilerOptions: { jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS } })
function run(text, taken = {}) {
  const { outputText, diagnostics } = problems(text)
  expect(diagnostics.map(({ messageText }) => messageText)).toEqual([])
  const exports = {}
  const styles = new Proxy({}, { get: (_, name) => (name === '__esModule' ? true : name === 'default' ? new Proxy({}, { get: (__, word) => word }) : undefined) })
  const icons = new Proxy({}, { get: (_, name) => (name === '__esModule' ? true : (props) => createElement('svg', { 'data-is': name, ...props })) })
   
  new Function('exports', 'require', 'React', outputText)(exports, (from) => (/\.css$/.test(from) ? styles : /^lucide/.test(from) ? icons : taken[from]), { createElement, Fragment })
  return renderToStaticMarkup(createElement(Object.values(exports)[0]))
}
const react = (taken, ...names) => run(written('react', ...names).text, taken)

// ---- Vue: what its template says, by the few words of it that are used here

function vue(...names) {
  const { text } = written('vue', ...names)
  const [, script = ''] = /<script setup>\n([\s\S]*?)<\/script>/.exec(text) ?? []
  const [, template] = /<template>\n([\s\S]*)\n<\/template>/.exec(text)
  const { outputText, diagnostics } = problems(script.replace(/^import .*$/gm, ''))
  expect(diagnostics).toEqual([])
  const lists = [...script.matchAll(/^const (\w+) =/gm)].map(([, name]) => name)
  const icons = [...script.matchAll(/^import \{(.*)\} from 'lucide/gm)].flatMap(([, all]) => all.split(',').map((one) => one.trim().split(' as ').at(-1)))
   
  const scope = new Function(...icons, `${outputText.replace(/^export \{\};$/m, '')}; return { ${[...lists, ...icons].join(', ')} }`)(...icons)
   
  const value = (words, all) => new Function(...Object.keys(all), `return (${words})`)(...Object.values(all))
  const html = template.replace(/<(?!(?:br|img|input)\b)([A-Za-z][\w.]*)((?:\s+[^\s"'=<>/]+(?:="[^"]*")?)*)\s*\/>/g, (_, tag, rest) => `<${tag}${rest}></${tag}>`)
  const root = Object.assign(document.createElement('template'), { innerHTML: html }).content
  const SPACES = /[\t\r\n\f ]+/g
  const isMade = (node) => node.nodeType === Node.ELEMENT_NODE
  const walk = (node, all, isExact = false) => {
    if (node.nodeType === Node.TEXT_NODE) {
      const last = [node.previousSibling, node.nextSibling]
      if (!isExact && !/[^\t\r\n\f ]/.test(node.data) && (last.includes(null) || (last.every(isMade) && node.data.includes('\n')))) return ''
      const parts = (isExact ? node.data : node.data.replace(SPACES, ' ')).split(/\{\{([\s\S]*?)\}\}/)
      return parts.map((part, i) => (i % 2 ? String(value(part, all) ?? '') : part)).map((one) => one.replace(/&/g, '&amp;').replace(/</g, '&lt;')).join('')
    }
    if (!isMade(node)) return ''
    const each = node.getAttribute('v-for')
    const [, item, list] = /^\(?(\w+)(?:, i)?\)? in (\w+)$/.exec(each ?? '') ?? []
    if (each) return (/^\d+$/.test(list) ? Array.from({ length: Number(list) }) : all[list]).map((one, i) => element(node, { ...all, [item]: one, i }, isExact)).join('')
    return element(node, all, isExact)
  }
  const element = (node, all, isExact) => {
    const attrs = [...node.attributes].filter(({ name }) => !/^(v-for|:key)$/.test(name)).flatMap(({ name, value: words }) => {
      if (!name.startsWith(':')) return [[name, words]]
      const to = value(words, all)
      return to === undefined || to === false ? [] : [[name.slice(1), to === true ? '' : String(to)]]
    })
    const is = attrs.find(([name]) => name === 'is')?.[1]
    const tag = is ?? node.localName
    const kids = [...(node.localName === 'template' ? node.content : node).childNodes].map((kid) => walk(kid, all, isExact || tag === 'pre')).join('')
    return `<${tag}${attrs.filter(([name]) => name !== 'is').map(([name, to]) => ` ${name}="${to.replace(/&/g, '&amp;').replace(/"/g, '&quot;')}"`).join('')}>${/^(br|img|input)$/.test(tag) ? '' : `${kids}</${tag}>`}`
  }
  return [...root.childNodes].map((node) => walk(node, scope)).join('')
}

// ---- the same page

const WHOLE = new Set(['input', 'select', 'textarea', 'img', 'svg'])
// seen is some HTML as its reader has it: its tags with their classes, and its words with the spaces between them.
function seen(html) {
  const box = document.body.appendChild(document.createElement('div'))
  box.innerHTML = html
  const look = (node) => {
    if (node.nodeType === Node.TEXT_NODE) return node.parentElement.closest('pre') ? node.data : node.data.replace(/[\t\r\n\f ]+/g, ' ')
    if (node.nodeType !== Node.ELEMENT_NODE) return ''
    const tag = node.localName
    const mine = `${tag}${node.className && tag !== 'svg' ? `.${[...node.classList].join('.')}` : ''}`
    if (WHOLE.has(tag)) return `<${mine}>`
    const inside = [...node.childNodes].map(look).join('')
    return getComputedStyle(node).display === 'inline' ? `<${mine}>${inside}</>` : `\n<${mine}>${tag === 'pre' ? inside : inside.trim()}</>\n`
  }
  const text = [...box.childNodes].map(look).join('')
  box.remove()
  return text.replace(/ *\n\s*/g, '\n').trim()
}

describe('a page as code', () => {
  const PAGE = `<main class="shop">
      <h1>Teas {fresh} &amp; <em>“good”</em>&nbsp;ones, 1 &lt; 2 {{ no }} \`\${x}\`</h1>
      <p>One <b>two</b> three<i> four</i><br />five <a class="more" href="bag.html?all=1#top">more</a>.</p>
      <p>
        A long line of words that goes on and on, with <b class="strong">some of them</b><b>stuck</b> together, others <i>not</i> so, and more to come
      </p>
      <pre>
a
  {b}  &lt;c&gt;<b>  x </b>
}}</pre>
      <button class="go">A</button>
      <button class="go">B</button>
      <div style="display: flex"><span>x</span> <span>y</span></div>
      <table><tr><th>Name</th></tr><tr><td colspan="2">Sencha</td></tr></table>
    </main>`

  it('is the same page again, with every word and every space that a reader sees', async () => {
    await open(PAGE, '.shop { padding: 8px; }\n')
    const page = seen(PAGE.replace('<table>', '<table><tbody>'))
    expect(seen(react())).toBe(page.replace('</> <span>y', '</><span>y'))
    expect(seen(vue())).toBe(page.replace('</> <span>y', '</><span>y'))
  })

  it('says attributes as each of them has them', async () => {
    await open(`<form class="f" action="bag.html" onsubmit="go()" @click="x"><label for="a">A</label><input id="a" type="email" value="x &quot;y&quot;" maxlength="4" readonly required /><input type="checkbox" value="on" checked />
      <select><option value="1">One</option><option selected>Two</option></select><textarea rows="2">a\n  b</textarea>
      <div tabindex="-1" style="--gap: 4px; -webkit-line-clamp: 2; background-image: url('../media/a b.png')" data-kind="quiet" data-name="Box" aria-hidden="true" contenteditable></div>
      <svg viewBox="0 0 8 8" xmlns="http://www.w3.org/2000/svg"><linearGradient id="g"></linearGradient><path stroke-width="2" d="M0 0" /></svg></form>`)
    const jsx = written('react').text
    for (const words of ['action="/bag"', 'htmlFor="a"', 'defaultValue="x &quot;y&quot;"', 'maxLength={4}', ' readOnly', 'defaultChecked', 'value="on"', '<select defaultValue="Two">', "defaultValue={'a\\n  b'}", 'rows={2}', 'tabIndex={-1}', "'--gap': '4px'", "WebkitLineClamp: '2'", "url(\"/media/a%20b.png\")", 'data-kind="quiet"', 'aria-hidden="true"', 'viewBox="0 0 8 8"', '<linearGradient id="g" />', 'strokeWidth="2"', 'Serve design/boards/shop/media/a b.png as /media/a%20b.png']) expect(jsx).toContain(words)
    expect(jsx).not.toMatch(/onsubmit|@click|data-name|xmlns| selected/)
    const html = react()
    expect(html).toContain('<option selected="">Two</option>')
    expect(html).toContain('a\n  b</textarea>')
    const template = written('vue').text
    for (const words of ['action="/bag"', 'for="a"', 'value="x &quot;y&quot;"', ' checked', '<option selected>Two</option>', 'value="a&#10;  b"', '--gap: 4px; -webkit-line-clamp: 2', '<linearGradient id="g" />']) expect(template).toContain(words)
    expect(template).not.toMatch(/onsubmit|@click|data-name/)
  })

  it('leads where the frame of a page was taken from, and to its own name otherwise', async () => {
    const { board } = await boardOf({ home: ['<a id="a" href="bag.html">Bag</a><a id="b" href="home.html#top">Home</a><a id="c" href="list.html">List</a><a href="https://forge.dev/">Out</a>'], bag: [''], list: [''] })
    board.data.frames[1].source = { route: '/shop/bag/[id]' }
    ;({ view, key } = drawnFrame(board, 'home'))
    expect([...written('react').text.matchAll(/href="([^"]*)"/g)].map(([, to]) => to)).toEqual(['/shop/bag/[id]', '/#top', '/list', 'https://forge.dev/'])
  })
})

describe('rows that are built alike', () => {
  const row = (name, price, more = '') => `<li class="tea${more}"><a href="bag.html#${name}">${name}</a><span class="tea-price">${price}</span><svg data-icon="${price > 3 ? 'star' : 'leaf'}"></svg></li>`
  const teas = (n) => `<ul class="teas">${Array.from({ length: n }, (_, i) => row(`Tea ${i}’s`, i, i === 2 ? ' is-on' : '')).join('\n')}</ul>`

  it('are a list with what each says, and the same page', async () => {
    await open(teas(6), '.tea { padding: 1px; }\n.is-on { color: red; }\n')
    const { text } = written('react', 'ul')
    expect(text).toMatch(/const teas = \[\n {2}\{ .*label: 'Tea 0’s', price: '0', icon: Leaf \},/)
    expect(text).toContain('{teas.map((item) => (')
    expect(text.match(/<li/g)).toHaveLength(1)
    const icons = (html) => html.replace(/<svg data-icon="(\w)(\w*)"/g, (_, first, rest) => `<svg data-is="${first.toUpperCase()}${rest}"`)
    expect(react().match(/data-is="\w+"/g)).toEqual(icons(teas(6)).match(/data-is="\w+"/g))
    expect(seen(react({}, 'ul'))).toBe(seen(teas(6)))
    expect(vue('ul').match(/href="[^"]*"/g)).toEqual(react({}, 'ul').match(/href="[^"]*"/g))
    expect(seen(vue('ul').replace(/<(\/?)(Leaf|Star)>/g, '<$1svg>'))).toBe(seen(teas(6)))
  })

  it('stand as they are where they are few, or only words', async () => {
    await open(`${teas(4)}<div id="text">${'<p>Words</p>'.repeat(6)}</div>`)
    expect(written('react').text).not.toMatch(/\.map|Array\.from/)
  })

  it('need no list of what they say where all say the same', async () => {
    const bars = `<div id="bars">${'<div class="bar"></div>'.repeat(5)}</div>`
    await open(bars, '.bar { height: 4px; }\n')
    expect(written('react').text).not.toContain('const ')
    for (const html of [react({}, 'bars'), vue('bars')]) expect(seen(html)).toBe(seen(bars))
  })
})

describe('a copy of a component', () => {
  const COPY = '<div class="bar"><button id="b" class="button wide" data-component="button" data-kind="quiet" aria-label="Go" disabled><svg data-icon="truck"></svg><span class="button-label">Keep <b>it</b></span></button></div>'

  it('is named and imported where the code has it, with what this copy says', async () => {
    await open(COPY, '.bar > .button { margin-left: auto; color: red; }\n.wide { width: 100%; }\n', { ...PARTS, ...said(IN_CODE) })
    const { text, files } = written('react', 'b')
    expect(text).toContain("import { Button } from '@/ui/Button'\nimport { Truck } from 'lucide-react'\n")
    let props
    const html = react({ '@/ui/Button': { Button: (all) => ((props = all), createElement('i', null, all.children)) } }, 'b')
    expect(html).toBe('<i>Keep <b>it</b></i>')
    expect(props).toMatchObject({ kind: 'quiet', 'aria-label': 'Go', disabled: true, className: 'wide button-place' })
    // Its looks are the code's; where it stands is the page's to say.
    expect(files[1].text).toMatch(/\.button-place \{\n {2}margin-left: auto;\n\}/)
    expect(files[1].text).toMatch(/\.wide \{/)
    expect(files[1].text).not.toMatch(/padding|color/)
    expect(written('vue', 'b').text).toContain('<Button kind="quiet" :icon="Truck" id="b" aria-label="Go" disabled class="wide button-place">Keep <b>it</b></Button>')
  })

  it('has in it what stands in its slots', async () => {
    await open(`<div id="all"><section class="card" data-component="card"><h3 class="card-title">Tea</h3><div class="card-body" data-slot="content"><p class="mine">One</p><button class="button" data-component="button" data-kind="primary"><svg data-icon="plus"></svg><span class="button-label">Buy</span></button></div><footer class="card-foot" data-slot="footer"><b>Now</b></footer></section></div>`, '.mine { color: red; }\n', { ...PARTS, ...said(IN_CODE) })
    const Card = ({ title, footer, children }) => createElement('div', null, title, '|', children, '|', footer)
    expect(react({ '@/ui/Card.vue': { __esModule: true, default: Card }, '@/ui/Button': { Button: ({ kind, children }) => `[${kind} ${children}]` } }, 'all')).toBe('<div id="all"><div>Tea|<p class="mine">One</p>[primary Buy]|<b>Now</b></div></div>')
    expect(written('vue', 'all').text).toMatch(/<Card title="Tea">\s*<template #footer><b>Now<\/b><\/template>\s*<p class="mine">One<\/p>\s*<Button kind="primary">Buy<\/Button>\s*<\/Card>/)
  })

  it('is written out where nobody has said what it is in the code', async () => {
    await open(`<link rel="stylesheet" href="../components.css" />${COPY}`, '', PARTS)
    const { text, files } = written('react', 'b')
    expect(text).not.toContain('<Button')
    expect(files[1].text).toMatch(/\.button\[data-kind="quiet"\] \{/)
    expect(text).toContain('data-kind="quiet"')
  })

  it('that has more than its component says so', async () => {
    await open('<div><button id="b" class="button" data-component="button" data-kind="primary"><svg data-icon="plus"></svg><span class="button-label">Save</span><i class="dot"></i></button></div>', '', { ...PARTS, ...said(IN_CODE) })
    expect(written('react', 'b').text).toMatch(/^\/\/ A copy of button has .* added to it\n/)
  })
})

describe('what dresses it', () => {
  it('comes along: rules in other states and at other widths, those for tags held to it, and what its place gives it', async () => {
    await open('<main><div class="list"><article id="a" class="card"><b>One</b></article></div></main>', '.card:hover { color: red; }\n@media (max-width: 500px) { .card { padding: 8px; } }\nb { font-weight: 700; }\n.list > .card { margin: 4px; }\n.other { color: blue; }\n')
    const { files, text } = written('react', 'a')
    const css = files[1].text.replace(/\s+/g, ' ')
    expect(css).toContain('.card:hover { color: red; }')
    expect(css).toContain('@media (max-width: 500px) { .card { padding: 8px; } }')
    expect(css).toMatch(/b:where\(\.card-2, \.card-2 \*\) \{ font-weight: 700; \}/)
    expect(css).toMatch(/\.card-3 \{ margin: 4px; \}/)
    expect(css).not.toContain('.other')
    expect(text).toContain("className={`${styles['card-2']} ${styles.card} ${styles['card-3']}`}")
  })

  it('is nothing where utility classes say it all', async () => {
    const says = { 'p-4': 'padding: 16px', 'm-2': 'margin: 8px', 'gap-2': 'gap: 8px', 'text-sm': 'font-size: 14px', 'bg-red': 'background: red', 'rounded-md': 'border-radius: 6px', 'flex-1': 'flex: 1', 'items-center': 'align-items: center', flex: 'display: flex', 'w-4': 'width: 16px', 'text-muted-foreground': 'color: gray' }
    const css = `*, ::before { box-sizing: border-box; border: 0 solid; }\nbody { background: var(--ink); }\nb { font: inherit; }\n:where(.space-y-3 > :not(:last-child)) { margin-bottom: 12px; }\n@layer utilities {\n${Object.entries(says).map(([name, decl]) => `.${name} { ${decl}; }`).join('\n')}\n.md\\:p-8 { @media (min-width: 768px) { padding: 32px; } }\n}\n.border { border-style: solid; border-width: 1px; }\n.border-black\\/10 { border-color: #0001; @supports (color: color-mix(in lab, red, red)) { border-color: color-mix(in oklab, black 10%, transparent); } }\n.transition { transition-property: all; transition-duration: 1ms; }\n.order-list { color: red; }\n`
    await open('<div id="a" class="flex p-4 md:p-8 border border-black/10 transition space-y-3"><b class="text-sm text-muted-foreground">One</b></div><i id="c" class="order-list p-4">Two</i>', css)
    const { files, text } = written('react', 'a')
    expect(files.map(({ name }) => name)).toEqual(['Flex.jsx'])
    expect(text).toMatch(/<div className="flex p-4 md:p-8 border border-black\/10 transition space-y-3" id="a">\s*<b className="text-sm text-muted-foreground">One<\/b>\s*<\/div>/)
    // The reset that comes with such classes is the project's, too: outside of its layer it would win over them.
    const [, own = ''] = /<style scoped>\n([\s\S]*)<\/style>/.exec(written('vue').text) ?? []
    expect(own).toBe('.home {\n  background: var(--ink);\n}\n\n.order-list {\n  color: red;\n}\n')
    // One of its own that such a class wins over is weaker in the project, too, and one that wins goes on winning.
    await open('<p class="mono p-4">Three</p><p class="wide p-4">Four</p>', `.mono { padding: 1px; font-family: monospace; }\n${css.replace(/@layer utilities \{\n([\s\S]*?)\n\.md/, '$1\n@layer utilities {\n.md').replace('width: 16px', 'width: calc(var(--spacing) * 4)')}.wide.wide { padding: 9px; }\n`)
    expect(written('react').files[1].text).toMatch(/^@layer components \{\n {2}\.mono \{\n {4}padding: 1px;\n {4}font-family: monospace;\n {2}\}\n\}/m)
    expect(written('react').files[1].text).toMatch(/^\.wide\.wide \{\n {2}padding: 9px;/m)
  })

  it('says which elements are none of Vue', async () => {
    await open('<shop-card>One</shop-card>')
    expect(written('vue').text).toContain('// No component of Vue, for compilerOptions.isCustomElement: <shop-card>')
    expect(written('react').text).not.toContain('isCustomElement')
  })

  it('keeps a class of its own that begins as a utility does', async () => {
    await open('<i id="c" class="order-list p-4">Two</i>', `@layer utilities { .p-4 { padding: 16px; } }\n.order-list { color: red; }\n`)
    // What the project calls so itself is no utility, though it begins as one does, and comes along.
    expect(written('react', 'c').text).toContain("className={`${styles['order-list']} p-4`}")
  })
})

describe('the menu of what is picked', () => {
  it('copies it as code: some elements of a page, or all of it', async () => {
    const on = await studioOf({ home: ['<main id="all"><p id="a">One</p><p id="b">Two</p></main>', ''] })
    const copied = []
    on.studio.canvas.oncopy = (text) => copied.push(text)
    on.studio.canvas.viewOf = ((of) => { const known = new Map(); return (id) => known.get(id) ?? known.set(id, of(id)).get(id) })(on.studio.canvas.viewOf)
    const press = async (title) => menuOf(on.studio).find((one) => one?.title === 'Copy as').items.find((one) => one.title.startsWith(title)).run()
    on.pick(['a', 'b'])
    await press('React')
    on.pick([null])
    await press('Vue')
    expect(copied[0]).toContain('<p id="a">One</p>\n      <p id="b">Two</p>')
    expect(copied[1]).toContain('<main id="all">')
  })
})
