// colors.js: the colours of a frame, of a box with all that is in it, or of several things: which ones they say, as tokens or
// written out, and another one in the place of one, wherever they say it and nowhere else.
import { setAttribute } from './edit.js'
import { value, walk } from './markup.js'
import { alikeOf, inForm, seenBy, shadeOf } from './shade.js'
import { ownIn, pageSays, rulesOf, said, setStyle } from './style.js'
import { isColour, paints } from './tokens.js'

const LINES = ['top', 'right', 'bottom', 'left'].map((side) => `border-${side}`)
const NAMES = ['color', 'background-color', 'background-image', ...LINES.map((line) => `${line}-color`), 'text-decoration-color', 'box-shadow', 'text-shadow', 'fill', 'stroke']
const DRAWN = ['fill', 'stroke', 'stop-color'] // what the tag of a part of a drawing says

// eachIn gives a value with what change makes of every colour in it. What is no colour of its own stays: an address, and the
// words transparent and currentcolor. A token of bare numbers is one with the function that it stands in: hsl(var(--ink) / 0.5).
const BARE = String.raw`\b(?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\(\s*var\(\s*(--[\w-]+)\s*\)\s*(?:[/,]\s*([\d.]+%?)\s*)?\)`
const PART = new RegExp(String.raw`url\((?:"[^"]*"|'[^']*'|[^)]*)\)|${BARE}|var\(\s*(--[\w-]+)\s*(?:,[^()]*)?\)|#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\([^()]*\)|\b(?:hwb|lab|lch|oklab|oklch|color)\([^()]*\)|(?<![\w.#-])[a-z]+(?![\w(.-])`, 'gi')
const eachIn = (text, isToken, change) =>
  text.replace(PART, (part, bare, more, token) => {
    const name = bare ?? token
    return (name ? isToken(name) : !/^(url\(|transparent$|currentcolor$)/i.test(part) && isColour(part)) ? change(part, more) : part
  })

// plain is a colour in the one way it is listed: #FFF, #ffffff and white are one, and so is a token with what stands in for it.
function plain(part) {
  const bare = /^(\w+)\(\s*var\(\s*(--[\w-]+)/.exec(part)
  if (bare) return `${bare[1].toLowerCase().replace(/a$/, '')}(var(${bare[2]}))`
  const token = /^var\(\s*(--[\w-]+)/.exec(part)?.[1]
  if (token) return `var(${token})`
  // In its own words, but for a hex or a name, which has one that is as good.
  return /\(/.test(part) || !shadeOf(part) ? part.toLowerCase() : alikeOf(part)
}
// alike says that two of them are one colour, in whichever words.
const alike = (part) => (/var\(/.test(part) ? plain(part) : alikeOf(part))

// colorsIn lists the colours of some elements and of all that is in them, the most used first: {value, keys, uses}. Of several
// rules the one that wins counts. A colour that the elements have from the box around them is among them, too.
export function colorsIn(view, tops, tokens) {
  const { page } = view
  const known = new Set(tokens.list.filter(({ kind }) => kind === 'color').map(({ name }) => name))
  const isToken = (name) => known.has(name)
  const isPicture = (text) => paints(tokens, text)
  const found = new Map()
  const within = new Map() // a rule -> how many of these elements it finds
  const rules = new Map(tops.flatMap((key) => [...walk(page.node(key))]).flatMap((node) => (node.type === 'element' && view.el(node.key) ? [[node.key, rulesOf(view, node.key)]] : [])))
  const add = (text, use) =>
    eachIn(text, isToken, (part) => {
      const is = alike(part)
      if (!found.has(is)) found.set(is, { value: plain(part), uses: [] })
      const one = found.get(is)
      // In several ways of saying it, it is listed in the one that all know.
      if (one.value !== plain(part)) one.value = is
      one.uses.push({ ...use, says: text })
      return part
    })
  for (const [key, all] of rules) {
    const style = view.style(key)
    for (const { rule } of all) within.set(rule, (within.get(rule) ?? 0) + 1)
    for (const name of NAMES) {
      const line = LINES.find((one) => name === `${one}-color`)
      if (line && !hasLine(style, line)) continue
      const has = said(all, name, isPicture)
      if (has) add(has.value, { key, name, ...has })
    }
    const node = page.node(key)
    if (node.svg) for (const name of DRAWN) if (value(node, name) && !said(all, name)) add(value(node, name), { key, name, isDrawn: true })
  }
  for (const key of tops) {
    const from = !said(rules.get(key) ?? [], 'color') && writes(view, rules, page.node(key)) && handed(view, key)
    if (from) add(from, { key, name: 'color' })
  }
  return [...found]
    .map(([is, { value: shown, uses }]) => ({ value: shown, is, uses, keys: [...new Set(uses.map(({ key }) => key))], view, rules, within, isToken }))
    .sort((a, b) => b.keys.length - a.keys.length)
}

const hasLine = (style, line) => {
  const [width, kind] = ['Width', 'Style'].map((part) => style?.[`${line.replace(/-(\w)/, (_, letter) => letter.toUpperCase())}${part}`])
  return parseFloat(width) > 0 && kind !== 'none'
}

// handed is the colour of its words that an element has from what it stands in.
function handed(view, key) {
  for (let up = view.page.node(key).parent; up?.type === 'element'; up = up.parent) {
    const has = said(rulesOf(view, up.key), 'color')
    if (has && has.value !== 'inherit') return has.value
  }
  return null
}

// writes says that there are words in an element that take its colour.
function writes(view, rules, node) {
  const color = view.style(node.key)?.color
  const go = (one) => one.children.some((child) => (child.type === 'text' ? /\S/.test(view.page.text.slice(child.start, child.end)) : child.type === 'element' && rules.has(child.key) && !said(rules.get(child.key), 'color') && view.style(child.key)?.color === color && go(child)))
  return go(node)
}

// recolor has another colour stand wherever one of colorsIn's is said. A rule that finds nothing else on its page says it
// itself; where one is shared with others, the elements do. A colour picked by eye is said in the form that was there.
export function recolor(draft, { is, uses, view, rules, within, isToken }, to) {
  const other = (text) => eachIn(text, isToken, (part, more) => (alike(part) !== is ? part : more ? seenBy(to, more.endsWith('%') ? parseFloat(more) / 100 : Number(more)) : inForm(to, part)))
  const done = new Set()
  const alone = new Map()
  for (const { key, name, says, entry, decl, isDrawn } of uses) {
    if (isDrawn) setAttribute(draft, view.file, key, name, other(says))
    else if (entry && !entry.inline && within.get(entry.rule) === entry.count && ownIn(view, view.el(key))(entry.sheet, entry.selector)) {
      if (!done.has(decl)) setStyle(draft, view, key, { [decl.name]: other(pageSays(entry, decl.value)) }, entry, rules.get(key))
      done.add(decl)
    } else alone.set(key, { ...alone.get(key), [name]: other(says) })
  }
  for (const [key, values] of alone) setStyle(draft, view, key, values, null, rules.get(key))
}
