// restyle.js: what became of the rules of a screen in its app, in the sheets of the board as they are now. base are the rules that
// the page came with, theirs those that it has in the app by now. A rule is looked for where it stands by now: in a sheet that
// the page links, among the tokens, or, where a component was made of what it dressed, among the rules of that.
import { cssOf, declText, inOrder, ruleOf, rulesIn, signOf } from './blend.js'
import { compare, readTokens, takeIn } from './bringing.js'
import * as css from './css.js'
import { sheetsFor } from './links.js'
import { Page, setAttr, walk } from './markup.js'
import { found, isFound } from './capture.js'
import { putRules } from './sheeting.js'
import { tokensIn } from './tokens.js'

const flat = (text) => text.replace(/\s+/g, ' ').trim()
const wordsOf = (decls) => flat(decls.map(({ value, important }) => `${value}${important ? ' !important' : ''}`).join('; '))
const saysOf = (rule, name) => {
  const some = rule.decls.filter((decl) => decl.name === name)
  return some.length ? wordsOf(some) : null
}
const isToken = (rule, name) => name.startsWith('--') && rule.selectors.every((one) => /^(:root|html|\.[\w-]+|\[data-[^\]]+\]|:root[.[][^\s]+)$/.test(one)) && !/^--(tw|un|lightningcss)-/.test(name)
const isOver = (a, b) => a.wraps.map(flat).join('{') === b.wraps.map(flat).join('{') && a.selectors.some((one) => b.selectors.map(flat).includes(flat(one)))

// ---- what the app changed

// restyled lists what is another in theirs: {id, rule, name, from, to} for what a rule says of one thing, null for nothing, and
// {id, rule, after, isMore} for a rule that is new, after the one before it there. isDressing(rule) says that something on the
// page of today would be dressed by a rule that is gone: what is there for nothing any more may stay.
export function restyled(base, theirs, isDressing) {
  const list = []
  const near = (a, b) => (a.kind !== b.kind ? 0 : a.kind === 'at' ? (flat(a.text) === flat(b.text) ? 4 : a.name === b.name && a.prelude === b.prelude && a.name !== 'font-face' ? 1 : 0) : signOf(a) === signOf(b) ? (flat(a.decls.map(declText).join()) === flat(b.decls.map(declText).join()) ? 4 : 3) : isOver(a, b) ? 1 : 0)
  let last = null
  for (const [a, b] of inOrder(base, theirs, near)) {
    if (!a) list.push({ id: `css + ${signOf(b)}`, rule: b, after: last, isMore: true })
    else if (!b) {
      if (a.kind === 'rule' && isDressing(a)) for (const name of new Set(a.decls.map((decl) => decl.name))) list.push({ id: `css ${signOf(a)} ${name}`, rule: a, name, from: saysOf(a, name), to: null })
    } else if (a.kind === 'at') {
      if (flat(a.text) !== flat(b.text)) list.push({ id: `css ${a.name} ${a.prelude}`, rule: a, to: b.text, isBlock: true })
    } else
      for (const name of new Set([...a.decls, ...b.decls].map((decl) => decl.name))) {
        const [from, to] = [a, b].map((rule) => saysOf(rule, name))
        if (from !== to) list.push({ id: `css ${signOf(a)} ${name}`, rule: a, name, from, to })
      }
    if (b) last = b
  }
  return list
}

// ---- in the sheets as they are

// sheetsOf are the sheets that dress a page now: {path, node, rules}, node the <style> of one of its own.
const sheetsOf = (draft, file) => sheetsFor(draft, file).map(({ path, node, text }) => ({ path, node: path ? null : node, text, rules: rulesIn(text) }))
const editor = (draft, file, sheet) => draft.sheet(sheet.path ?? file, sheet.node)

// seen is a page as a document, to ask which rules are for a thing on it: {doc, elOf(key)}.
function seen(page) {
  const all = [...walk(page.root)].filter((node) => node.type === 'element')
  const doc = new DOMParser().parseFromString(css.apply(page.text, all.flatMap((node) => (node.svg && node.tag !== 'svg' ? [] : setAttr(page.text, node, 'data-forge-n', node.key)))), 'text/html')
  return { doc, elOf: (key) => doc.querySelector(`[data-forge-n="${key}"]`) }
}
export const documentOf = (page) => seen(Page.of(page.text ?? page))

// say has the sheet of the tokens say some more, each in the light, the dark or the mode that its rule is for.
const say = (draft, path, rules) => takeIn(draft, compare(tokensIn(draft), readTokens([{ name: 'tokens.css', text: cssOf(rules) }]).tokens), path)

function write(draft, file, sheet, rule, name, to) {
  const { text, edit } = editor(draft, file, sheet)
  const now = rulesIn(text)[sheet.rules.indexOf(rule)].item
  if (to === null) return edit(now.items.filter(({ kind }) => kind === 'decl').every((decl) => decl.name === name) ? css.dropBlock(text, now) : css.dropDecl(text, now, name))
  const important = /\s*!important$/.test(to)
  return edit(css.setDecl(text, now, name, to.split('; ').at(-1).replace(/\s*!important$/, ''), { important }))
}

