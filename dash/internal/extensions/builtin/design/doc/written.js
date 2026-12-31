// written.js: a page of a board, or elements of one, as a component of a project: React's JSX with a CSS module, or a Vue file of its
// own. The copies of what the project's code has already are named and not written out (incode.js), icons go by their names, links by
// the routes of their frames, and rows that are built alike become a list. What a framework writes is said in frameworks.js; here is
// what the page has, as a tree of elements {is: 'el', tag, attrs, kids}, texts {is: 'text'} and lists {is: 'list'}.
import { inCss, LOADS } from './addresses.js'
import { isShared, SHARED, slug } from './board.js'
import { besideOf } from './copy.js'
import * as css from './css.js'
import { differencesOf } from './differs.js'
import { inOrder, isRoot, nameOf, within } from './edit.js'
import { FRAMEWORKS } from './frameworks.js'
import { codeOf, innerOf, lineOf, pascal, propFor } from './incode.js'
import { attr, classes, decode, elements, inside, value } from './markup.js'
import { propertiesOf, saidOf } from './properties.js'
import { freeName, Lists } from './rows.js'
import { slotsOf } from './slots.js'
import { nameFor } from './utility.js'
import { cssFor } from './writtencss.js'

const LEFT_OUT = /^(script|style|link|meta|base|template|noscript|head)$/
// What an attribute may be called for a framework to take it as one: `on` words run something, and the others are its own.
const PLAIN_NAME = /^(?!on|v-)[a-z_][\w-]*(:[\w-]+)?$/i
const OF_DESIGN = /^data-(component|slot|name|icon|lucide|locked|shown|n)$/
const KEPT = new Set(['data-href', 'data-action'])
const ICONS = { react: 'lucide-react', vue: 'lucide-vue-next' }

const isLeftOut = ({ tag, svg }) => LEFT_OUT.test(tag) || (tag === 'title' && !svg)
const isFlowing = (display) => /^(inline|ruby|contents)/.test(display)
const lineOfWords = (text) => text.replace(/[ \t\r\n\f]+/g, ' ')

