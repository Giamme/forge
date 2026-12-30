// wearing.js: a change of style said by classes, on a page that is dressed by utility classes (utility.js): p-6 becomes p-4 where
// the page's sheets have a class that says just that, and no word of the element's own is needed. What none of them says is for
// setStyle (style.js).
import { byStrength, isMet } from './cascade.js'
import * as css from './css.js'
import { classes, value } from './markup.js'
import { envOf, onElement, partOf, said, setClasses, sets } from './style.js'
import { catalogue, stemOf } from './utility.js'

const VAR = /var\(\s*(--[\w-]+)\s*(?:,((?:[^()]|\([^()]*\))*))?\)/g
// plainly is a value with what its tokens stand for on an element.
export function plainly(view, key, text) {
  const style = view.style(key)
  let is = String(text)
  for (let n = 0; n < 6 && is.includes('var('); n++) is = is.replace(VAR, (whole, name, other) => style?.getPropertyValue?.(name)?.trim() || other?.trim() || whole)
  return is
}
// lengthOn is such a value in px, NaN for one that is no length.
export const lengthOn = (view, key, text) => css.lengthOf(plainly(view, key, text), { rem: view.rem, em: parseFloat(view.style(key)?.fontSize) || 16 })

// sameOn says that two values of a style come to the same on an element.
function sameOn(view, key, name, a, b) {
  const tidy = (text) => text.replace(/\s+/g, ' ').trim().toLowerCase()
  if (tidy(a) === tidy(b)) return true
  const [x, y] = [a, b].map((text) => lengthOn(view, key, text))
  if (Number.isFinite(x) && Number.isFinite(y) && !/^(opacity|z-index|order|flex.*|line-height|font-weight)$/.test(name)) return Math.abs(x - y) < 0.01
  return !!view.comesTo && view.comesTo(key, name, a) === view.comesTo(key, name, b)
}

const HOVER = /^@media \(\s*hover\s*:\s*hover\s*\)$/
const isPlain = (when, state) => {
  const [as, ...around] = JSON.parse(when)
  const asks = state === 'focus' ? /^&:focus(-visible)?$/ : `&${state ? `:${state}` : ''}`
  return (asks.test ? asks.test(as) : as === asks) && around.every((one) => HOVER.test(one))
}

const longsOf = (name, to) => css.expand(name, to === null ? 'inherit' : to)
const propsOf = (one) => Object.keys(one.longs)

// Change is a change of style on its way into the classes of an element: want is what each single property is to say, null for
// nothing, left what no class has said yet, gone the names of the classes that go and come those that take their place.
class Change {
  constructor(view, key, want, { rules, state, has }) {
    Object.assign(this, { view, key, want, rules, state, has, left: new Map(want), gone: new Set(), come: [] })
    this.inSheets = rules.filter((entry) => !entry.inline)
    this.now = new Map([...want.keys()].map((name) => [name, said(this.inSheets, name)?.entry ?? null]))
    this.others = view.reach && !view.reach.wide ? view.reach.others : []
    this.env = envOf(view)
  }

  wornBy = (entry) => this.has.find((one) => entry && one.sayer.item === entry.rule)

  // whenOf is when the class holds that says a thing now, null where none does: in a state only one that is for it.
  whenOf(name) {
    const entry = this.now.get(name)
    return this.state && entry?.state !== this.state ? null : (this.wornBy(entry)?.when ?? null)
  }

  // isApart says that what a class says holds at no width that the change leaves alone, unless something else wins there.
  isApart({ sayer }, name) {
    const isOver = (i) => this.rules.some((entry) => entry.above?.some((other) => other.at[i] && sets(other.rule, name)))
    return this.others.every((width, i) => !isMet(sayer.around, { ...this.env, width }, () => true) || isOver(i))
  }

  // isHeld says that a class wins over all else that says its things, but for the classes that go.
  isHeld(one) {
    return propsOf(one).every((name) => {
      const isMine = sets({ items: one.sayer.item.items }, name).decl.important
      return this.inSheets.every((entry) => {
        const other = this.gone.has(this.wornBy(entry)?.name) ? null : sets(entry.rule, name)
        if (!other) return true
        if (other.decl.important !== isMine) return isMine
        return isMine && entry.rank !== one.rank ? entry.rank > one.rank : byStrength(entry, one) < 0
      })
    })
  }

  // isAsWithout says that a thing is to be as it is without a class that says it.
  isAsWithout(one, name) {
    const { view, key, want } = this
    const rest = said(this.inSheets.filter((entry) => this.wornBy(entry)?.name !== one.name), name)
    return rest ? sameOn(view, key, name, rest.value, want.get(name)) : !!view.comesTo && sameOn(view, key, name, 'revert', want.get(name))
  }

  done = (one) => propsOf(one).forEach((name) => this.left.delete(name))