// restyle takes such changes over for a page. pairs leads from the things of the page as it came (base, a document's page) to
// those on the board; swaps are the classes that things in copies of components have others for by now (remark.js), tokens is
// the sheet that new tokens go to, and decide is as there. It answers how many were made.
export function restyle(draft, file, changes, { base, pairs, swaps = [], theirs = [], had = [], tokens, decide }) {
  let n = 0
  const was = seen(base)
  const nodes = new Map([...walk(base.root)].filter(({ type }) => type === 'element').map((node) => [node.key, node]))
  // byThing finds the rules that say something of the things that a rule was for, wherever these stand by now.
  const byThing = (keys, wraps, name, from) => {
    const now = seen(draft.page(file))
    const els = keys.map((key) => now.elOf(key)).filter(Boolean)
    if (!els.length) return []
    return sheetsOf(draft, file).flatMap((sheet) => sheet.rules.filter((rule) => rule.kind === 'rule' && rule.wraps.map(flat).join('{') === wraps.map(flat).join('{') && saysOf(rule, name) === from && els.every((el) => rule.selectors.some((one) => isFound(el, one)))).map((rule) => ({ sheet, rule })))
  }
  const put = (id, rule, name, from, to, hits, isSure = false) => {
    const own = hits.map((hit) => ({ ...hit, own: saysOf(hit.rule, name) }))
    if (own.some((hit) => hit.own === to) && to !== null) return
    const hit = own.find((one) => one.own === from) ?? (isSure ? null : own.at(-1))
    if (!hit || (hit.own === null && to === null)) return
    if (hit.own !== from && !decide({ id, kind: 'look', name, file, key: keysOf(rule)[0] ?? null, called: rule.selectors.join(', '), mine: hit.own, theirs: to })) return
    write(draft, file, hit.sheet, hit.rule, name, to)
    n++
  }
  const keysOf = (rule) => rule.selectors.flatMap((one) => found(was.doc, one)).map((el) => pairs.get(nodes.get(el.getAttribute('data-forge-n')))?.key).filter(Boolean)

  const fresh = []
  for (const change of changes) {
    const { rule, name, from, to } = change
    if (change.isMore) {
      fresh.push(change)
      continue
    }
    const all = sheetsOf(draft, file)
    if (change.isBlock) {
      for (const sheet of all) {
        const own = sheet.rules.find((one) => one.kind === 'at' && one.name === rule.name && one.prelude === rule.prelude)
        if (!own || flat(own.text) === flat(to)) continue
        if (flat(own.text) !== flat(rule.text) && !decide({ id: change.id, kind: 'look', name: `@${rule.name}`, file, key: null, called: rule.prelude, mine: flat(own.text), theirs: flat(to) })) continue
        editor(draft, file, sheet).edit([{ start: own.item.start, end: own.item.end, text: to }])
        n++
      }
      continue
    }
    const hits = all.flatMap((sheet) => sheet.rules.filter((one) => one.kind === 'rule' && isOver(rule, one)).map((one) => ({ sheet, rule: one })))
    const saying = hits.filter((hit) => saysOf(hit.rule, name) !== null)
    if (from === null && isToken(rule, name) && !saying.length) {
      say(draft, tokens, [ruleOf(rule.selectors, [{ name, value: to.replace(/\s*!important$/, ''), important: false }], rule.wraps)])
      n++
    } else if (saying.length || (from === null && hits.length)) put(change.id, rule, name, from, to, saying.length ? saying : hits)
    else if (from !== null) put(change.id, rule, name, from, to, byThing(keysOf(rule), rule.wraps, name, from), true)
  }
  // A component says itself how its parts look: where these wear other classes, it says what those say.
  for (const { key, from, to } of swaps) {
    const looksOf = (rules, names) => {
      const says = new Map()
      for (const rule of rules) if (rule.kind === 'rule' && rule.selectors.some((one) => names.some((name) => found(new DOMParser().parseFromString(`<i class="${name.replace(/"/g, '&quot;')}"></i>`, 'text/html'), one).length))) for (const decl of rule.decls) says.set(`${rule.wraps.join('{')}\n${decl.name}`, { wraps: rule.wraps, name: decl.name, to: saysOf(rule, decl.name) })
      return says
    }
    const [before, after] = [looksOf(had, from.filter((one) => !to.includes(one))), looksOf(theirs, to.filter((one) => !from.includes(one)))]
    for (const [id, one] of before) {
      const next = after.get(id)
      if (next && next.to !== one.to) put(`css ${key} ${id}`, { selectors: [], wraps: one.wraps }, one.name, one.to, next.to, byThing([key], one.wraps, one.name, one.to), true)
    }
  }
  n += added(draft, file, fresh, tokens)
  return n
}

// added puts rules that are new where the ones before them stand: that decides which of two wins.
function added(draft, file, fresh, tokens) {
  let n = 0
  for (const { rule, after } of fresh) {
    const all = sheetsOf(draft, file).filter(({ path }) => path !== null || true)
    if (all.some((sheet) => sheet.rules.some((one) => signOf(one) === signOf(rule)))) continue
    n++
    if (rule.kind === 'rule' && rule.decls.every((decl) => isToken(rule, decl.name))) {
      say(draft, tokens, [rule])
      continue
    }
    const isAt = (sheet) => after && sheet.rules.some((one) => signOf(one) === signOf(after))
    const home = all.find((sheet) => sheet.path !== tokens && isAt(sheet)) ?? all.findLast(({ path }) => path?.startsWith('styles/')) ?? all.findLast(({ path }) => path && path !== tokens) ?? all.at(-1)
    if (!home) continue
    const { text, edit } = editor(draft, file, home)
    const list = home.rules
    const i = after ? list.findLastIndex((one) => signOf(one) === signOf(after)) : list.length - 1
    const next = putRules(text, [...list.slice(0, i + 1), { ...rule, item: null }, ...list.slice(i + 1)])
    edit([{ start: 0, end: text.length, text: next }])
  }
  return n
}
