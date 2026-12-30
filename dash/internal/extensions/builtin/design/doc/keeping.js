// keeping.js: what a copy of a component keeps when the component changes. The component is written anew for it, and what the
// copy says otherwise than the component did finds its place there: its words, icons, pictures and links, how many rows a list of
// it has, what somebody put into it, and what was styled on it. twins.js says where that is. What has no place is told by name.
import * as css from './css.js'
import { written } from './dress.js'
import { AROUND, isAround, linked, unlinked } from './linking.js'
import { attr, classes, cut, elements, insert, isText, outer, Page, replace, setAttr, texts, value, wordsOf } from './markup.js'
import { flat, saysOf, sortOf } from './says.js'
import { filled, isBareSlot, slotsOf } from './slots.js'
import { builtAs, partsOf, twinsOf, wordsTwins } from './twins.js'

// What a copy may say for itself, wherever it stands in it.
const OWN = ['src', 'srcset', 'alt', 'href', 'value', 'placeholder', 'checked', 'disabled', 'selected', 'title', 'aria-label', 'data-locked']
// What an icon is drawn with: that is of the drawing, and not of the place it stands in.
const DRAWN = /^(data-icon|viewbox|fill|stroke.*|xmlns.*)$/

// saysIn is what an element's style says, [name, value] of each, and asStyle is that as an attribute, null for nothing.
export const saysIn = (node) => css.inline(value(node, 'style') ?? '').items.filter((item) => item.kind === 'decl').map((decl) => [decl.name, written(decl)])
export const asStyle = (says) => says.map(([name, to]) => `${name}: ${to}`).join('; ') || null

// styled is the style of a copy after its component changed: what the copy says otherwise than the component did (was)
// stays, and the rest is as the component has it (now).
function styled(mine, was, now) {
  if (value(was, 'style') === value(now, 'style')) return value(mine, 'style')
  const [own, old] = [new Map(saysIn(mine)), new Map(saysIn(was))]
  const next = new Map(saysIn(now).filter(([name]) => own.has(name) || !old.has(name)))
  for (const [name, to] of own) if (old.get(name) !== to) next.set(name, to)
  return asStyle([...next])
}

// ---- a version of a component

// versionOf is a component, or a copy, as twins.js and says.js look at it: {page, root, isApart, slots}. Slots are looked past:
// what is in them is no part of the component.
export function versionOf(page) {
  const [root] = elements(page.root)
  const slots = slotsOf(root)
  const apart = new Set(slots.values())
  return { page, root, slots, isApart: (node) => apart.has(node) }
}

// goesTo says where in the component as it is now (made) each element of the one before is, by their keys. keys(node) is what an
// element is called on the component's own page, in either version.
export function goesTo(before, made, asOne) {
  return new Map([...twinsOf(versionOf(before), versionOf(made), { asOne })].map(([was, now]) => [was.key, now.key]))
}

// ---- lists

// Rows are built alike, and nothing but them is in a list. One that is on wears a class where the others have none.
const isRows = (page, rows, other, like) => rows.every((row) => builtAs(page, row, other, like) && (/^(li|tr|dt|dd|option|a|button)$/.test(row.tag) || !classes(row).length === !classes(like).length))
const isList = (page, node) => !isText(page.text, node) && !wordsOf(page.text, node).length

// listsOf are the lists of a copy that have another number of rows than those of its component: {mine, its}, the outermost.
export function listsOf(copy, was, twins) {
  const found = []
  const look = (node) => {
    const its = twins.get(node)
    if (its && !copy.isApart(node) && !was.isApart(its) && isList(copy.page, node) && isList(was.page, its)) {
      const [rows, theirs] = [elements(node), elements(its)]
      if (rows.length !== theirs.length && theirs.length && Math.max(rows.length, theirs.length) > 1 && isRows(was.page, theirs, was.page, theirs[0]) && isRows(copy.page, rows, was.page, theirs[0])) {
        found.push({ rows, theirs, mine: node, its })
        return
      }
    }
    if (node.tag !== 'svg' && !copy.isApart(node)) elements(node).forEach(look)
  }
  look(copy.root)
  return found
}