  // drop takes the classes away that nothing is left to say of: mine are the things to say, and those the classes, of one time.
  drop(mine, those) {
    for (const one of those) {
      const props = propsOf(one)
      if (!props.length || !props.every((name) => mine.includes(name) && (this.want.get(name) === null || this.isAsWithout(one, name)) && this.isApart(one, name))) continue
      this.gone.add(one.name)
      this.done(one)
    }
  }

  // fits says that a class says just what is to be said, or a part of it.
  fits(one, mine, those) {
    const { view, key, want, left } = this
    const props = propsOf(one)
    const [here, more] = [props.filter((name) => mine.includes(name)), props.filter((name) => !mine.includes(name))]
    if (!here.length || here.some((name) => want.get(name) === null || !left.has(name))) return false
    // A size of type may come with the height of its lines, where the one that goes has said both.
    if (more.length && !(more.join() === 'line-height' && those.some((other) => more[0] in other.longs && here.every((name) => name in other.longs)))) return false
    return here.every((name) => sameOn(view, key, name, one.longs[name], want.get(name))) && props.every((name) => this.isApart(one, name))
  }

  // take puts a class on, in the place of those that say nothing else.
  take(one, those) {
    const { gone } = this
    const olds = those.filter((other) => !gone.has(other.name) && propsOf(other).length && propsOf(other).every((name) => name in one.longs))
    olds.forEach((other) => gone.add(other.name))
    if (!this.isHeld(one)) return olds.forEach((other) => gone.delete(other.name))
    this.come.push({ ...one, at: olds[0]?.name ?? null })
    return this.done(one)
  }

  // swap has classes say what is left, of those that hold at one time: found are all that there are.
  swap(found, mine, those) {
    const isLike = (one) => those.some((other) => stemOf(other.name) === stemOf(one.name))
    // The one that says the most of it first, and of two the one that is called as what stands there now.
    for (const one of found.toSorted((a, b) => propsOf(b).length - propsOf(a).length || isLike(b) - isLike(a))) if (this.fits(one, mine, those)) this.take(one, those)
    if (!this.come.length) return
    // One of which nothing is left to say goes, too: p-6 beside px-4 and py-2.
    const isOver = (one, name) => [...this.come, ...those].some((other) => other !== one && !this.gone.has(other.name) && other.when === one.when && name in other.longs && byStrength(one, other) < 0)
    for (const one of those) if (!this.gone.has(one.name) && propsOf(one).length && propsOf(one).every((name) => isOver(one, name))) this.gone.add(one.name)
  }

  // classes are those of the element after it: each that came stands where the one stood that it is for.
  classes(names) {
    const at = (name) => this.come.filter((one) => one.at === name).map((one) => one.name)
    return [...new Set([...names.flatMap((name) => [...at(name), ...(this.gone.has(name) ? [] : [name])]), ...at(null)])]
  }
}

// wear has an element say values, {name: value} with null for one to take away, by the classes that it wears, and answers what is
// left of them. rules are the element's (rulesOf), and state the one that it is changed for. A class takes the place of the one
// that says the same thing now, at the same widths and in the same state: else it has to win over all that does.
export function wear(draft, view, key, values, { rules, state = null }) {
  const node = view.page.node(key)
  const small = [...catalogue(view).values()].filter((one) => one.isUtility && one.says.length === 1).map((one) => ({ name: one.name, ...one.says[0] }))
  const has = classes(node).flatMap((name) => small.find((one) => one.name === name) ?? [])
  const want = new Map(Object.entries(values).flatMap(([name, to]) => Object.entries(longsOf(name, to)).map(([one, says]) => [one, to === null ? null : says])))
  if (partOf(view, key) || !has.length || [...want.values()].some((to) => /!\s*important$/i.test(to ?? ''))) return values
  const change = new Change(view, key, want, { rules, state, has })
  for (const when of new Set([...want.keys()].map((name) => change.whenOf(name)))) {
    const mine = [...want.keys()].filter((name) => change.whenOf(name) === when)
    const those = has.filter((one) => one.when === when)
    change.drop(mine, those)
    change.swap(small.filter((one) => (when === null ? isPlain(one.when, state) : one.when === when)), mine, those)
  }
  const { left } = change
  if (left.size === want.size) return values
  setClasses(draft, view.file, key, change.classes(classes(node)))
  // A word on the tag would hide what the class says.
  if (!state && value(node, 'style') !== null) onElement(draft, view.file, key, Object.fromEntries([...want.keys()].filter((name) => !left.has(name)).map((name) => [name, null])))
  return Object.fromEntries(Object.entries(values).flatMap(([name, to]) => {
    const parts = Object.keys(longsOf(name, to))
    const stay = parts.filter((one) => left.has(one))
    return stay.length === parts.length ? [[name, to]] : stay.map((one) => [one, left.get(one)])
  }))
}
