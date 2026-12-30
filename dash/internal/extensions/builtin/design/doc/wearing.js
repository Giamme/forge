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

// wear has an element say values, {name: value} with null for one to take away, by the classes that it wears, and answers what is
// left of them. rules are the element's (rulesOf), and state the one that it is changed for. A class takes the place of the one
// that says the same thing now, at the same widths and in the same state: else it has to win over all that does.
export function wear(draft, view, key, values, { rules, state = null }) {
  const names = classes(view.page.node(key))
  const all = catalogue(view)
  const has = names.flatMap((name) => (all.get(name)?.isUtility && all.get(name).says.length === 1 ? [{ name, ...all.get(name).says[0] }] : []))
  if (partOf(view, key) || !has.length) return values
  const want = new Map() // a single property -> what it is to say, null for nothing
  for (const [name, to] of Object.entries(values)) for (const [one, says] of Object.entries(to === null ? css.expand(name, 'inherit') : css.expand(name, to))) want.set(one, to === null ? null : says)
  if ([...want.values()].some((to) => /!\s*important$/i.test(to ?? ''))) return values
  const inSheets = rules.filter((entry) => !entry.inline)
  const wornBy = (entry) => has.find((one) => entry && one.sayer.item === entry.rule)
  const now = new Map([...want.keys()].map((name) => [name, said(inSheets, name)?.entry ?? null]))
  // whenOf is when the class holds that says a thing now, null where none does: in a state only one that is for it.
  const whenOf = (name) => (state && now.get(name)?.state !== state ? null : (wornBy(now.get(name))?.when ?? null))
  const left = new Map(want)
  const [gone, come] = [new Set(), []]

  const others = view.reach && !view.reach.wide ? view.reach.others : []
  const env = envOf(view)
  // apart says that what a class says holds at no width that the change leaves alone, unless something else wins there.
  const apart = ({ sayer }, name) => others.every((width, i) => !isMet(sayer.around, { ...env, width }, () => true) || rules.some((entry) => entry.above?.some((other) => other.at[i] && sets(other.rule, name))))
  const isHeld = (one, props) => props.every((name) => {
    const over = inSheets.filter((entry) => !gone.has(wornBy(entry)?.name) && sets(entry.rule, name))
    const mine = sets({ items: one.sayer.item.items }, name)
    return over.every((entry) => {
      const important = sets(entry.rule, name).decl.important
      if (important !== mine.decl.important) return !important
      return important && entry.rank !== one.rank ? entry.rank > one.rank : byStrength(entry, one) < 0
    })
  })
  // isAsWithout says that a thing is to be as it is without a class that says it.
  const isAsWithout = (one, name) => {
    const rest = said(inSheets.filter((entry) => wornBy(entry)?.name !== one.name), name)
    return rest ? sameOn(view, key, name, rest.value, want.get(name)) : !!view.comesTo && sameOn(view, key, name, 'revert', want.get(name))
  }

  for (const when of new Set([...want.keys()].map(whenOf))) {
    const mine = [...want.keys()].filter((name) => whenOf(name) === when)
    const isOf = (one) => (when === null ? isPlain(one.when, state) : one.when === when)
    const those = has.filter((one) => one.when === when)
    // What nothing is to say any more.
    for (const one of those) {
      const props = Object.keys(one.longs)
      if (!props.length || !props.every((name) => mine.includes(name) && (want.get(name) === null || isAsWithout(one, name)) && apart(one, name))) continue
      gone.add(one.name)
      for (const name of props) left.delete(name)
    }
    const fits = (one) => {
      const props = Object.keys(one.longs)
      const [here, more] = [props.filter((name) => mine.includes(name)), props.filter((name) => !mine.includes(name))]
      if (!here.length || here.some((name) => want.get(name) === null || !left.has(name))) return false
      // A size of type may come with the height of its lines, where the one that goes has said both.
      if (more.length && !(more.join() === 'line-height' && those.some((other) => more[0] in other.longs && here.every((name) => name in other.longs)))) return false
      return here.every((name) => sameOn(view, key, name, one.longs[name], want.get(name)))
    }
    const isLike = (one) => those.some((other) => stemOf(other.name) === stemOf(one.name))
    const found = [...all.values()].filter((one) => one.isUtility && one.says.length === 1 && isOf(one.says[0])).map((one) => ({ name: one.name, ...one.says[0] }))
    // The one that says the most of it first, and of two the one that is called as what stands there now.
    for (const one of found.sort((a, b) => Object.keys(b.longs).length - Object.keys(a.longs).length || isLike(b) - isLike(a))) {
      if (!fits(one)) continue
      const props = Object.keys(one.longs)
      const olds = those.filter((other) => !gone.has(other.name) && Object.keys(other.longs).length && Object.keys(other.longs).every((name) => props.includes(name)))
      if (!props.every((name) => apart(one, name))) continue
      olds.forEach((other) => gone.add(other.name))
      if (!isHeld(one, props)) {
        olds.forEach((other) => gone.delete(other.name))
        continue
      }
      come.push({ ...one, at: olds[0]?.name ?? null })
      for (const name of props) left.delete(name)
    }
    // One of which nothing is left to say goes, too: p-6 beside px-4 and py-2.
    const isOver = (one, name) => [...come, ...those].some((other) => other !== one && !gone.has(other.name) && other.when === one.when && name in other.longs && byStrength(one, other) < 0)
    for (const one of come.length ? those : []) if (!gone.has(one.name) && Object.keys(one.longs).length && Object.keys(one.longs).every((name) => isOver(one, name))) gone.add(one.name)
  }
  if (left.size === want.size) return values
  const next = names.flatMap((name) => [...come.filter((one) => one.at === name).map((one) => one.name), ...(gone.has(name) ? [] : [name])])
  setClasses(draft, view.file, key, [...new Set([...next, ...come.filter((one) => one.at === null).map((one) => one.name)])])
  // A word on the tag would hide what the class says.
  if (!state && value(view.page.node(key), 'style') !== null) onElement(draft, view.file, key, Object.fromEntries([...want.keys()].filter((name) => !left.has(name)).map((name) => [name, null])))
  return Object.fromEntries(Object.entries(values).flatMap(([name, to]) => {
    const parts = Object.keys(to === null ? css.expand(name, 'inherit') : css.expand(name, to))
    const stay = parts.filter((one) => left.has(one))
    return stay.length === parts.length ? [[name, to]] : stay.map((one) => [one, left.get(one)])
  }))
}
