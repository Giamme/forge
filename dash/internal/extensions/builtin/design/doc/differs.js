// differs.js: what a copy says otherwise than its component, one thing at a time. Each can be given up, for the component to say
// it, or given to the component, for all copies to say it. What stands in a slot is none of it: that was never the component's.
import { inCss, inHtml, leads } from './addresses.js'
import { calledPart } from './called.js'
import { besideOf } from './copy.js'
import * as css from './css.js'
import { rulesIn, written } from './dress.js'
import { nameOf } from './edit.js'
import { calledProp, calledValue, each, isTurn, isWorn } from './guise.js'
import { componentOf, homeOf, isSpot, PLACE } from './home.js'
import { takeAlong } from './itself.js'
import { asDrawn, listsOf, ownDrawing, saysIn } from './keeping.js'
import { isAround, leadFrom, linked } from './linking.js'
import { attr, classes, cut, elements, insert, inside, outer, Page, replace, setAttr, setInner, unwrap, value } from './markup.js'
import { namedIn, nodeBy, propertiesOf } from './properties.js'
import { flat, plainOf, sortOf } from './says.js'
import { classesIn, lasting } from './selector.js'
import { dressVariant, dropEmpty, inRule, onElement, sets } from './style.js'
import { partsOf } from './twins.js'
import { guisesOf, lookOf, plainOf as withoutGuise, variantRules, variantsOf, wear } from './variants.js'