// evened gives a component as it was, and as it is now, as many rows in each list as a copy has in its own: a row more is built
// as the one before it. It answers both, and where its elements are now.
function evened(copy, before, made, goes) {
  const at = { before, made, goes: new Map(goes) }
  for (let turn = 0; turn < TURNS; turn++) {
    const was = versionOf(at.before)
    const twins = twinsOf(copy, was, { isNested: true })
    const lists = listsOf(copy, was, twins).filter(({ its }) => at.goes.has(its.key) && elements(at.made.node(at.goes.get(its.key))).length)
    if (!lists.length) return { ...at, twins }
    const same = sameRow(copy, at.made, at.goes, lists, twins)
    if (same) takeRow(at, same)
    else for (const list of lists) evenRows(at, list, twins)
  }
  return { ...at, twins: twinsOf(copy, versionOf(at.before), { isNested: true }) }
}

// joins notes that what two elements hold is one and the same, one of the component as it was and one of it now.
function joins(at, was, now) {
  for (const [mine, theirs] of twinsOf({ page: at.before, root: was }, { page: at.made, root: now })) at.goes.set(mine.key, theirs.key)
}

// takeRow has the component have had a row already that it has by now, and that the copy had put there: that is one, and no other.
function takeRow(at, { its, index, row }) {
  at.before = at.before.edit(insert(at.before.text, at.before.node(its.key), index, outer(at.made.text, row)))
  joins(at, elements(at.before.node(its.key))[index], row)
}

// evenRows gives a list of both the rows that the copy's has more, and takes out those that it has not.
function evenRows(at, { rows, theirs, its }, twins) {
  const met = rows.map((row) => (theirs.includes(twins.get(row)) ? twins.get(row).key : null))
  const more = new Map() // the row of the component behind which rows of the copy's own stand, null for before them all -> how many
  let last = null
  for (const key of met) {
    if (key === null) more.set(last, (more.get(last) ?? 0) + 1)
    else last = key
  }
  for (const [after, n] of more) addRows(at, its.key, { after, n, like: after ?? met.find(Boolean) ?? theirs.at(-1).key })
  const there = at.goes.get(its.key)
  for (const { key } of theirs.filter((row) => !met.includes(row.key))) {
    at.before = at.before.edit(cut(at.before.text, at.before.node(key)))
    if (at.goes.has(key) && elements(at.made.node(there)).length > 1) at.made = at.made.edit(cut(at.made.text, at.made.node(at.goes.get(key))))
    at.goes.delete(key)
  }
}

// addRows puts n rows behind one of a list (after, null for before them all), built as another is, like.
function addRows(at, list, { after, n, like }) {
  const there = at.goes.get(list)
  const isIn = (key) => key && at.made.node(key)?.parent.key === there
  const place = (page, parent, key) => (key === null ? 0 : elements(page.node(parent)).findIndex((node) => node.key === key) + 1)
  const now = at.made.node(isIn(at.goes.get(like)) ? at.goes.get(like) : elements(at.made.node(there)).at(-1).key)
  const index = place(at.before, list, after)
  const to = after !== null && !isIn(at.goes.get(after)) ? elements(at.made.node(there)).length : place(at.made, there, after === null ? null : at.goes.get(after))
  const [one, other] = [outer(at.before.text, at.before.node(like)), outer(at.made.text, now)].map((html) => Array(n).fill(html).join('\n'))
  at.before = at.before.edit(insert(at.before.text, at.before.node(list), index, one))
  at.made = at.made.edit(insert(at.made.text, at.made.node(there), to, other))
  for (let i = 0; i < n; i++) joins(at, elements(at.before.node(list))[index + i], elements(at.made.node(there))[to + i])
}
const TURNS = 24 // lists that stand in rows of others, and rows that both have

