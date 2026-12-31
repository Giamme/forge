// leaflet.js: a whole design system as one page of HTML that stands alone, for somebody who has no forge: its tokens with their
// values in each mode, and each of its components as it looks, in the light and in the dark, with what is said of it. The page asks
// for nothing from anywhere and runs nothing. What a component looks like comes ready (view/leaflet.js): here it is put in a
// shadow root that is written in the HTML, so that no style of the page reaches it, and none of its own the page.
import { contractOf } from './contract.js'
import * as css from './css.js'
import { calledValue } from './guise.js'
import { textStyles } from './lettering.js'
import { escapeAttr, escapeText } from './markup.js'
import { propertiesOf } from './properties.js'
import { looksIn, titled } from './switching.js'
import { isSaidIn, resolve, tokensOf, valueIn } from './tokens.js'

// ---- the styles of a component

// Of a page's own elements two cannot stand inside of another page: they get names of their own, that weigh the same.
const GROUND = /(^|[\s>+~(,])(html|body)(?![\w-])/gi
const STATE = /\[data-design~="(hover|active|focus)"\]/g // as a frame has them (css.scoped)
const outside = (selector) => selector.replace(GROUND, '$1design-$2').replace(STATE, (_, state) => (state === 'focus' ? ':focus-visible' : `:${state}`))

// only is a stylesheet with no more than what meets(selector) says something of there: rules, and the movements they name.
export function only(text, meets) {
  const moves = []
  const write = (items, isInner = false) =>
    items.map((item) => {
      if (item.kind === 'decl') return `${item.name}: ${item.value}${item.important ? ' !important' : ''};`
      if (item.kind === 'rule') {
        if (!isInner && !meets(item.selector.replace(STATE, ''))) return ''
        const inner = write(item.items, true)
        return inner ? `${outside(item.selector)} { ${inner} }\n` : ''
      }
      if (!item.items) return `@${item.name} ${item.prelude};\n`
      if (/keyframes$/.test(item.name)) {
        moves.push({ name: item.prelude.trim(), text: `@${item.name} ${item.prelude} { ${write(item.items, true)} }\n` })
        return ''
      }
      const inner = write(item.items, isInner)
      return inner.trim() ? `@${item.name} ${outside(item.prelude)} { ${inner} }\n` : ''
    }).join('')
  const rules = write(css.parse(text).items)
  return rules + moves.filter(({ name }) => rules.includes(name)).map((one) => one.text).join('')
}

// asWritten is the HTML of a drawn page, with those two names.
export const asWritten = (html) => html.replace(/<(\/?)(html|body)(?=[\s>])/g, '<$1design-$2')

const HOST = `
design-one { all: initial; color-scheme: inherit; font: 13px/1.5 system-ui, sans-serif; display: grid; gap: 8px; align-content: start; min-width: 0; }
design-view { all: initial; display: block; position: relative; overflow: auto; padding: 4px; }
design-html, design-body { display: block; }
design-html { display: flow-root; font: 16px/normal serif; color: CanvasText; background: none !important; }
[data-design~="ground"] { background: none !important; }
`

// ---- its page

const PAGE = `
:root { color-scheme: light dark; --ink: light-dark(#17181c, #ececf0); --soft: light-dark(#5b5e69, #a4a7b3); --rule: light-dark(#dcdde3, #33353d); --low: light-dark(#b3261e, #ff9d94); }
:root:has(#as-light:checked) { color-scheme: light; }
:root:has(#as-dark:checked) { color-scheme: dark; }
* { box-sizing: border-box; }
body { margin: 0 auto; padding: 48px 32px 96px; max-width: 1080px; background: light-dark(#ffffff, #17181c); color: var(--ink); font: 15px/1.55 system-ui, sans-serif; }
h1 { margin: 0; font-size: 32px; line-height: 1.2; letter-spacing: -0.02em; text-wrap: balance; }
h2 { margin: 56px 0 16px; padding-top: 16px; border-top: 1px solid var(--rule); font-size: 21px; line-height: 1.3; }
h3 { margin: 40px 0 6px; font-size: 17px; line-height: 1.3; }
h4 { margin: 20px 0 4px; font-size: 13px; }
p { margin: 0 0 12px; max-width: 68ch; text-wrap: pretty; white-space: pre-line; }
a { color: inherit; }
small, .soft { color: var(--soft); font-size: 13px; }
code, pre { font: 12.5px/1.5 ui-monospace, monospace; }
pre { margin: 4px 0 12px; padding: 10px 12px; overflow: auto; border: 1px solid var(--rule); border-radius: 8px; }
nav ul, .looks { display: flex; flex-wrap: wrap; gap: 4px 16px; margin: 16px 0 0; padding: 0; list-style: none; }
.looks { border: 0; }
.looks label { display: inline-flex; gap: 6px; align-items: center; }
.tones { display: grid; gap: 20px 16px; grid-template-columns: repeat(auto-fill, minmax(min(100%, 200px), 1fr)); margin: 0; padding: 0; list-style: none; }
.tones .swatch { display: flex; height: 56px; margin-bottom: 8px; border-radius: 8px; overflow: hidden; outline: 1px solid light-dark(#0000001f, #ffffff2e); outline-offset: -1px; }
.swatch i { flex: 1; }
.tones small { display: block; overflow-wrap: anywhere; }
table { width: 100%; border-collapse: collapse; table-layout: fixed; }
td, th { padding: 10px 16px 10px 0; border-bottom: 1px solid var(--rule); text-align: start; vertical-align: middle; overflow-wrap: anywhere; font-weight: 400; }
th:first-child { width: 26%; }
.type { overflow: hidden; }
.bar { display: block; height: 10px; max-width: 100%; background: light-dark(#7f8290, #9b9eac); }
.box { display: block; width: 72px; height: 48px; background: light-dark(#ffffff, #2a2c33); border: 1px solid var(--rule); }
.shows { display: grid; gap: 20px; grid-template-columns: repeat(auto-fill, minmax(min(100%, var(--least)), 1fr)); margin: 12px 0 16px; padding: 20px; border: 1px solid var(--rule); border-radius: 10px; }
.shows > small { display: block; }
.dark { display: none; }
:root:has(#as-dark:checked) .dark { display: grid; }
:root:has(#as-dark:checked) .light { display: none; }
@media (prefers-color-scheme: dark) {
  :root:has(#as-it-is:checked) .dark { display: grid; }
  :root:has(#as-it-is:checked) .light { display: none; }
}
.words { display: grid; gap: 0 32px; grid-template-columns: repeat(auto-fit, minmax(min(100%, 280px), 1fr)); }
@media print { .looks { display: none; } section { break-inside: avoid; } body { padding: 0; } }
`

const list = (all, write) => all.map(write).join('')
const says = (text) => escapeText(text)

const TITLES = [['color', 'Colours'], ['type', 'Text styles'], ['space', 'Spacing'], ['radius', 'Corners'], ['shadow', 'Shadows'], [null, 'Other tokens']]
const kindFor = (token, styles) => {
  if (styles.has(token.name)) return 'type'
  return TITLES.some(([id]) => id === token.kind && id !== 'type') ? token.kind : null
}

function tokensPart(tokens, words) {
  const looks = looksIn(tokens)
  const styles = new Map(textStyles(tokens).map((one) => [one.name, one]))
  const all = tokens.list.filter((token) => !token.of || !tokens.list.some(({ name }) => name === token.of))
  const [first] = looks
  const values = (token) => titled(looks.filter((one, i) => !i || isSaidIn(token, one.key))).map((one) => ({ ...one, said: valueIn(token, one.look), shows: resolve(tokens, token.use, one.look) }))
  const about = (token) => {
    const text = token.outdated ? `Outdated${token.instead ? `: use ${token.instead.slice(2)}` : ''}` : token.about
    return text ? `<br /><small>${says(text)}</small>` : ''
  }
  const said = (token) => {
    const each = values(token)
    return list(each, ({ title, said: value }) => `<small>${each.length > 1 ? `${says(title)} ` : ''}<code>${says(value)}</code></small> `)
  }
  const tone = (token) => `<li><span class="swatch">${list(values(token), ({ shows }) => `<i style="background: ${escapeAttr(shows)}"></i>`)}</span><b>${says(token.name.slice(2))}</b>${about(token)}${said(token)}</li>`
  const drawn = {
    type: (token) => {
      const style = styles.get(token.name)
      const more = [style.tracking && `letter-spacing: ${resolve(tokens, style.tracking, first.look)}`, style.case && `text-transform: ${resolve(tokens, style.case, first.look)}`].filter(Boolean)
      return `<div class="type" style="${escapeAttr([`font: ${resolve(tokens, valueIn(token, first.look), first.look)}`, ...more].join('; '))}">${says(words)}</div>`
    },
    space: (token) => `<span class="bar" style="width: ${escapeAttr(resolve(tokens, token.use, first.look))}"></span>`,
    radius: (token) => `<span class="box" style="border-radius: ${escapeAttr(resolve(tokens, token.use, first.look))}"></span>`,
    shadow: (token) => `<span class="box" style="box-shadow: ${escapeAttr(resolve(tokens, token.use, first.look))}"></span>`,
  }
  return list(TITLES, ([kind, title]) => {
    const some = all.filter((token) => kindFor(token, styles) === kind)
    if (!some.length) return ''
    if (kind === 'color') return `<section><h3>${title}</h3><ul class="tones">${list(some, tone)}</ul></section>`
    return `<section><h3>${title}</h3><table>${list(some, (token) => `<tr><th scope="row"><b>${says(token.name.slice(2))}</b>${about(token)}</th>${drawn[kind] ? `<td>${drawn[kind](token)}</td>` : ''}<td>${said(token)}</td></tr>`)}</table></section>`
  })
}

const KIND = { text: 'words', switch: 'on or off', icon: 'an icon', picture: 'a picture', slot: 'anything' }

// partOf is a component: views are its looks, [{scheme, ground, css, pictures: [{title, html, vars}]}], scheme null for one that is
// the same in the light and in the dark, and least is how much room each picture has at least.
function partOf(board, { name, views, least }, id) {
  const { about, use, avoid, status, instead, source } = contractOf(board, name)
  const props = propertiesOf(board, name).filter(({ isGone }) => !isGone)
  const picture = ({ html, vars }, i) => `<design-one><design-view style="${escapeAttr(vars)}">${html}</design-view><slot name="t${i}"></slot></design-one>`
  const view = ({ scheme, ground, css: text, pictures }) =>
    `<div class="shows${scheme ? ` ${scheme}` : ''}" style="${escapeAttr(`background: ${ground}; --least: ${least}px; color-scheme: ${scheme ?? 'light'}`)}"><template shadowrootmode="open"><style>${HOST}${text.replace(/<\/(style)/gi, '<\\/$1')}</style>${list([...pictures.entries()], ([i, one]) => picture(one, i))}</template>${pictures.length > 1 ? list([...pictures.entries()], ([i, { title }]) => `<small slot="t${i}">${says(title)}</small>`) : ''}</div>`
  return `<section id="${id}"><h3>${says(name)}${status && status !== 'ready' ? ` <small>${says(status)}${status === 'outdated' && instead ? `: use ${says(instead)}` : ''}</small>` : ''}</h3>
${about ? `<p>${says(about)}</p>` : ''}${list(views, view)}
${use || avoid ? `<div class="words">${use ? `<div><h4>When to use it</h4><p>${says(use)}</p></div>` : ''}${avoid ? `<div><h4>When not to</h4><p>${says(avoid)}</p></div>` : ''}</div>` : ''}
${props.length ? `<h4>What can be set</h4><table>${list(props, (one) => `<tr><th scope="row">${says(one.label)}</th><td>${says(one.values && one.kind === 'choice' ? [one.first === null ? 'none' : null, ...one.values.map(calledValue)].filter(Boolean).join(', ') : (KIND[one.kind] ?? one.kind))}</td><td><small>${says(one.about)}</small></td></tr>`)}</table>` : ''}
${source.import ? `<h4>In code</h4><pre>${says(source.import)}</pre>` : ''}</section>`
}

// leafletOf is the whole page: parts are the components as they were drawn, fonts the rules of the typefaces, and words a line to
// show type with.
export function leafletOf(board, { parts, fonts = '', words }) {
  const tokens = tokensOf(board)
  const ids = new Map(parts.map(({ name }) => [name, `part-${name.toLowerCase().replace(/[^\w]+/g, '-')}`]))
  const isBoth = !!tokens.dark
  const count = (n, one) => `${n} ${n === 1 ? one : `${one}s`}`
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width, initial-scale=1" />
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:" />
<title>${says(board.title)}</title>
<style>${fonts.replace(/<\/(style)/gi, '<\\/$1')}${PAGE}</style>
</head>
<body>
<header>
<h1>${says(board.title)}</h1>
${board.data.about ? `<p>${says(board.data.about)}</p>` : ''}<p class="soft">${count(tokens.list.length, 'token')}, ${count(parts.length, 'component')}</p>
${isBoth ? '<fieldset class="looks"><legend class="soft">Show it</legend><label><input type="radio" name="look" id="as-it-is" checked /> as this device is</label><label><input type="radio" name="look" id="as-light" /> light</label><label><input type="radio" name="look" id="as-dark" /> dark</label></fieldset>' : ''}
${parts.length ? `<nav aria-label="Components"><ul>${list(parts, ({ name }) => `<li><a href="#${ids.get(name)}">${says(name)}</a></li>`)}</ul></nav>` : ''}
</header>
<main>
${tokens.list.length ? `<h2>Tokens</h2>${tokensPart(tokens, words)}` : ''}
${parts.length ? `<h2>Components</h2>${list(parts, (one) => partOf(board, one, ids.get(one.name)))}` : ''}
</main>
</body>
</html>
`
}