// routeOf is where a project has the page of a frame: where it was taken from, else a route by the name of its file, / for the one
// that the board begins with.
export function routeOf(board, frame) {
  const { source } = frame
  const route = source?.route ?? source?.url?.replace(/^[a-z]+:\/\/[^/?#]*/i, '')
  if (route) return route.startsWith('/') ? route : `/${route}`
  return frame === board.start ? '/' : `/${slug(frame.file.replace(/^.*\//, '').replace(/\.html$/, ''))}`
}

// Writer reads some elements of a drawn page for one framework.
class Writer {
  constructor(view, keys, as) {
    const { board, file, page } = view
    Object.assign(this, { view, board, file, page, as, imports: [], notes: [], pictures: new Map(), madeUp: new Set() })
    this.isFrame = !keys?.length
    this.nodes = this.isFrame ? elements(page.body).filter((node) => !isLeftOut(node)) : inOrder(page, keys)
    const frame = board.frames.find((one) => one.file === file)
    this.name = pascal(this.isFrame ? (frame?.title ?? '') : nameOf(page, this.nodes[0])).slice(0, 40) || (this.isFrame ? 'Page' : 'Part')
    this.coded = new Map() // a copy of what the code has -> {code, beside, extra: its own classes}
    this.theirs = new Set() // such a copy, and what it is made of
    this.nodes.forEach((node) => this.look(node))
    const taken = new Set([...this.coded.values()].map(({ code }) => code.name))
    this.taken = taken
    if (taken.has(this.name)) this.name = freeName(`${this.name}View`, (name) => taken.has(name))
    taken.add(this.name)
    this.css = cssFor(view, this.nodes, { called: this.name.replace(/(?<=[a-z\d])(?=[A-Z])/g, '-'), isFrame: this.isFrame, isTheirs: (node) => this.theirs.has(node), extras: new Map([...this.coded].map(([node, { extra }]) => [node, extra])), lead: this.lead })
  }

  // look finds the copies whose component stands in the code.
  look(node) {
    const name = value(node, 'data-component')
    const code = name === null || isRoot(this.page, node) ? null : codeOf(this.board, name)
    const beside = code && besideOf(this.board, this.file, node.key)
    if (!beside) return elements(node).forEach((kid) => this.look(kid))
    const slots = [...slotsOf(node).values()]
    const take = (one) => {
      this.theirs.add(one)
      for (const kid of elements(one)) slots.includes(one) ? this.look(kid) : take(kid)
    }
    take(node)
    const known = new Set(classes(beside.one.node))
    this.coded.set(node, { name, code, beside, extra: classes(node).filter((one) => !known.has(one)) })
  }

  // ---- what is imported

  importing(one) {
    if (!this.imports.some((other) => other.from === one.from && other.name === one.name)) this.imports.push(one)
    return one.tag ?? one.name
  }

  icon(word) {
    const out = pascal(word)
    const from = ICONS[this.as]
    const had = this.imports.find((one) => one.from === from && one.out === out)
    if (had) return had.name
    const name = !this.taken.has(out) && !(out in globalThis) ? out : freeName(`${out}Icon`, (one) => this.taken.has(one))
    this.taken.add(name)
    return this.importing({ how: 'named', name, out, from })
  }

  // ---- addresses

  // lead gives an address as the project has it: a page by its route, and a file of the board where a project serves its own.
  lead = (address) => {
    const path = within(this.file, address)
    if (path === null) return address
    const more = /[?#].*$/.exec(address)?.[0] ?? ''
    const frame = this.board.frames.find((one) => one.file === path)
    if (frame) return `${routeOf(this.board, frame)}${more}`
    if (/\.html$/.test(path)) return address
    const to = `/${(isShared(path) ? path.slice(SHARED.length) : path).split('/').map(encodeURIComponent).join('/')}`
    this.pictures.set(to, isShared(path) ? `design/system/${path.slice(SHARED.length)}` : `${this.board.place}/${path}`)
    return `${to}${more}`
  }

  // ---- elements

  displayOf = (node) => (this.view.el(node.key) ? getComputedStyle(this.view.el(node.key)).display : 'block')

  // kidsOf gives what stands in an element, with the spaces that a reader sees and no others.
  kidsOf(node, kids = node.children, isWhole = true) {
    const { text } = this.page
    const isBox = isWhole && !isFlowing(this.displayOf(node))
    const isLaid = isWhole && /flex|grid|^table/.test(this.displayOf(node))
    const list = []
    for (const kid of kids) {
      if (kid.type === 'text' && !kid.raw) {
        const said = lineOfWords(decode(text.slice(kid.start, kid.end)))
        if (list.at(-1)?.is === 'text') list.at(-1).text = lineOfWords(list.at(-1).text + said)
        else list.push({ is: 'text', text: said })
      } else if (kid.type === 'element' && !isLeftOut(kid)) list.push(this.elementOf(kid))
    }
    const ends = (i, isEdgeOpen) => (list[i] ? !list[i].flows : !isEdgeOpen)
    return list.flatMap((one, i) => {
      if (one.is !== 'text') return [one]
      let said = one.text
      if (isLaid || ends(i - 1, i === 0 && !isBox)) said = said.replace(/^ /, '')
      if (isLaid || ends(i + 1, i === list.length - 1 && !isBox)) said = said.replace(/ $/, '')
      return said ? [{ ...one, text: said, flows: true }] : []
    })
  }

  elementOf(node) {
    const flows = isFlowing(this.displayOf(node))
    if (this.coded.has(node)) return { ...this.copyOf(node), flows }
    const icon = node.tag === 'svg' ? value(node, 'data-icon') || value(node, 'data-lucide') : null
    if (icon && pascal(icon)) return { is: 'el', tag: this.icon(icon), isCode: true, isIcon: true, attrs: this.ofIcon(node), kids: [], flows }
    if (node.tag.includes('-') && !node.svg) this.madeUp.add(node.tag) // an element of the app's own
    const el = this.view.el(node.key)
    const called = value(node, 'data-name') ?? nameFor(this.view, classes(node))
    const one = { is: 'el', tag: node.svg && el ? el.tagName : node.tag, svg: node.svg, called, attrs: this.attrsOf(node, el), flows }
    if (node.tag === 'textarea') {
      const said = this.exact(node)[0]?.text
      return { ...one, kids: [], attrs: [...one.attrs, ...(said ? [{ name: this.as === 'react' ? 'defaultValue' : 'value', value: said, isProp: true }] : [])] }
    }
    if (this.isExact(node)) return { ...one, isExact: true, kids: this.exact(node) }
    const kids = this.kidsOf(node)
    if (node.tag === 'select' && this.as === 'react') return { ...one, attrs: [...one.attrs, ...chosenIn(kids, value(node, 'multiple') !== null)], kids }
    return { ...one, kids: node.tag === 'table' ? inBody(kids) : kids }
  }

  // isExact says that every space in an element counts, and each new line.
  isExact(node) {
    for (let up = node; up?.type === 'element'; up = up.parent) if (up.tag === 'pre') return true
    const el = this.view.el(node.key)
    return !!el && /^(pre|break-spaces)/.test(getComputedStyle(el).whiteSpace)
  }

  exact(node) {
    const first = node.children[0]
    return node.children.flatMap((kid) => {
      if (kid.type === 'element') return [this.elementOf(kid)]
      if (kid.type !== 'text') return []
      const said = decode(this.page.text.slice(kid.start, kid.end)).replace(/\r\n?/g, '\n')
      // A browser takes the new line away that a <pre> begins with.
      return [{ is: 'text', isExact: true, text: kid === first && /^(pre|textarea)$/.test(node.tag) ? said.replace(/^\n/, '') : said, flows: true }]
    })
  }

  classesOf(node, names = classes(node)) {
    const given = this.css.given.get(node.key)
    const list = [...(this.css.root && !this.isFrame && this.nodes.includes(node) ? [this.css.root] : []), ...names, ...(given ? [given] : [])]
    return list.length ? [{ name: 'class', value: { is: 'class', list: [...new Set(list)] } }] : []
  }

  styleOf(text) {
    const decls = css.inline(text).items.filter((item) => item.kind === 'decl')
    return decls.length ? [{ name: 'style', value: { is: 'style', decls: decls.map((decl) => [decl.name, inCss(decl.value, this.lead), !!decl.important]) } }] : []
  }

  attrsOf(node, el) {
    const svgNames = node.svg && el ? new Map(el.getAttributeNames().map((name) => [name.toLowerCase(), name])) : new Map()
    const rest = node.attrs.filter(({ name }) => !/^(class|style)$/.test(name)).flatMap((one) => {
      const { name } = one
      // A page that was taken from an app says there where it led, off the board.
      if (KEPT.has(name)) return []
      const kept = one.value === '#' && value(node, `data-${name}`)
      if (kept) return [{ name, value: kept }]
      if (!PLAIN_NAME.test(name) || /^xmlns/.test(name) || (OF_DESIGN.test(name) && !this.css.asked.has(name))) return []
      return [{ name: name === 'xlink:href' ? 'href' : (svgNames.get(name) ?? name), value: one.bare ? true : this.valued(node, name, one.value) }]
    })
    return [...this.classesOf(node), ...rest, ...this.styleOf(value(node, 'style') ?? '')]
  }

  valued(node, name, said) {
    if (name === 'srcset') return said.replace(/(^|,\s+)([^\s,]+)/g, (_, before, address) => before + this.lead(address))
    if (LOADS[name]?.test(node.tag) || (name === 'href' && node.tag === 'a') || /^(form)?action$/.test(name)) return this.lead(said)
    return said
  }

  // ofIcon is what an icon says that its library does not.
  ofIcon(node) {
    const size = value(node, 'width')
    const usual = { width: '24', height: '24', fill: 'none', stroke: 'currentColor', 'stroke-width': '2', 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', role: null }
    const isSquare = /^\d+$/.test(size ?? '') && size === value(node, 'height') && size !== '24'
    const own = this.attrsOf(node, null).filter(({ name, value: said }) => name !== 'viewbox' && usual[name] !== said && !(isSquare && /^(width|height)$/.test(name)))
    return isSquare ? [...own, { name: 'size', value: Number(size), isProp: true }] : own
  }

  // ---- a copy of what the code has

  copyOf(node) {
    const { name, code, beside, extra } = this.coded.get(node)
    this.importing(code)
    const { one, its } = beside
    const properties = propertiesOf(this.board, name).filter(({ isGone }) => !isGone)
    const inner = innerOf(properties)
    const attrs = []
    let kids = []
    for (const property of properties) {
      const said = saidOf(beside, property)
      if (!said) continue
      if (property === inner) kids = this.saidIn(beside, property, said)
      else {
        const own = this.propOf(property, said, beside)
        if (own !== null) attrs.push({ name: propFor(property), value: own, isProp: true, slot: property.slot })
      }
    }
    const covered = new Set(properties.filter(({ isVariant, attribute, node: its }) => attribute && (isVariant || its === one.node)).map(({ attribute }) => attribute))
    // What it says itself besides: where it leads, what it is called for who does not see it, that it is off.
    const more = node.attrs.filter((said) => !/^(class|style)$/.test(said.name) && !covered.has(said.name) && !OF_DESIGN.test(said.name) && PLAIN_NAME.test(said.name) && value(one.node, said.name) !== said.value)
    for (const said of more) attrs.push({ name: said.name, value: said.bare ? true : this.valued(node, said.name, said.value) })
    const words = new Set(properties.filter(({ word }) => word).map(({ word }) => word))
    const theirStyle = new Map(css.inline(value(one.node, 'style') ?? '').items.map((item) => [item.name, item.value]))
    const style = this.styleOf(value(node, 'style') ?? '').flatMap((said) => {
      const decls = said.value.decls.filter(([key, to]) => theirStyle.get(key) !== to)
      return decls.length ? [{ ...said, value: { ...said.value, decls } }] : []
    })
    attrs.push(...this.classesOf(node, extra.filter((one) => !words.has(one))), ...style)
    this.tellMore(node, name, its)
    return { is: 'el', tag: code.tag, isCode: true, called: null, attrs: unlike(attrs), kids }
  }

  // tellMore keeps what a copy shows that no prop of it can say.
  tellMore(node, name) {
    for (const { sort, title } of differencesOf(this.board, this.file, node.key, this.view)) {
      if (!/^(added|rows)$/.test(sort)) continue
      const note = sort === 'rows' ? `A copy of ${name} has rows of its own (${title})` : `A copy of ${name} has ${title} added to it`
      if (!this.notes.includes(note)) this.notes.push(note)
    }
  }

  // propOf is a property of a copy as a prop has it, null for one that needs no word.
  propOf(property, { value: said, node }, beside) {
    const { kind, slot, first, values, isShown, isVariant, word } = property
    if (slot !== undefined) return elements(node).length || said ? { is: 'nodes', kids: this.kidsOf(node) } : null
    if (kind === 'choice') return said
    if (kind === 'switch') {
      const usual = isShown ? true : isVariant && !word ? first !== null && first !== undefined && first !== 'false' : word ? classes(beside.one.node).includes(word) : !!attr(property.node, property.attribute)
      return said === usual ? null : said || (values?.includes('false') || usual ? false : null)
    }
    // A picture or an icon that is the component's own is drawn by the component.
    if (kind === 'icon') return said && said !== value(property.node, 'data-icon') ? { is: 'icon', name: this.icon(said) } : null
    if (kind === 'picture') return said && said !== value(property.node, 'src') ? this.lead(said) : null
    return said === '' ? null : said
  }

  // saidIn is what stands between the tags of a copy: what is in its slot, or its words, with those in another face.
  saidIn(beside, property, { node, value: said }) {
    if (property.slot !== undefined) return this.kidsOf(node)
    const unit = [...beside.words].find(([own, its]) => own.node === node && its.start === property.say.start)?.[0]
    const kids = unit ? node.children.filter((kid) => kid.end > unit.start && kid.start < unit.end) : []
    const list = kids.length ? this.kidsOf(node, kids, false) : said ? [{ is: 'text', text: said, flows: true }] : []
    return trimmed(list)
  }

  // ---- all of it

  tree() {
    const roots = this.isFrame ? this.kidsOf(this.page.body) : this.nodes.map((node) => this.elementOf(node))
    if (!this.isFrame) return roots
    const { body } = this.page
    const own = this.attrsOf(body, null).filter(({ name }) => name !== 'class')
    const names = [...(this.css.root ? [this.css.root] : []), ...classes(body), ...(this.css.given.has(body.key) ? [this.css.given.get(body.key)] : [])]
    if (!names.length && !own.length) return roots
    return [{ is: 'el', tag: 'div', attrs: [...(names.length ? [{ name: 'class', value: { is: 'class', list: names } }] : []), ...own], kids: roots, flows: false }]
  }

  files() {
    const lists = new Lists(this.taken)
    const tree = this.tree().map((one) => lists.into(one))
    const groups = new Map()
    for (const one of this.imports) groups.set(one.from, [...(groups.get(one.from) ?? []), one])
    const known = this.board.tokensPath
    const { tokens } = this.css
    const notes = [
      ...(tokens.length && known ? [`Its custom properties are in ${isShared(known) ? `design/system/${known.slice(SHARED.length)}` : `${this.board.place}/${known}`}: ${tokens.slice(0, 12).join(', ')}${tokens.length > 12 ? ` and ${tokens.length - 12} more` : ''}`] : []),
      ...[...this.pictures].map(([to, from]) => `Serve ${from} as ${to}`),
      ...this.notes,
      ...(this.as === 'vue' && this.madeUp.size ? [`No component of Vue, for compilerOptions.isCustomElement: ${[...this.madeUp].map((tag) => `<${tag}>`).join(', ')}`] : []),
    ]
    return FRAMEWORKS[this.as]({ name: this.name, imports: [...groups.values()].map(lineOf), lists: lists.all, tree, css: this.css.text, dressed: this.css.names, notes })
  }
}

// trimmed is some content without the spaces before and after it.
function trimmed(list) {
  const last = list.length - 1
  return list.flatMap((one, i) => {
    if (one.is !== 'text') return [one]
    const start = i ? one.text : one.text.trimStart()
    const text = i < last ? start : start.trimEnd()
    return text ? [{ ...one, text }] : []
  })
}

// unlike has each name once: the first that says it is right.
const unlike = (attrs) => attrs.filter(({ name }, i) => attrs.findIndex((one) => one.name === name) === i)

// inBody puts the rows of a table where a browser has them.
function inBody(kids) {
  const list = []
  for (const kid of kids) {
    if (kid.tag !== 'tr') list.push(kid)
    else if (list.at(-1)?.isMade) list.at(-1).kids.push(kid)
    else list.push({ is: 'el', tag: 'tbody', attrs: [], kids: [kid], flows: false, isMade: true })
  }
  return list
}

// chosenIn has the choice that a <select> begins with, which React wants said of all of it and not of the one.
function chosenIn(kids, isMany) {
  const options = kids.flatMap((kid) => (kid.tag === 'optgroup' ? kid.kids : [kid])).filter(({ tag }) => tag === 'option')
  const chosen = options.filter(({ attrs }) => attrs.some(({ name }) => name === 'selected'))
  for (const one of chosen) one.attrs = one.attrs.filter(({ name }) => name !== 'selected')
  const values = chosen.map(({ attrs, kids: [words] }) => attrs.find(({ name }) => name === 'value')?.value ?? words?.text ?? '')
  return values.length ? [{ name: 'defaultValue', value: isMany ? { is: 'values', list: values } : values.at(-1), isProp: true }] : []
}

// writtenAs gives elements of a drawn page as a component of a project, or the whole page where no keys are given: {name, files:
// [{name, text}], text}. as is 'react' or 'vue', and text is all of it as one, to paste.
export const writtenAs = (view, keys, as) => new Writer(view, keys, as).files()

// isWritable says that elements can be: what stands in a copy of a component is no thing of its own.
export const isWritable = (page, node) => !!node && (!node.svg || node.tag === 'svg') && !isLeftOut(node) && inside(node, page.body)