// sameRow is a row that the copy has more than its component had, and that is in the component by now: {its, index, row}, its being
// the list as it was and index the place there. null for none.
function sameRow(copy, made, goes, lists, twins) {
  const old = new Set(goes.values())
  for (const { rows, theirs, its } of lists) {
    const fresh = elements(made.node(goes.get(its.key))).filter(({ key }) => !old.has(key))
    for (const [i, mine] of rows.entries()) {
      if (theirs.includes(twins.get(mine))) continue
      const said = texts(copy.page.text, mine)
      const row = said && fresh.find((one) => texts(made.text, one) === said)
      if (row) return { its, row, index: theirs.indexOf(twins.get(rows.slice(0, i).findLast((one) => theirs.includes(twins.get(one))))) + 1 }
    }
  }
  return null
}

// ---- what is the copy's own

// facesIn is the HTML of some words without the words: they are of the same faces where it is the same.
const facesIn = (html) => html.replace(/[^<>]+(?=<|$)/g, '').replace(/\s[^<>]*(?=>)/g, '')
const PIECE = /<[^>]*>|[^<]+/g

// piecesOf are the edits that have words of a copy stand in the place of others, a piece at a time, so that the rest of them
// follows; null where they have not the same faces.
function piecesOf(mine, its, now) {
  if (facesIn(mine.said) !== facesIn(its.said) || facesIn(its.said) !== facesIn(now.said)) return null
  const [own, old] = [mine, its].map(({ said }) => said.match(PIECE) ?? [])
  return [...now.said.matchAll(PIECE)].flatMap(([piece], i, all) => {
    if (piece[0] === '<' || flat(own[i]) === flat(old[i])) return []
    const start = now.start + all[i].index + piece.length - piece.trimStart().length
    return [{ start, end: start + piece.trim().length, text: own[i].trim() }]
  })
}

const isBareSpan = ({ tag, attrs }) => tag === 'span' && !attrs.length
// asWords is the edit that has words stand where others do (next). Among other things of an element, those in several faces get a
// tag of their own, for each piece would be a thing by itself where the element puts them in a row; and such a tag goes with its
// faces. isApart says that the copy has them in one already, in the very element that they stand in.
function asWords(next, html, isApart) {
  if (!next.whole || (isApart && /</.test(html))) return { start: next.start, end: next.end, text: /</.test(html) ? `<span>${html}</span>` : html }
  const isForFaces = isBareSpan(next.node) && /</.test(next.said) && !/</.test(html)
  return isForFaces ? { start: next.node.start, end: next.node.end, text: html } : { start: next.start, end: next.end, text: html }
}

// ownDrawing says that an icon of a copy shows something else than that of its component.
const drawing = ({ text }, node) => flat(text.slice(node.open, node.close))
export const ownDrawing = (copy, mine, before, its) => drawing(copy, mine) !== drawing(before, its) || value(mine, 'data-icon') !== value(its, 'data-icon')

// asDrawn is an icon of a copy in the place of another: as large as that one, and with its classes, but where the copy says otherwise.
export function asDrawn(copy, mine, its, now) {
  let page = Page.of(outer(copy.text, mine))
  const root = () => elements(page.root)[0]
  for (const name of new Set([...mine.attrs, ...now.attrs].map((one) => one.name))) {
    if (DRAWN.test(name) || (value(mine, name) !== value(its, name) && attr(mine, name))) continue
    page = page.edit(setAttr(page.text, root(), name, value(now, name)))
  }
  return page.text
}

// Keeper has one copy keep what is its own: copy, was and now are versions of the thing, now the one that is made for it.
class Keeper {
  constructor({ made, before, goes }, page, node) {
    this.copy = versionOf(unlinked(outer(page.text, node), elements(before.root)[0]))
    const even = evened(this.copy, before, made, goes)
    this.was = versionOf(even.before)
    this.now = versionOf(even.made)
    this.made = even.made
    this.goes = even.goes
    this.twins = even.twins // an element of the copy -> the one of the component as it was
    this.origins = new Map([...this.twins].map(([mine, its]) => [its.key, mine]))
    this.lost = []
    this.fills = new Map() // an element that is made -> what the copy has in it, whatever that is
  }

