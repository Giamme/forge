// carry.js: elements that go from one page to another, by a drag, a copy or a paste, with the rules of their
// own page that dress them: a class means nothing where nobody says what it looks like.
import * as css from './css.js'
import { does, inOrder } from './edit.js'
import { insert, outer, Page, walk } from './markup.js'
import { addRule, onElement, rulesOf, said, selectorOf } from './style.js'

const wrapsOf = (rule) => {
  const wraps = []
  for (let up = rule.parent; up; up = up.parent) if (up.kind === 'at') wraps.unshift(`@${up.name} ${up.prelude}`)
  return wraps
}

// pack takes elements of a drawn page: html as its file has them; dressed, with what their page's rules say
// of them only where they stand written on them; and rules, those that hold for them anywhere.
export function pack(view, keys) {
  const { page, file, board } = view
  const nodes = inOrder(page, keys)
  const html = nodes.map((node) => outer(page.text, node)).join('\n')
  const alone = document.createElement('div')
  alone.append(...nodes.map((node) => view.el(node.key)?.cloneNode(true) ?? ''))
  const holds = (selector) => css.split(selector).some((part) => find(alone, part))
  const rules = new Map() // a rule -> what to carry of it
  let copy = Page.of(html)
  const draft = { page: () => copy, edit: (_file, edits) => void (copy = copy.edit(edits)) }
  const copies = [...walk(copy.root)].filter((n) => n.type === 'element').map((n) => n.key)
  const all = nodes.flatMap((node) => [node, ...walk(node)].filter((n) => n.type === 'element' && !n.svg))
  const plain = nodes.flatMap((node) => [node, ...walk(node)].filter((n) => n.type === 'element'))
  for (const node of new Set(all)) {
    const own = rulesOf(view, node.key)
    const words = {}
    for (const entry of own) {
      if (entry.inline) continue
      const selector = selectorOf(entry.rule)
      if (holds(selector)) {
        if (!rules.has(entry.rule)) rules.set(entry.rule, { path: entry.sheet.path, n: entry.n, order: entry.order, selector, wraps: wrapsOf(entry.rule), decls: entry.rule.items.filter((d) => d.kind === 'decl').map((d) => [d.name, `${d.value}${d.important ? ' !important' : ''}`]) })
      } else if (!entry.sheet.path && !entry.state && !wrapsOf(entry.rule).length) {
        for (const decl of entry.rule.items) if (decl.kind === 'decl' && said(own, decl.name)?.entry === entry) words[decl.name] = decl.value
      }
    }
    if (Object.keys(words).length) onElement(draft, file, copies[plain.indexOf(node)], words)
  }
  const list = [...rules.values()].sort((a, b) => a.order - b.order || a.n - b.n).map(({ path, selector, wraps, decls }) => ({ path, selector, wraps, decls }))
  return { board: board.name, file, html, dressed: copy.text, rules: list }
}

function find(root, selector) {
  try {
    return root.querySelector(css.scopedSelector(selector))
  } catch {
    return null
  }
}

// unpack puts what was packed into an element, before its child number index, and answers the new elements'
// keys. The page takes the rules it does not have yet; one it has under the same name stays as it is.
export function unpack(draft, file, parentKey, index, packed) {
  const page = draft.page(file)
  const same = packed.file === file && packed.board === draft.board.name
  const keys = does(draft, file, insert(page.text, page.node(parentKey) ?? page.body, index, same ? packed.html : packed.dressed))
  if (same) return keys
  const links = [...walk(page.root)].filter((n) => n.tag === 'link').map((n) => n.attrs.find((a) => a.name === 'href')?.value?.replace(/^(\.\.?\/)+/, ''))
  const has = new Set()
  for (const node of walk(page.root)) {
    if (node.tag !== 'style') continue
    for (const rule of css.walk(css.parse(page.text.slice(node.open, node.close)).items)) if (rule.kind === 'rule') has.add([...wrapsOf(rule), selectorOf(rule)].join(' '))
  }
  for (const { path, selector, wraps, decls } of packed.rules) {
    if ((path && packed.board === draft.board.name && links.includes(path)) || has.has([...wraps, selector].join(' '))) continue
    addRule(draft, file, selector, Object.fromEntries(decls), null, wraps)
  }
  return keys
}
