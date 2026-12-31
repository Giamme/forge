// since.js: what is another on a page of a board than when it was taken from the app, in words for whoever changes the app: what
// is new and what is gone, what a text says, and how a thing looks. imported/ has the page as it came, and its CSS.
import * as css from './css.js'
import { kindOf, nameOf } from './edit.js'
import { sheetsFor } from './links.js'
import { attr, elements, isText, Page, texts, value, walk } from './markup.js'
import { clip } from './text.js'

const LONG = 60 // letters of one thing that is said
const SAID = /^(href|src|alt|placeholder|value|type|disabled|checked|aria-label|title|open|hidden|data-(?!(name|locked|shown|n|component|slot|icon)$).+)$/
const plain = (text) => String(text ?? '').replace(/\s+/g, ' ').trim()
const quoted = (text) => `“${clip(plain(text), LONG)}”`

const calledIn = (page, node) => {
  const [kind, name] = [kindOf(node), nameOf(page, node)]
  return name === kind || name === node.tag ? kind.toLowerCase() : isText(page.text, node) || /^(a|button|input|label)$/.test(node.tag) ? `${kind.toLowerCase()} ${quoted(name)}` : name
}
const thingsOf = (page) => new Map([...walk(page.body)].filter((node) => node.type === 'element' && (!node.svg || node.tag === 'svg') && node !== page.body).map((node) => [node.key, node]))

// turns lists how one thing says another value than it did: "padding 8px → 12px".
function turns(was, now) {
  return [...new Set([...was.keys(), ...now.keys()])].flatMap((name) => {
    const [a, b] = [was.get(name), now.get(name)]
    if (a === b) return []
    return [a === undefined ? `${name} ${clip(b, LONG)}` : b === undefined ? `no ${name} any more` : `${name} ${clip(a, LONG)} → ${clip(b, LONG)}`]
  })
}
const stylesOf = (node) => new Map(css.inline(value(node, 'style') ?? '').items.filter(({ kind }) => kind === 'decl').map((one) => [one.name, plain(one.value)]))
const saysOf = (node) => new Map(node.attrs.filter(({ name }) => SAID.test(name)).map((one) => [one.name, attr(node, one.name).bare ? 'on' : plain(one.value)]))

// onPage says what is another in the markup.
function onPage(was, text) {
  const before = Page.of(was)
  const after = before.follow(text)
  const [old, now] = [thingsOf(before), thingsOf(after)]
  const [come, gone] = [[...now.values()].filter(({ key }) => !old.has(key)), [...old.values()].filter(({ key }) => !now.has(key))]
  const tops = (list) => list.filter((node) => !list.includes(node.parent))
  const lines = { made: [], words: [], looks: [] }
  for (const node of tops(come)) lines.made.push(`new: ${calledIn(after, node)}${elements(node).length ? `, with ${quoted(texts(after.text, node))}` : ''}`)
  for (const node of tops(gone)) lines.made.push(`gone: ${calledIn(before, node)}`)
  for (const [key, node] of now) {
    const had = old.get(key)
    if (!had) continue
    const called = calledIn(after, node)
    const [a, b] = [[before, had], [after, node]].map(([page, one]) => (isText(page.text, one) ? plain(texts(page.text, one)) : null))
    if (a !== null && b !== null && a !== b) lines.words.push(`${quoted(a)} says ${quoted(b)}`)
    if (had.parent?.key !== node.parent?.key && old.has(node.parent?.key)) lines.made.push(`${called} stands in ${calledIn(after, node.parent)}`)
    const part = value(node, 'data-component')
    if (part && part !== value(had, 'data-component')) {
      lines.made.push(`${calledIn(before, had)} is the component ${part}`)
      continue
    }
    const looks = turns(stylesOf(had), stylesOf(node))
    const [worn, wears] = [had, node].map((one) => new Set(plain(value(one, 'class')).split(' ').filter(Boolean)))
    const classes = [...[...wears].filter((name) => !worn.has(name)).map((name) => `+${name}`), ...[...worn].filter((name) => !wears.has(name)).map((name) => `-${name}`)]
    const all = [...looks, ...(classes.length ? [`class ${classes.join(' ')}`] : []), ...turns(saysOf(had), saysOf(node))]
    if (all.length) lines.looks.push(`${called}: ${all.join(', ')}`)
  }
  return lines
}

// rulesIn are the rules of some stylesheets by what they are for and when, each with what holds of it in the end.
function rulesIn(sheets) {
  const rules = new Map()
  for (const text of sheets) {
    for (const item of css.walk(css.parse(text).items)) {
      if (item.kind !== 'rule') continue
      const when = []
      for (let up = item.parent; up; up = up.parent) if (up.kind === 'at' && up.name !== 'layer') when.unshift(`@${up.name} ${up.prelude}`)
      const name = plain([item.selector, ...when].join(' '))
      const says = rules.get(name) ?? new Map()
      // An address is another one from another file, and says the same.
      for (const one of item.items) if (one.kind === 'decl' && !/url\(/.test(one.value)) says.set(one.name, plain(one.value))
      rules.set(name, says)
    }
  }
  return rules
}

// inRules says what is another in the rules that a page had, and which it has got of its own. A sheet has those of other pages too:
// what this one did not have there is no change of it, and neither is a custom property, for a page came with those alone that it
// uses.
function inRules(was, now, own) {
  const [before, after, mine] = [was, now, own].map(rulesIn)
  const list = []
  for (const [name, says] of after) {
    const had = before.get(name)
    const kept = new Map([...says].filter(([one]) => mine.get(name)?.has(one) || had?.has(one) || (had && !one.startsWith('--'))))
    const all = turns(new Map([...(had ?? [])].filter(([one]) => kept.has(one))), kept)
    if (all.length) list.push(/^(:root|html)$/.test(name) ? all.join(', ') : `${name} { ${all.join('; ')} }`)
  }
  return list
}

// sinceOf says what is another on a page now than when it came, was being {html, css} as they were: a list of lines, the most telling
// first, none where all is as it was.
export function sinceOf(board, file, was) {
  const { made, words, looks } = onPage(was.html, board.text(file) ?? '')
  const sheets = sheetsFor(board, file)
  const own = sheets.filter(({ path }) => path === null).map(({ text }) => text)
  const theirs = Page.of(was.html)
  const had = [...walk(theirs.root)].filter((node) => node.type === 'element' && node.tag === 'style' && !node.svg).map((node) => theirs.text.slice(node.open, node.close))
  return [...words, ...made, ...looks, ...(was.css === null && !had.length ? inRules([], own, own) : inRules([was.css ?? '', ...had], sheets.map(({ text }) => text), own))]
}

// cameAs is a page of a board as it was taken from the app, {html, css, path}, path being its file: null for one that nobody took.
export async function cameAs(board, file, id) {
  const read = (path) => Promise.resolve(board.readAside(path)).catch(() => null)
  const about = await read('imported/about.json')
  let base = null
  try {
    base = JSON.parse(about ?? '{}').pages?.[file]?.base
  } catch {
    // Written by somebody else, it may be no JSON: the names of the pages say it as well.
  }
  for (const name of new Set([base, id, file.slice(file.lastIndexOf('/') + 1).replace(/\.html$/, '')].filter((one) => typeof one === 'string' && one))) {
    const html = await read(`imported/${name}.html`)
    if (html !== null) return { html, css: await read(`imported/${name}.css`), path: `imported/${name}.html` }
  }
  return null
}