  // place is where an element of the component as it was is now.
  place = (its) => (its && this.goes.has(its.key) ? this.now.page.node(this.goes.get(its.key)) : null)
  edit = (edits) => (this.made = this.made.edit(edits))

  // loses tells of all that an element of the copy says.
  loses(node, isAll = false) {
    const kids = isAll ? elements(node) : [node]
    const said = isAll && isText(this.copy.page.text, node) ? saysOf(this.copy.page, node) : kids.flatMap((kid) => saysOf(this.copy.page, kid))
    this.lost.push(...said)
  }

  keep() {
    this.slots()
    this.says()
    const more = this.adds()
    this.icons()
    for (const [mine, its] of this.twins) this.wears(mine, its, this.place(its))
    for (const [mine, there] of more) this.wears(mine, null, there)
    this.links()
    for (const [key, html] of this.fills) this.made = filled(this.made, key, html)
    return { html: linked(this.made).text, lost: this.lost }
  }

  // ---- what somebody put into it

  slots() {
    const { copy, was, now } = this
    const inner = ({ page }, node) => page.text.slice(node.open, node.close)
    const apart = [copy, was, now].map(({ slots }) => new Set(slots.values()))
    for (const [name, there] of now.slots) {
      const its = [...this.goes].find(([, key]) => key === there.key)?.[0]
      const mine = copy.slots.get(name) ?? this.origins.get(its)
      if (!mine) continue
      // What was no slot before is filled with what the copy has there by now.
      this.fills.set(there.key, inner(copy, mine))
      apart[0].add(mine)
      if (its) apart[1].add(was.page.node(its))
    }
    const taken = new Set([...now.slots.keys()].map((name) => copy.slots.get(name)))
    for (const mine of copy.slots.values()) {
      const its = this.twins.get(mine)
      const there = this.place(its)
      if (taken.has(mine) || (there && this.fills.has(there.key))) continue
      if (isBareSlot(copy.page, mine) || (its && flat(inner(copy, mine)) === flat(inner(was, its)))) continue
      if (there) {
        this.fills.set(there.key, inner(copy, mine))
        apart[2].add(there)
      } else this.loses(mine, true)
    }
    ;[copy, was, now].forEach((one, i) => (one.isApart = (node) => apart[i].has(node)))
    const isWithin = (node, set) => !!node.parent && (set.has(node.parent) || isWithin(node.parent, set))
    for (const mine of [...this.twins.keys()]) if (isWithin(mine, apart[0]) || isWithin(this.twins.get(mine), apart[1])) this.twins.delete(mine)
  }

  // ---- its words

  says() {
    const { copy, was, now } = this
    const [mine, its, theirs] = [copy, was, now].map((one) => saysOf(one.page, one.root, one.isApart).filter(({ sort }) => sort === 'words'))
    const goes = new Map(partsOf(was.root, was.isApart).flatMap((node) => (this.place(node) ? [[node, this.place(node)]] : [])))
    const [met, next] = [wordsTwins(mine, its, this.twins), wordsTwins(its, theirs, goes)]
    this.words = { mine, met }
    const edits = []
    this.said = [] // where such words stand now: what is in them is the copy's
    for (const one of mine) {
      const old = met.get(one)
      const there = old && next.get(old)
      one.place = there ?? null
      if (old && flat(one.said) === flat(old.said)) continue
      const pieces = there && piecesOf(one, old, there)
      if (pieces) edits.push(...pieces)
      else if (there) {
        edits.push(asWords(there, one.said, isBareSpan(one.node) && !this.twins.has(one.node) && there.node === this.place(old.node)))
        this.said.push(there)
      } else if (old) this.lost.push(one)
    }
    // Words that the copy has taken out of one element stay out of it.
    for (const old of its) {
      const node = this.origins.get(old.node.key)
      if (![...met.values()].includes(old) && node && old.whole && !/\S/.test(copy.page.text.slice(node.open, node.close)) && next.has(old)) edits.push({ start: next.get(old).start, end: next.get(old).end, text: '' })
    }
    this.edit(edits)
  }