const PLAIN = { attributes: {}, words: [] }
// What of an element is no matter of what it shows: how it is called and kept, and what is said of in a way of its own.
const APART = /^(id|class|style|href|type|tabindex|data-(component|slot|name|locked|shown|icon|n))$/
const SHOWN = ['src', 'srcset', 'alt']
const isNowhere = (address) => /^#?$/.test(address ?? '')
const fileName = (address) => (address ?? '').split(/[?#]/)[0].split('/').at(-1)

// Each thing is {sort, title, mine, its, reset, match}: what the copy says of it and what the component does, as a person reads it,
// and how one of the two comes to say what the other does.
class Differences {
  constructor(from, file, key, view) {
    Object.assign(this, { from, file, key, view }, besideOf(from, file, key))
    this.list = []
    if (!this.one) return
    this.node = this.mine.root
    this.names = new Map(propertiesOf(from, this.one.name).filter(({ say, node }) => say || node).map(({ node, label }) => [node, label]))
    this.there = leads(file, this.one.file) // an address of the page as the component's page has it
    this.here = leads(this.one.file, file)
    this.rows = listsOf(this.mine, this.its, this.twins)
    this.variants()
    this.says()
    this.things()
    this.lists()
    this.adds()
    this.looks()
    this.wears()
  }

  add = (sort, title, mine, its, reset, match) => this.list.push({ sort, title, mine, its, reset, match })
  // onPage and onComponent change an element where the copy stands, and where the component does.
  onPage = (draft, { key }, work) => draft.edit(this.file, work(draft.page(this.file).text, draft.page(this.file).node(key)))
  onComponent = (draft, { key }, work) => draft.edit(this.one.file, work(draft.page(this.one.file).text, draft.page(this.one.file).node(key)))
  // isInRows says that an element is of a list with rows of its own: that list is one thing.
  isInRows = (node) => this.rows.some(({ mine }) => node !== mine && inside(node, mine))
  called = (its) => (its === this.one.node ? '' : (this.names.get(its) ?? namedIn(this.one, its) ?? nameOf(this.one.page, its)))
  titled = (what, its) => (this.called(its) ? `${what} of ${this.called(its)}` : what)

  variants() {
    const { props, words } = variantsOf(this.from, this.one.name)
    const [mine, its] = [this.node, this.one.node]
    const says = (node, attribute) => (attr(node, attribute) ? (value(node, attribute) ?? '') : null)
    for (const prop of props) {
      const { attribute } = prop
      const [own, old] = [says(mine, attribute), says(its, attribute)]
      if (own === old) continue
      const called = (to) => (isTurn(prop) && to === null ? 'Off' : calledValue(to))
      this.add('variant', calledProp(attribute), called(own), called(old), (draft) => wear(draft, this.file, this.key, [attribute, old], old !== null), (draft) => wear(draft, this.one.file, its.key, [attribute, own], own !== null))
    }
    for (const word of words.filter((one) => classes(mine).includes(one) !== classes(its).includes(one))) {
      const on = classes(mine).includes(word)
      this.add('variant', calledProp(word), on ? 'On' : 'Off', on ? 'Off' : 'On', (draft) => wear(draft, this.file, this.key, [null, word], !on), (draft) => wear(draft, this.one.file, its.key, [null, word], on))
    }
    this.known = { attributes: new Set(props.map(({ attribute }) => attribute)), words: new Set(words) }
  }

  says() {
    for (const [mine, its] of this.words) {
      if (flat(mine.said) === flat(its.said) || this.isInRows(mine.node)) continue
      const put = (draft, file, { node, start, end }, was, html) => {
        const [at, now] = [was.node(node.key), draft.page(file).node(node.key)]
        const far = now.open - at.open
        draft.edit(file, [{ start: start + far, end: end + far, text: html }])
      }
      const [page, own] = [this.mine.page, this.its.page]
      this.add('words', this.names.get(its.node) ?? 'Text', plainOf(mine.said), plainOf(its.said), (draft) => put(draft, this.file, mine, page, inHtml(its.said, this.here)), (draft) => put(draft, this.one.file, its, own, inHtml(mine.said, this.there)))
    }
    for (const [its, mine] of this.theirs) {
      const isEmptied = this.its.says.some((one) => one.sort === 'words' && one.node === its && one.whole && !this.said.has(one)) && !elements(mine).length && !/\S/.test(this.mine.page.text.slice(mine.open, mine.close))
      if (isEmptied) this.add('words', this.called(its) || 'Text', '', plainOf(this.its.page.text.slice(its.open, its.close)), (draft) => this.onPage(draft, mine, (text, node) => setInner(text, node, inHtml(this.its.page.text.slice(its.open, its.close), this.here))), (draft) => this.onComponent(draft, its, (text, node) => setInner(text, node, '')))
    }
  }

  // things are icons, pictures, fields, and what elements say of themselves; and where they lead.
  things() {
    for (const [mine, its] of this.twins) {
      if (this.isInRows(mine)) continue
      const sort = sortOf(mine)
      if (sort === 'icon' && ownDrawing(this.mine.page, mine, this.its.page, its)) {
        const called = (node) => value(node, 'data-icon') ?? 'its own drawing'
        this.add('icon', this.called(its) || 'Icon', called(mine), called(its), (draft) => this.onPage(draft, mine, (text, node) => replace(text, node, asDrawn(this.its.page, its, its, mine))), (draft) => this.onComponent(draft, its, (text, node) => replace(text, node, asDrawn(this.mine.page, mine, its, its))))
        continue
      }
      const isOther = (name) => value(mine, name) !== value(its, name) || !attr(mine, name) !== !attr(its, name)
      const set = (names, from, lead) => (text, node) => names.flatMap((name) => setAttr(text, node, name, attr(from, name) ? (attr(from, name).bare ? true : lead(value(from, name))) : null))
      const both = (names) => [(draft) => this.onPage(draft, mine, set(names, its, this.here)), (draft) => this.onComponent(draft, its, set(names, mine, this.there))]
      const isPicture = sort === 'picture' && SHOWN.some(isOther)
      if (isPicture) this.add('picture', this.called(its) || 'Picture', fileName(value(mine, 'src')), fileName(value(its, 'src')), ...both(SHOWN))
      const names = [...new Set([...mine.attrs, ...its.attrs].map(({ name }) => name))].filter((name) => !APART.test(name) && !(isPicture && SHOWN.includes(name)) && !(mine === this.node && this.known.attributes.has(name)) && isOther(name))
      for (const name of sort === 'icon' ? [] : names) this.add('attribute', this.titled(calledProp(name), its), value(mine, name) || (attr(mine, name) ? 'On' : null), value(its, name) || (attr(its, name) ? 'On' : null), ...both([name]))
      this.links(mine, its)
    }
  }

  links(mine, its) {
    const around = isAround(mine.parent) && !isAround(its.parent) ? mine.parent : null
    const [own, old] = [around ? value(around, 'href') : value(mine, 'href'), value(its, 'href')]
    if (own === old || (isNowhere(own) && isNowhere(old)) || (mine.tag !== 'a' && !around)) return
    const reset = (draft) => (around ? this.onPage(draft, around, unwrap) : this.onPage(draft, mine, (text, node) => setAttr(text, node, 'href', old === null ? '#' : this.here(old))))
    this.add('link', this.titled('Link', its), own, old, reset, (draft) => {
      leadFrom(draft, this.one.file, its.key, this.there(own))
      draft.write(this.one.file, linked(draft.page(this.one.file)).text)
    })
  }

  lists() {
    for (const { rows, theirs, mine, its } of this.rows) {
      const inner = ({ page }, node) => page.text.slice(node.open, node.close)
      this.add('rows', this.titled('Rows', its), String(rows.length), String(theirs.length), (draft) => this.onPage(draft, mine, (text, node) => setInner(text, node, inHtml(inner(this.its, its), this.here))), (draft) => this.onComponent(draft, its, (text, node) => setInner(text, node, inHtml(bare(inner(this.mine, mine)), this.there))))
    }
  }

  // adds are the things that the copy alone has.
  adds() {
    const { mine, twins } = this
    const holds = (node) => partsOf(node, mine.isApart).some((one) => twins.has(one)) || [...this.words.keys()].some((one) => inside(one.node, node) || (inside(node, one.node) && node.start >= one.start && node.end <= one.end))
    const look = (node) => {
      if (!twins.has(node) && !holds(node)) return this.isInRows(node) ? undefined : this.adding(node)
      return node.tag === 'svg' || mine.isApart(node) ? undefined : elements(node).forEach(look)
    }
    look(mine.root)
  }

  adding(node) {
    const parent = this.twins.get(node.parent)
    const siblings = elements(node.parent)
    const before = siblings.slice(0, siblings.indexOf(node)).findLast((kid) => this.twins.get(kid)?.parent === parent)
    const match = parent && ((draft) => this.onComponent(draft, parent, (text, there) => insert(text, there, before ? elements(there).findIndex(({ key }) => key === this.twins.get(before).key) + 1 : 0, inHtml(bare(outer(this.mine.page.text, node)), this.there))))
    this.add('added', namedIn(this.one, node) ?? nameOf(this.mine.page, node), 'Added', null, (draft) => this.onPage(draft, node, cut), match ?? null)
  }

  // looks are what was styled on the copy alone: on its tags, and with a drawn page (view) in rules of it that find nothing else.
  looks() {
    const all = this.view ? rulesIn(this.view.sheets, this.file) : []
    this.covered = new Set()
    const inner = (node) => node !== this.node && this.isOfOther(node)
    for (const [mine, its] of [...this.twins].sort(([a], [b]) => a.start - b.start)) {
      if (this.isInRows(mine) || inner(mine)) continue
      const isTop = mine === this.node
      const known = new Map(saysIn(its))
      const found = this.view ? lookOf(this.view, mine, all, isTop) : lookOf({ root: null }, mine, [], isTop)
      const decls = found.flatMap(({ decls: some, state, wraps, entry }) => some.filter((decl) => !isSpotOf(isTop, decl) && known.get(decl.name) !== written(decl)).map((decl) => ({ decl, state, wraps, entry })))
      for (const { entry } of found) if (entry) for (const word of classesIn(entry.rule.selector)) this.covered.add(word)
      for (const [part, some] of Map.groupBy(decls, ({ decl, state, wraps }) => [calledPart(decl.name, decl.value), state, ...wraps].join(' ').trim())) {
        this.add('style', this.titled(part, its), some.map(({ decl }) => written(decl)).join(', '), some.map(({ decl }) => known.get(decl.name)).filter(Boolean).join(', ') || null, (draft) => this.unstyle(draft, mine, known, some), (draft) => this.restyle(draft, mine, its, known, some))
      }
    }
  }
  // isOfOther says that an element stands in a copy of another component in this one: that one says how it looks.
  isOfOther(node) {
    for (let up = node.parent; up && up !== this.node; up = up.parent) if (value(up, 'data-component') !== null) return true
    return false
  }

  unstyle(draft, mine, known, some) {
    const left = new Map()
    for (const { decl, entry } of some) {
      if (!entry) onElement(draft, this.file, mine.key, { [decl.name]: known.get(decl.name) ?? null })
      else {
        inRule(draft, this.view, entry, decl.name, null)
        left.set(entry.sheet.node.key, [...(left.get(entry.sheet.node.key) ?? []), entry.n])
      }
    }
    for (const [style, ns] of left) dropEmpty(() => draft.sheet(this.file, draft.page(this.file).node(style)), ns)
  }

  // restyle has the component look so: as the variant that the copy is, where that says something of the same.
  restyle(draft, mine, its, known, some) {
    const { name, file } = this.one
    const [to, sheet] = [this.there, leads(this.file, homeOf(file))]
    const worn = guisesOf(draft, name).filter((guise) => isWorn(this.node, guise))
    for (const { decl, state, wraps } of some) {
      if (known.has(decl.name) && !state && !wraps.length) {
        onElement(draft, file, its.key, { [decl.name]: inCss(written(decl), to) })
        continue
      }
      const longs = Object.keys(css.expand(decl.name, decl.value))
      const isSaid = (guise) => variantRules(draft, name).some((rule) => each(rule.guise).join() === each(guise).join() && nodeBy(this.one, lasting(withoutGuise(rule.selector, guise)).text) === its && longs.some((long) => sets(css.parse(`a{${rule.text}}`).items[0], long)))
      dressVariant(draft, name, worn.findLast(isSaid) ?? PLAIN, its === this.one.node ? null : its.key, { [decl.name]: inCss(written(decl), sheet) }, { state, wraps })
    }
    this.unstyle(draft, mine, known, some)
  }

  // wears are classes that the copy has for others, or beside them, and that say how it looks.
  wears() {
    const rules = this.view ? rulesIn(this.view.sheets, this.file) : []
    const saysLook = (word) => !this.view || rules.some(({ selector, decls }) => classesIn(selector).includes(word) && decls.some(({ name }) => !PLACE.test(name)))
    for (const [mine, its] of this.twins) {
      if (this.isInRows(mine) || this.isOfOther(mine)) continue
      const [own, old] = [classes(mine), classes(its)]
      const more = own.filter((word) => !old.includes(word) && !this.known.words.has(word) && !this.covered.has(word) && saysLook(word))
      if (!more.length) continue
      const less = old.filter((word) => !own.includes(word))
      const change = (gone, come) => (text, node) => setAttr(text, node, 'class', [...classes(node).filter((word) => !gone.includes(word)), ...come].join(' ') || null)
      this.add('class', this.titled('Class', its), more.join(' '), less.join(' ') || null, (draft) => this.onPage(draft, mine, change(more, less)), (draft) => this.onComponent(draft, its, change(less, more)))
    }
  }
}

const isSpotOf = (isTop, { name, value: to }) => isTop && isSpot(name, to)
// bare is HTML without what only one element of a board may be called.
function bare(html) {
  let page = Page.of(html)
  for (const { key } of [...page.keys.values()].filter((node) => node.type === 'element')) for (const name of ['id', 'data-name', 'data-locked']) page = page.edit(setAttr(page.text, page.node(key), name, null))
  return page.text
}

// differencesOf lists what a copy, an element of a page, says otherwise than its component: {id, sort, title, mine, its, canMatch}.
// sort is words, icon, picture, link, attribute, variant, style, class, rows or added; mine is what the copy says and its what the
// component does, null for nothing. view is the page as it is drawn, for the rules that dress this copy alone.
export function differencesOf(from, file, key, view = null) {
  const taken = new Map()
  return new Differences(from, file, key, view).list.map(({ sort, title, mine, its, match, ...rest }) => {
    taken.set(title, (taken.get(title) ?? 0) + 1)
    const id = taken.get(title) > 1 ? `${title} ${taken.get(title)}` : title
    return { id, sort, title: id, mine, its, canMatch: !!match, match, ...rest }
  })
}

function byId(draft, file, key, id, view) {
  const found = differencesOf(draft, file, key, view).find((one) => one.id === id)
  if (!found) throw new Error(`This copy says nothing of its own of ${id}`)
  return found
}
// giveUp has a copy say one of these things as its component does.
export const giveUp = (draft, file, key, id, view = null) => void byId(draft, file, key, id, view).reset(draft)
// matchTo has the component say one of them as this copy does, and so every copy that says nothing of its own of it.
export function matchTo(draft, file, key, id, view = null) {
  const found = byId(draft, file, key, id, view)
  const { name } = componentOf(draft, value(draft.page(file).node(key), 'data-component'))
  if (!found.match) throw new Error(`${name} has no place for it`)
  found.match(draft)
  takeAlong(draft, name, file)
}
