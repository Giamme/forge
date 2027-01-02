// swap.js: another thing in the place of one on a page: another icon of the library, or a copy of another component. Where it
// stands stays, and so does what the page says there: the words, the pictures, and where they lead.
import { asStyle, componentOf, copiesOf, dropComponent, fits, leadsBy, markupOf, PLACE, saysIn } from './components.js'
import { each, guiseIn, guiseOf } from './guise.js'
import { iconOf } from './icons.js'
import { AROUND, leadFrom, linked } from './linking.js'
import { homeOf } from './home.js'
import { linkSheet } from './links.js'
import { attr, classes, elements, outer, Page, replace, setAttr, value } from './markup.js'
import { saysOf } from './says.js'
import { filled, isBareSlot, slotsOf } from './slots.js'
import { hasGuise, variantsOf, wear } from './variants.js'

// ---- an icon

const isPaint = ({ name }) => /^(fill|stroke)/.test(name)
// isLines says that a drawing is painted as those of the library are: by a line, with nothing in it.
const isLines = (node) => value(node, 'data-icon') !== null || (value(node, 'fill') === 'none' && !!attr(node, 'stroke'))

// swapIcon has an <svg> show another icon of the library, as large as it was. One that is painted in another way takes the
// lines of the library with it.
export function swapIcon(draft, file, key, name, library) {
  const page = draft.page(file)
  const node = page.node(key)
  if (node.tag !== 'svg') throw new Error(`<${node.tag}> shows no icon: data-icon is for an <svg>.`)
  if (!library.has(name)) throw new Error(`No icon is called ${name}: find, with icons, looks for one.`)
  draft.edit(file, replace(page.text, node, iconOf(name, library.get(name)[1], isLines(node) ? node.attrs : node.attrs.filter((one) => !isPaint(one)))))
}

// ---- what a copy says

// What goes where: to the same tag first, then to what has the same role, and at last a heading to a text, or a text to one.
const MEETS = [(a, b) => a.role === b.role && a.node.tag === b.node.tag, (a, b) => a.role === b.role, (a, b) => a.role !== 'press' && b.role !== 'press']

// pair gives the things that a copy says their places among those of another component: [[one, place]], and what is left.
function pair(mine, places) {
  const pairs = new Map()
  for (const meets of [...MEETS, () => mine.length === 1 && places.length === 1]) {
    for (const one of mine) {
      const place = pairs.has(one) ? null : places.find((other) => ![...pairs.values()].includes(other) && meets(one, other))
      if (place) pairs.set(one, place)
    }
  }
  return { pairs: [...pairs], left: mine.filter((one) => !pairs.has(one)) }
}

// ---- a copy

// What is of the page that a copy stands on, and not of its component: how large it is there, and that it is hidden.
const isOfPage = ([name, to]) => PLACE.test(name) || /^((min|max)-)?(width|height)$/.test(name) || (name === 'display' && to === 'none')
const SHOWS = { picture: ['src', 'srcset', 'alt'], field: ['value', 'placeholder', 'checked'] }
const FRAME = ['class', 'style', 'width', 'height']
const flat = ({ text }, node) => outer(text, node).replace(/\s+/g, ' ')