  // ---- what it has more than its component

  // adds brings what somebody put into the copy beside what its component has, and answers what stands there by itself: [mine, there].
  adds() {
    const { copy, twins, words } = this
    const [there, more] = [new Set(this.goes.values()), []]
    const isIn = (node, { start, end, node: own }) => node !== own && node.start >= start && node.end <= end
    const holds = (node) => partsOf(node, copy.isApart).some((one) => twins.has(one)) || words.mine.some((one) => words.met.has(one) && (one.node === node || (one.node.start >= node.start && one.node.end <= node.end)))
    const isKnown = (one) => saysOf(this.now.page, this.now.root).some(({ sort, said }) => sort === 'words' && flat(said) === flat(one.said))
    for (const one of words.mine) if (!words.met.has(one) && twins.has(one.node) && !isKnown(one)) this.lost.push(one)
    const last = new Map() // such a thing -> the key of what is made of it
    const look = (node, parent) => {
      if (twins.has(node) || holds(node)) {
        if (node.tag !== 'svg' && !copy.isApart(node)) elements(node).forEach((kid) => look(kid, twins.has(node) ? node : parent))
        return
      }
      if (words.mine.some((one) => isIn(node, one))) return
      const at = this.beside(node, parent, last)
      if (!at) return this.loses(node)
      // It is there by now: the component has got the same.
      const own = elements(at.in).find((kid) => !there.has(kid.key) && builtAs(copy.page, node, this.made, kid) && texts(copy.page.text, node) === texts(this.made.text, kid))
      if (own) {
        there.add(own.key)
        const [these, those] = [partsOf(node), partsOf(own)]
        if (these.length === those.length) these.forEach((one, i) => more.push([one, those[i]]))
        return
      }
      const known = new Set(this.made.keys.keys())
      const html = outer(copy.page.text, node)
      // Before words that have no tag of their own.
      const isFirst = !elements(at.in).length && at.in.close > at.in.open && !/\S/.test(copy.page.text.slice(node.parent.open, node.start))
      this.edit(isFirst ? [{ start: at.in.open, end: at.in.open, text: `${html} ` }] : insert(this.made.text, at.in, at.index, html))
      const made = [...this.made.keys].find(([key]) => !known.has(key))
      if (made) last.set(node, made[0])
    }
    look(copy.root, null)
    return more
  }

  // beside is where something goes that the copy alone has: {in, index}, by the thing before it, or else the one behind it, wherever
  // that is now; null for nowhere. last has what came there by itself already.
  beside(node, parent, last) {
    const siblings = elements(node.parent)
    const i = siblings.indexOf(node)
    const now = (kid) => this.made.node(last.get(kid) ?? this.place(this.twins.get(kid))?.key)
    const takes = (one) => one && !one.alone && !one.svg && !this.fills.has(one.key) && !this.now.isApart(one) && (one.type === 'element' ? one : null)
    const [before, behind] = [siblings.slice(0, i).findLast(now), siblings.slice(i + 1).find(now)].map((kid) => kid && now(kid))
    const near = [before, behind].find((one) => one && takes(one.parent))
    if (near) return { in: near.parent, index: elements(near.parent).indexOf(near) + (near === before ? 1 : 0) }
    const within = takes(parent && this.made.node(this.place(this.twins.get(parent))?.key))
    return within ? { in: within, index: Infinity } : null
  }

  // ---- what its elements say of themselves

  icons() {
    for (const [mine, its] of this.twins) {
      if (sortOf(mine) !== 'icon' || !ownDrawing(this.copy.page, mine, this.was.page, its)) continue
      const there = this.place(its)
      const now = there && this.made.node(there.key)
      if (now) this.edit(replace(this.made.text, now, asDrawn(this.copy.page, mine, its, now)))
      else this.lost.push({ sort: 'icon', node: mine })
      this.twins.delete(mine)
    }
  }

  // wears has an element say of itself what the copy's says otherwise than the component's did, its: of one that the component
  // never had, all that a copy may say for itself.
  wears(mine, its, there) {
    if (!there) return this.leaves(mine, its)
    const isTop = mine === this.copy.root
    const node = () => this.made.node(there.key)
    if (!node() || this.said.some(({ start, end }) => there.start >= start && there.end <= end)) return undefined
    // A copy in it that is one of another component by now looks as that does.
    const isOther = !isTop && !!its && value(its, 'data-component') !== value(node(), 'data-component')
    const names = (its ? [...mine.attrs, ...its.attrs] : mine.attrs.filter(({ name }) => name.startsWith('data-'))).map(({ name }) => name)
    for (const name of new Set([...OWN, ...(isTop ? ['id', 'data-name'] : []), ...(isOther ? [] : names)])) {
      if (/^(class|style|data-component|data-slot)$/.test(name)) continue
      const [own, old] = [attr(mine, name), its && attr(its, name)]
      if (its ? own?.value !== old?.value : own) this.edit(setAttr(this.made.text, node(), name, own ? own.value : null))
    }
    if (isOther) return undefined
    const style = its ? styled(mine, its, node()) : (value(mine, 'style') ?? value(node(), 'style'))
    if (style !== value(node(), 'style')) this.edit(setAttr(this.made.text, node(), 'style', style))
    const [own, old, now] = [classes(mine), its ? classes(its) : [], classes(node())]
    const more = own.filter((name) => !now.includes(name) && (its ? !old.includes(name) : isTop))
    // It may wear one class for another, as utilities are.
    const less = more.length ? old.filter((name) => !own.includes(name)) : []
    if (more.length) this.edit(setAttr(this.made.text, node(), 'class', [...now.filter((name) => !less.includes(name)), ...more].join(' ') || null))
    return undefined
  }

  // leaves tells of what an element of the copy says itself that has no twin any more. Where its words went, there its link goes.
  leaves(mine, its) {
    const isOwn = (name) => !!value(mine, name) && value(mine, name) !== value(its, name)
    if (isOwn('src')) this.lost.push({ sort: 'picture', node: mine })
    if (sortOf(mine) === 'field' && (isOwn('value') || isOwn('placeholder'))) this.lost.push({ sort: 'field', node: mine })
    const address = [AROUND, 'href'].filter(isOwn).map((name) => value(mine, name)).find((to) => !/^#?$/.test(to))
    if (address) this.leads(mine, address)
  }

  leads(mine, address) {
    const said = this.words.mine.find((one) => one.place && one.node.start >= mine.start && one.node.end <= mine.end)
    const there = said && this.made.node((said.place.press ?? said.place.node).key)
    if (there) this.edit(setAttr(this.made.text, there, there.tag === 'a' ? 'href' : AROUND, address))
    else this.lost.push({ sort: 'link', node: mine, address })
  }

  // links has what stands in a link of the copy's own lead where that does.
  links() {
    for (const node of partsOf(this.copy.root, this.copy.isApart)) {
      if (this.twins.has(node) || !isAround(node)) continue
      const there = this.place(this.twins.get(elements(node)[0]))
      const now = there && this.made.node(there.key)
      if (now) this.edit(setAttr(this.made.text, now, AROUND, value(node, 'href') ?? '#'))
    }
  }
}

// kept is a component's markup (made) for a copy, an element of a page, with all that is the copy's own. before is the component as
// the copy followed it, and goes where its elements are now (goesTo). It answers {html, lost}: lost is what had no place, as saysOf
// lists it, and links.
export const kept = (component, page, node) => new Keeper(component, page, node).keep()