// swapCopy makes a copy of one component a copy of another, by its name. It answers what had no place in that one, as saysOf
// lists it.
export function swapCopy(draft, file, key, name) {
  const page = draft.page(file)
  const node = page.node(key)
  const [to, from] = [name, value(node, 'data-component')].map((one) => componentOf(draft, one, file))
  if (!to) throw new Error(`There is no component ${name} on the board`)
  if (!fits(draft, name, file)) throw new Error('A component cannot stand in itself')
  const was = from && Page.of(markupOf(from, file, draft))
  const [old] = was ? elements(was.root) : [null]
  let made = Page.of(markupOf(to, file, draft))
  const root = () => elements(made.root)[0]

  // What somebody put into it goes to the slot of the same name, or to the only one there is.
  const [slots, others] = [slotsOf(node), slotsOf(root())]
  const slotFor = (name) => others.get(name) ?? (slots.size === 1 && others.size === 1 ? [...others.values()][0] : null)
  const given = [...slots].filter(([, slot]) => !isBareSlot(page, slot))
  const fills = given.flatMap(([name, slot]) => (slotFor(name) ? [[slotFor(name).key, page.text.slice(slot.open, slot.close)]] : []))
  const apart = (all, but = []) => ((set) => (one) => set.has(one))(new Set([...all.values()].filter((one) => !but.includes(one))))

  // What it says. Of a slot that has no place, each thing is looked after by itself.
  const loose = given.flatMap(([name, slot]) => (slotFor(name) ? [] : [slot]))
  const [mine, places, theirs] = [saysOf(page, node, apart(slots, loose)), saysOf(made, root(), apart(others)), old ? saysOf(was, old, apart(slotsOf(old))) : []]
  const of = (list, sort) => list.filter((one) => one.sort === sort)
  const edits = []
  const left = []
  for (const sort of ['words', 'picture', 'field']) {
    const met = pair(of(mine, sort), of(places, sort))
    left.push(...met.left)
    for (const [one, place] of met.pairs) {
      if (sort === 'words') edits.push({ start: place.start, end: place.end, text: one.said })
      else for (const said of SHOWS[sort]) edits.push(...setAttr(made.text, place.node, said, attr(one.node, said) ? (value(one.node, said) ?? true) : null))
      const address = one.press && one.press !== node ? leadsBy(one.press) : null
      if (address && place.press && place.press !== root()) edits.push(...setAttr(made.text, place.press, place.press.tag === 'a' ? 'href' : AROUND, address))
    }
  }
  // An icon is of the component's look, but for one that this copy alone has: that one is drawn as large as the other.
  of(mine, 'icon').forEach((one, i) => {
    const theirIcon = of(theirs, 'icon')[i]
    if (theirIcon && flat(page, one.node) === flat(was, theirIcon.node)) return
    const place = of(places, 'icon')[i]
    if (!place) return void left.push(one)
    const drawn = FRAME.reduce((now, said) => now.edit(setAttr(now.text, elements(now.root)[0], said, value(place.node, said))), Page.of(outer(page.text, one.node)))
    edits.push(...replace(made.text, place.node, drawn.text))
  })
  made = linked(made.edit(edits))
  for (const [key, html] of fills) made = filled(made, key, html)

  // Who it is, where it stands, and what the page has it wear for that.
  const say = (said, what) => (made = made.edit(setAttr(made.text, root(), said, what)))
  const isOwn = (said) => !!attr(node, said) && value(node, said) !== (old && value(old, said))
  for (const said of ['id', 'data-name', 'data-locked', 'data-shown', 'aria-label', 'title']) if (isOwn(said)) say(said, value(node, said) ?? '')
  const known = new Map(old ? saysIn(old) : [])
  const own = new Map(saysIn(node).filter((one) => isOfPage(one) && known.get(one[0]) !== one[1]))
  say('style', asStyle([...saysIn(root()).filter(([said]) => !own.has(said)), ...own]))
  const theirClasses = old ? [...classes(old), ...variantsOf(draft, from.name).words] : classes(node)
  const worn = classes(node).filter((one) => !theirClasses.includes(one) && !classes(root()).includes(one))
  if (worn.length) say('class', [...classes(root()), ...worn].join(' '))

  draft.edit(file, replace(page.text, node, made.text))
  for (const thing of each(guiseIn(node, variantsOf(draft, name)))) if (hasGuise(draft, { name, ...guiseOf(thing) })) wear(draft, file, key, thing)
  if (leadsBy(node)) leadFrom(draft, file, key, leadsBy(node))
  linkSheet(draft, file, homeOf(to.file))
  return left
}

// swapAll has a component stand wherever another one does, whose copies keep what they say. It answers what had no place in it: as
// saysOf lists it, with the file it stood in.
export function swapAll(draft, name, into) {
  const [one, other] = [name, into].map((it) => componentOf(draft, it))
  if (!one || !other || name === into) throw new Error(`There are no two components ${name} and ${into} on the board`)
  const left = []
  // One in another copy of it goes first: that one takes along what is in it.
  for (const { file, key } of copiesOf(draft, name).reverse()) {
    if (!draft.page(file).node(key)) continue
    if (!fits(draft, into, file)) throw new Error(`${into} is made of ${name}: it cannot stand in its place there`)
    left.unshift(...swapCopy(draft, file, key, into).map((it) => ({ ...it, component: into, file })))
  }
  return left
}

// mergeComponents does so and takes that one away: two components become one.
export function mergeComponents(draft, name, into) {
  const left = swapAll(draft, name, into)
  dropComponent(draft, name)
  return left
}
