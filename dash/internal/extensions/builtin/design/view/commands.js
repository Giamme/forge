// commands.js: what a person can do to what is picked, by a key, the menu under the right button, the
// palette or a control: each command once, with the words, the key and when it is there.
import { union } from '../~kit/snap.js'
import { contentHeight, drop, flowOf, holderOf, isFree, lift, setSizing, settle, shift } from '../doc/box.js'
import { pack, unpack } from '../doc/carry.js'
import { addFrame, beside, copyFrame, copyOf, group, isLocked, linkTo, locksOf, moveTo, removeAll, setAttribute, setLocked, ungroup } from '../doc/edit.js'
import { elements, outer, takes, value } from '../doc/markup.js'
import { onElement, rulesOf, said } from '../doc/style.js'
import { edit, make } from './copies.js'
import { addAt, FRAME, letGo, placeAt, put, stand, write } from './gestures.js'
import { editable, tops } from './studio.js'

export const PRESETS = [
  { title: 'Phone', width: 390, height: 844, icon: 'smartphone' },
  { title: 'Large phone', width: 412, height: 915, icon: 'smartphone' },
  { title: 'Tablet', width: 834, height: 1194, icon: 'tablet' },
  { title: 'Laptop', width: 1280, height: 800, icon: 'laptop' },
  { title: 'Desktop', width: 1440, height: 1024, icon: 'monitor' },
  { title: 'Large desktop', width: 1920, height: 1080, icon: 'monitor' },
]

const named = (studio, items, more = 'things') => (items.length === 1 ? studio.called(items[0]) : `${items.length} ${more}`)
const picks = (frame, keys) => keys.map((key) => ({ frame: frame.id, key }))

// ---- frames and elements

export function remove(studio) {
  const { items, frames } = studio
  if (frames.length) return studio.act(`Delete ${frames.length === 1 ? frames[0].title || frames[0].id : `${frames.length} frames`}`, (draft) => frames.forEach((frame) => draft.dropFrame(frame.id)), { pick: () => [] })
  const files = Map.groupBy(items, (item) => item.file)
  // What stood beside it is picked next, so that the keys go on.
  const [first] = tops(items)
  const next = items.length === 1 ? (elements(first.node.parent).find((n, i, all) => all[i - 1] === first.node) ?? elements(first.node.parent).find((n, i, all) => all[i + 1] === first.node)) : null
  return studio.act(`Delete ${named(studio, items)}`, (draft) => files.forEach((list, file) => removeAll(draft, file, list.map((item) => item.key))), { pick: () => (next ? picks(first.frame, [next.key]) : []) })
}

export function duplicate(studio) {
  const { frames } = studio
  if (frames.length) return studio.act(`Copy ${frames.length === 1 ? frames[0].title || frames[0].id : `${frames.length} frames`}`, (draft) => frames.map((frame) => copyFrame(draft, frame.id)), { pick: (ids) => ids.map((frame) => ({ frame })) })
  const items = tops(studio.items)
  const [{ frame, file, view }] = items
  const free = items.every((item) => isFree(view, item.key))
  const held = items.map(studio.hold)
  return studio.act(
    `Copy ${named(studio, items)}`,
    (draft) => {
      const made = copyOf(draft, file, items.map((item) => item.key))
      if (free) held.forEach((h, i) => shift(draft, { ...h, key: made[i] }, { x: 16, y: 16 }, 'element'))
      return made
    },
    { pick: (made) => picks(frame, made) },
  )
}

// boxed puts what is picked into a new box; row has the box lay it out, as it stands now.
export function boxed(studio, { row = false } = {}) {
  const items = tops(studio.items)
  const [{ frame, file, view, page, key }] = items
  const boxes = items.map((item) => view.box(item.key))
  const all = union(boxes)
  const keys = items.map((item) => item.key)
  const flow = flowOf(view, holderOf(view, key))
  const free = items.some((item) => isFree(view, item.key))
  const across = boxes.length > 1 ? boxes.every((b, i) => i === 0 || b.x >= boxes[i - 1].x + boxes[i - 1].width - 1) : flow.along === 'x'
  const gaps = boxes.slice(1).map((b, i) => (across ? b.x - boxes[i].x - boxes[i].width : b.y - boxes[i].y - boxes[i].height))
  const gap = gaps.length ? Math.max(0, Math.round(gaps.reduce((a, b) => a + b, 0) / gaps.length)) : 0
  const lay = `display: flex; ${across ? '' : 'flex-direction: column; '}gap: ${gap}px${across ? '; align-items: center' : ''}`
  const words = []
  if (free) words.push('position: absolute', 'left: 0', 'top: 0')
  if (row) words.push(lay)
  else if (free) words.push(`width: ${Math.round(all.width)}px`, `height: ${Math.round(all.height)}px`)
  else if (!free && flow.kind === 'flex' && beside(page, keys) && keys.length > 1) words.push(lay)
  const title = `${row ? 'Lay out' : 'Group'} ${named(studio, items)}`
  if (!free) return studio.act(title, (draft) => group(draft, file, keys, words.length ? `<div style="${words.join('; ')}">` : '<div>'), { pick: (made) => picks(frame, [made]) })
  const draft = studio.board.draft()
  const made = group(draft, file, keys, `<div style="${words.join('; ')}">`)
  if (row) for (const item of items) drop(draft, studio.hold(item))
  studio.board.show(draft)
  const drawn = studio.canvas.viewOf(frame.id)
  settle(draft, drawn, made, all)
  if (!row) {
    studio.board.show(draft)
    const again = studio.canvas.viewOf(frame.id)
    items.forEach((item, i) => isFree(view, item.key) && settle(draft, again, item.key, boxes[i]))
  }
  return studio.commit(draft, title, { picks: picks(frame, [made]) })
}

export function unboxed(studio) {
  const items = tops(studio.items)
  const [{ frame, file, view }] = items
  const inner = items.flatMap((item) => elements(item.node).filter((kid) => isFree(view, kid.key)).map((kid) => ({ key: kid.key, box: view.box(kid.key) })))
  const draft = studio.board.draft()
  const made = items.flatMap((item) => ungroup(draft, file, item.key))
  if (inner.length) {
    studio.board.show(draft)
    const drawn = studio.canvas.viewOf(frame.id)
    for (const { key, box } of inner) settle(draft, drawn, key, box)
  }
  return studio.commit(draft, `Ungroup ${named(studio, items)}`, { picks: picks(frame, made) })
}

// order moves what is picked among its neighbours: 1 to come later, which is in front, -1 to come before.
export function order(studio, by, { far = false } = {}) {
  const items = tops(studio.items)
  const [{ file, frame, node }] = items
  const kids = elements(node.parent)
  const at = items.map((item) => kids.indexOf(item.node))
  const index = by > 0 ? (far ? kids.length : Math.min(kids.length, Math.max(...at) + 2)) : far ? 0 : Math.max(0, Math.min(...at) - 1)
  return studio.act(`Move ${named(studio, items)} ${by > 0 ? 'forward' : 'back'}`, (draft) => moveTo(draft, file, items.map((item) => item.key), node.parent.key, index), { pick: () => picks(frame, items.map((item) => item.key)) })
}

// nudge moves what is picked with the arrows: a free thing or a frame by pixels, one in the flow past its
// neighbour, where the arrow goes the way the neighbours do.
export function nudge(studio, x, y) {
  const { frames, items } = studio
  if (frames.length) return studio.act('Move frames', (draft) => frames.forEach((frame) => draft.set(frame.id, { x: frame.x + x, y: frame.y + y })), { join: `nudge ${frames.map((f) => f.id)}` })
  const mine = tops(items.filter(({ node }) => !isLocked(node)))
  if (!mine.length) return undefined
  const [{ view, key }] = mine
  if (mine.every((item) => isFree(view, item.key))) return studio.act(`Move ${named(studio, mine)}`, (draft) => mine.forEach((item) => shift(draft, studio.hold(item), { x, y })), { join: `nudge ${mine.map((i) => i.key)}` })
  const flow = flowOf(view, holderOf(view, key))
  const by = flow.along === 'x' ? x : y
  return by ? order(studio, by > 0 !== flow.back ? 1 : -1) : undefined
}

// align lines up what is picked: things that stand free with each other or with what one stands in, frames
// with each other, one thing in the flow by how its box holds it.
export function align(studio, axis, where) {
  const [from, size] = axis === 'x' ? ['x', 'width'] : ['y', 'height']
  const part = { start: 0, center: 0.5, end: 1 }[where]
  const to = (box, all) => Math.round(all[from] + (all[size] - box[size]) * part - box[from])
  const { frames } = studio
  if (frames.length > 1) {
    const all = union(frames)
    return studio.act('Align frames', (draft) => frames.forEach((f) => draft.set(f.id, { [from]: f[from] + to(f, all) })))
  }
  const items = tops(studio.items)
  const [{ view, node, page }] = items
  const free = items.filter((item) => isFree(view, item.key))
  const all = free.length > 1 ? union(free.map((item) => view.box(item.key))) : view.box((node.parent === page.root ? page.body : node.parent).key)
  return studio.act(`Align ${named(studio, items)}`, (draft) => {
    for (const item of items) {
      if (free.includes(item)) shift(draft, studio.hold(item), { [from]: to(view.box(item.key), all) })
      else studio.dress(draft, inFlow(studio.hold(item), axis, where), [item])
    }
  })
}

function inFlow({ flow, style }, axis, where) {
  const edge = { start: 'flex-start', center: 'center', end: 'flex-end' }[where]
  if (flow.kind === 'grid') return { [axis === 'x' ? 'justify-self' : 'align-self']: where }
  if (flow.kind === 'flex' && flow.along !== axis) return { 'align-self': edge }
  // Along the way its neighbours go, the room beside it moves it.
  const [near, far] = axis === 'x' ? ['margin-left', 'margin-right'] : ['margin-top', 'margin-bottom']
  const values = { [near]: where === 'start' ? null : 'auto', [far]: where === 'end' ? null : where === 'center' ? 'auto' : null }
  if (flow.kind === 'block' && axis === 'x' && where !== 'start' && !/^inline/.test(style.display)) values.width = 'fit-content'
  return values
}

// tidy sets things or frames the same way apart, along the axis they are strung on.
export function tidy(studio, axis = null) {
  const { frames } = studio
  const items = frames.length ? [] : tops(studio.items).filter((item) => isFree(item.view, item.key))
  const things = frames.length ? frames.map((f) => ({ box: f, frame: f })) : items.map((item) => ({ box: item.view.box(item.key), item }))
  if (things.length < 3) return undefined
  const all = union(things.map((t) => t.box))
  const [from, size] = (axis ?? (all.width > all.height ? 'x' : 'y')) === 'x' ? ['x', 'width'] : ['y', 'height']
  things.sort((a, b) => a.box[from] - b.box[from])
  const gap = (all[size] - things.reduce((sum, t) => sum + t.box[size], 0)) / (things.length - 1)
  return studio.act(`Space ${things.length} ${frames.length ? 'frames' : 'things'} evenly`, (draft) => {
    let at = all[from]
    for (const { box, frame, item } of things) {
      const to = Math.round(at)
      if (frame) draft.set(frame.id, { [from]: to })
      else shift(draft, studio.hold(item), { [from]: to - box[from] })
      at += box[size] + gap
    }
  })
}

// free takes what is picked out of the flow where it stands, or puts it back in.
export function free(studio) {
  const items = tops(studio.items)
  const [{ frame, view }] = items
  if (items.every((item) => isFree(view, item.key))) return studio.act(`Put ${named(studio, items)} back in the flow`, (draft) => items.forEach((item) => drop(draft, studio.hold(item))))
  const boxes = items.map((item) => view.box(item.key))
  const draft = studio.board.draft()
  for (const item of items) lift(draft, studio.hold(item))
  return stand(studio.canvas, draft, frame, items.map((item) => item.key), boxes, `Lift ${named(studio, items)} out of the flow`)
}

export const isHidden = ({ view, key }) => view.style(key)?.display === 'none'

// hide has an element not shown, or shown again as it was.
export function hide(studio, items = studio.items) {
  const hidden = items.every(isHidden)
  return studio.act(`${hidden ? 'Show' : 'Hide'} ${named(studio, items)}`, (draft) => {
    for (const { file, key, node } of items) {
      const own = /(?:^|;)\s*display:\s*([^;]+)/.exec(value(node, 'style') ?? '')?.[1].trim()
      const kept = value(node, 'data-shown')
      if (!hidden && own && own !== 'none') setAttribute(draft, file, key, 'data-shown', own)
      onElement(draft, file, key, { display: hidden ? kept : 'none' })
      if (hidden && kept) setAttribute(draft, file, key, 'data-shown', null)
    }
  })
}

// lock has the pointer go past an element and what is in it, and an AI leave it alone; or takes that back.
export const allLocked = (items) => items.length > 0 && items.every(({ node }) => isLocked(node))
export function lock(studio, items = studio.items) {
  const locked = allLocked(items)
  return studio.act(`${locked ? 'Unlock' : 'Lock'} ${named(studio, items)}`, (draft) => {
    for (const { file, key, node } of items) {
      if (!locked) setLocked(draft, file, key, true)
      else for (const one of locksOf(node)) setLocked(draft, file, one.key, false)
    }
  })
}

// atSize shows the page of a frame at another size too, in a frame beside it.
export function atSize(studio, frame, { title, width, height }) {
  const name = frame.title || frame.id
  return studio.act(`${name} as ${title.toLowerCase()}`, (draft) => copyFrame(draft, frame.id, { same: true, width, height, title: `${name}, ${title.toLowerCase()}`.slice(0, 80) }), { pick: (id) => [{ frame: id }] })
}

// fitHeight makes a frame as high as what its page holds.
export function fitHeight(studio, frames = studio.frames) {
  return studio.act(`Fit ${frames.length === 1 ? frames[0].title || frames[0].id : 'frames'} to what is in it`, (draft) => {
    for (const frame of frames) draft.set(frame.id, { height: contentHeight(studio.canvas.viewOf(frame.id)) })
  })
}

// hug has what is picked take the size of what is in it, along the ways a side of it stands for: "e", "se".
export function hug(studio, side) {
  const { one, frames } = studio
  if (!one) return frames.length && /[ns]/.test(side) ? fitHeight(studio) : undefined
  const held = studio.hold(one)
  const axes = [/[ew]/.test(side) && 'x', /[ns]/.test(side) && 'y'].filter(Boolean)
  return studio.act(`Fit ${studio.called(one)} to what is in it`, (draft) => axes.forEach((axis) => setSizing(draft, held, axis, 'hug', null, studio.entry(held.rules))))
}

// ---- the clipboard

const OURS = 'application/x-forge-design'
// What was copied last, by type: a menu cannot reach the system's clipboard, and some browsers hand back from
// it only the text.
let kept = new Map()
export const hasCopied = () => kept.size > 0

export function copy(studio, data = null) {
  const said = copied(studio)
  if (!said) return false
  kept = said
  if (data) for (const [type, text] of said) data.setData(type, text)
  else studio.bridge.ui.copy({ text: said.get('text/plain') }).catch(() => {})
  return true
}

function copied({ frames, items, board }) {
  const as = (own, text) => new Map([[OURS, JSON.stringify(own)], ['text/plain', text]])
  if (frames.length) return as({ frames: frames.map((frame) => ({ ...frame, html: board.text(frame.file) })) }, frames.map((frame) => board.text(frame.file)).join('\n'))
  const mine = tops(items)
  if (!mine.length) return null
  const [{ view, page }] = mine
  return as(pack(view, mine.map((item) => item.key)), mine.map((item) => outer(page.text, item.node)).join('\n'))
}

const PICTURES = { 'image/png': 'png', 'image/jpeg': 'jpg', 'image/webp': 'webp', 'image/gif': 'gif', 'image/svg+xml': 'svg', 'image/avif': 'avif' }
export const pictures = (data) => [...(data?.files ?? [])].filter((file) => PICTURES[file.type])
export const extensionOf = (file) => PICTURES[file.type]

// paste puts what was copied beside what is picked, into it, or with an event of the pointer where that is.
export async function paste(studio, data = null, event = null) {
  const files = pictures(data)
  if (files.length) return studio.canvas.onpictures(files, event)
  const text = data ? data.getData('text/plain') : (kept.get('text/plain') ?? '')
  const own = data?.getData(OURS) || (text === kept.get('text/plain') ? kept.get(OURS) : '')
  const packed = own ? JSON.parse(own) : null
  const at = event && studio.canvas.stage.world(event)
  if (packed?.frames) return pasteFrames(studio, packed.frames, at)
  const html = packed ? packed.html : htmlOf(text)
  if (!html) return undefined
  if (!packed && /^<!doctype|^<html/i.test(html)) return pasteFrames(studio, [{ title: titleOf(html), width: 1280, height: 800, html }], at)
  return add(studio, { title: 'what was copied', html, unpack: packed && ((...place) => unpack(...place, packed)) }, { title: 'Paste', event })
}

function pasteFrames(studio, frames, at) {
  const from = at && union(frames.map((frame) => ({ x: 0, y: 0, ...frame })))
  const place = ({ x = 0, y = 0 }) => (at ? { x: Math.round(at.x + x - from.x), y: Math.round(at.y + y - from.y) } : {})
  const title = `Paste ${frames.length === 1 ? frames[0].title || 'a frame' : `${frames.length} frames`}`
  return studio.act(title, (draft) => frames.map((frame) => addFrame(draft, { title: frame.title, width: frame.width, height: frame.height, html: frame.html, note: frame.note, ...place(frame) })), { pick: (ids) => ids.map((frame) => ({ frame })) })
}

const titleOf = (html) => /<title>([^<]*)<\/title>/i.exec(html)?.[1].trim() || 'Pasted page'
const htmlOf = (text) => {
  const said = text.trim()
  if (!said || said.startsWith('<')) return said
  const words = said.replace(/&/g, '&amp;').replace(/</g, '&lt;')
  return `<p>${words.replace(/\n+/g, '<br />')}</p>`
}

function newFrameOf(studio, thing, title) {
  const { x, y, width, height } = studio.canvas.stage.seen()
  const at = { x: Math.round(x + (width - FRAME.width) / 2), y: Math.round(y + (height - FRAME.height) / 2) }
  return studio.act(
    title,
    (draft) => {
      const id = addFrame(draft, { title: `Frame ${studio.board.frames.length + 1}`, ...at, ...FRAME })
      const { file } = draft.data.frames.find((frame) => frame.id === id)
      return write(draft, file, null, Infinity, thing).map((key) => ({ frame: id, key }))
    },
    { pick: (made) => made },
  )
}

// target is where a new thing goes: into the box that is picked when it holds others, after a thing that does
// not, or at the end of the frame's page.
export function target(studio) {
  const { one, frames } = studio
  const frame = one?.frame ?? frames[0] ?? (studio.board.frames.length === 1 ? studio.board.frames[0] : null)
  const page = frame && studio.board.page(frame.file)
  if (!page) return null
  const at = (parent, index) => ({ frame, file: frame.file, parent: parent.key, index })
  if (!one) return at(page.body, Infinity)
  if (takes(page.text, one.node) && elements(one.node).length) return at(one.node, Infinity)
  return at(one.node.parent, elements(one.node.parent).indexOf(one.node) + 1)
}

// add puts a new thing (gestures.js) where the next one goes, or where the pointer is; on a page that lays
// nothing out, near its top left corner.
export function add(studio, thing, { title = `Add ${thing.title.toLowerCase()}`, event = null } = {}) {
  const { canvas, board } = studio
  const spot = event && placeAt(canvas, event)
  const place = spot ?? target(studio)
  if (place && thing.fits && !thing.fits(place.file)) throw new Error('A component cannot stand in itself')
  if (spot) return letGo(canvas, spot, { to: canvas.stage.world(event) }, thing, title)
  if (!place) return newFrameOf(studio, thing, title)
  const { frame, file, parent } = place
  const view = canvas.viewOf(frame.id)
  if (!studio.one && flowOf(view, parent).kind === 'block' && elements(board.page(file).body).every((node) => isFree(view, node.key))) {
    const p = { x: frame.x + 24, y: frame.y + 24 }
    return put(canvas, { frame, p }, thing, p, title)
  }
  return addAt(studio, place, thing, title)
}

// ---- going about

// What is locked is picked in the layers only.
const loose = (node) => elements(node).filter((kid) => !isLocked(kid))

export function selectAll(studio) {
  const { one, frames, board } = studio
  const all = (frame, node) => studio.pick(picks(frame, loose(node).map((kid) => kid.key)))
  if (one) return all(one.frame, one.node.parent)
  if (frames.length === 1) return all(frames[0], board.page(frames[0].file).body)
  return studio.pick(board.frames.map((frame) => ({ frame: frame.id })))
}

const up = (studio) => {
  const { one } = studio
  if (!one) return studio.pick([])
  const parent = one.node.parent
  return studio.pick([{ frame: one.frame.id, key: parent && parent !== one.page.body && parent !== one.page.root && parent.tag !== 'html' ? parent.key : null }], { show: true })
}
const down = (studio) => {
  const { one, frames, board, canvas } = studio
  if (one && editable(one)) return isLocked(one.node) ? undefined : canvas.words(one, null, { all: true })
  const kid = one ? loose(one.node)[0] : frames[0] && loose(board.page(frames[0].file).body)[0]
  return kid && studio.pick([{ frame: (one?.frame ?? frames[0]).id, key: kid.key }], { show: true })
}
const next = (studio, by) => {
  const { one, frames, board } = studio
  if (one) {
    const kids = elements(one.node.parent).filter((kid) => kid === one.node || !isLocked(kid))
    return studio.pick([{ frame: one.frame.id, key: kids[(kids.indexOf(one.node) + by + kids.length) % kids.length].key }], { show: true })
  }
  const at = board.frames.indexOf(frames[0])
  return studio.pick([{ frame: board.frames[(at + by + board.frames.length) % board.frames.length].id }], { show: true })
}

// ---- a style to take along

const STYLES = ['color', 'background', 'background-color', 'border', 'border-width', 'border-style', 'border-color', 'border-radius', 'box-shadow', 'opacity', 'padding', 'gap', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-align', 'text-transform', 'text-decoration', 'filter', 'backdrop-filter']
let worn = null
const takeStyle = (studio) => {
  const { view, key } = studio.one
  const rules = rulesOf(view, key)
  worn = Object.fromEntries(STYLES.map((name) => [name, said(rules, name)?.value]).filter(([, to]) => to))
  studio.bridge.ui.toast({ title: 'Its style is copied', description: 'Pick something and paste it with Ctrl Alt V.' })
}

// ---- the commands

const on = {
  board: (s) => !!s.board?.frames.length,
  any: (s) => s.picked.length > 0,
  items: (s) => s.items.length > 0,
  one: (s) => !!s.one,
  frames: (s) => s.frames.length > 0,
  movable: (s) => s.items.length > 0 && s.items.every((item) => item.node.parent),
}
const writes = (when) => (s) => !s.readOnly && when(s)

export const COMMANDS = [
  { id: 'undo', title: 'Undo', icon: 'undo', keys: 'Ctrl Z', when: writes((s) => !!s.board?.undoes), run: (s) => s.undo() },
  { id: 'redo', title: 'Redo', icon: 'redo', keys: 'Ctrl Shift Z', also: 'Ctrl Y', when: writes((s) => !!s.board?.redoes), run: (s) => s.undo(false) },
  { id: 'copy', title: 'Copy', icon: 'copy', keys: 'Ctrl C', native: true, when: on.any, run: (s) => copy(s) },
  { id: 'cut', title: 'Cut', icon: 'scissors', keys: 'Ctrl X', native: true, when: writes(on.any), run: (s) => copy(s) && remove(s) },
  { id: 'paste', title: 'Paste', icon: 'clipboard-paste', keys: 'Ctrl V', native: true, when: writes(hasCopied), run: (s) => paste(s) },
  { id: 'duplicate', title: 'Duplicate', icon: 'copy-plus', keys: 'Ctrl D', when: writes(on.any), run: duplicate },
  { id: 'delete', title: 'Delete', icon: 'trash', keys: 'Delete', also: 'Backspace', danger: true, when: writes(on.any), run: remove },
  { id: 'all', title: 'Pick everything beside it', keys: 'Ctrl A', when: () => true, run: selectAll },
  { id: 'none', title: 'Pick what it stands in', keys: 'Escape', also: 'Shift Enter', when: on.any, run: up },
  { id: 'into', title: 'Go into it, or edit its words', keys: 'Enter', when: on.any, run: down },
  { id: 'next', title: 'Pick the next one', keys: 'Tab', when: on.any, run: (s) => next(s, 1) },
  { id: 'before', title: 'Pick the one before', keys: 'Shift Tab', when: on.any, run: (s) => next(s, -1) },
  { id: 'group', title: 'Group', icon: 'group', keys: 'Ctrl G', when: writes(on.movable), run: (s) => boxed(s) },
  { id: 'ungroup', title: 'Ungroup', icon: 'ungroup', keys: 'Ctrl Shift G', when: writes((s) => s.items.length > 0 && s.items.every((item) => elements(item.node).length)), run: unboxed },
  { id: 'layout', title: 'Lay it out as a row or a column', icon: 'layout-list', keys: 'Shift A', when: writes(on.movable), run: (s) => boxed(s, { row: true }) },
  { id: 'free', title: 'Lift out of the flow, or put back', icon: 'move', keys: 'Shift F', when: writes(on.movable), run: free },
  { id: 'forward', title: 'Bring forward', icon: 'bring-to-front', keys: 'Ctrl ]', also: ']', when: writes(on.movable), run: (s) => order(s, 1) },
  { id: 'back', title: 'Send back', icon: 'send-to-back', keys: 'Ctrl [', also: '[', when: writes(on.movable), run: (s) => order(s, -1) },
  { id: 'front', title: 'Bring to the front', keys: 'Ctrl Shift ]', when: writes(on.movable), run: (s) => order(s, 1, { far: true }) },
  { id: 'bottom', title: 'Send to the back', keys: 'Ctrl Shift [', when: writes(on.movable), run: (s) => order(s, -1, { far: true }) },
  { id: 'component', title: 'Make it a component', icon: 'diamond-plus', keys: 'Ctrl Alt K', when: writes((s) => !!s.one?.node.parent && s.one.node !== s.one.page.body && value(s.one.node, 'data-component') === null), run: make },
  { id: 'original', title: 'Edit the component', icon: 'component', when: writes((s) => !!s.one && !!value(s.one.node, 'data-component')), run: (s) => edit(s, value(s.one.node, 'data-component')) },
  { id: 'hide', title: 'Hide or show', icon: 'eye-off', keys: 'Ctrl Shift H', when: writes(on.items), run: (s) => hide(s) },
  { id: 'lock', title: 'Lock or unlock', icon: 'lock', keys: 'Ctrl Shift L', when: writes(on.items), run: (s) => lock(s) },
  { id: 'left', title: 'Align left', icon: 'align-start-vertical', keys: 'Alt A', when: writes(on.any), run: (s) => align(s, 'x', 'start') },
  { id: 'center', title: 'Align centre', icon: 'align-center-vertical', keys: 'Alt H', when: writes(on.any), run: (s) => align(s, 'x', 'center') },
  { id: 'right', title: 'Align right', icon: 'align-end-vertical', keys: 'Alt D', when: writes(on.any), run: (s) => align(s, 'x', 'end') },
  { id: 'top', title: 'Align top', icon: 'align-start-horizontal', keys: 'Alt W', when: writes(on.any), run: (s) => align(s, 'y', 'start') },
  { id: 'middle', title: 'Align middle', icon: 'align-center-horizontal', keys: 'Alt V', when: writes(on.any), run: (s) => align(s, 'y', 'center') },
  { id: 'low', title: 'Align bottom', icon: 'align-end-horizontal', keys: 'Alt S', when: writes(on.any), run: (s) => align(s, 'y', 'end') },
  { id: 'tidy', title: 'Space evenly', icon: 'align-horizontal-space-between', keys: 'Alt Shift T', when: writes((s) => s.picked.length > 2), run: (s) => tidy(s) },
  { id: 'wear', title: 'Copy its style', icon: 'pipette', keys: 'Ctrl Alt C', when: on.one, run: takeStyle },
  { id: 'dress', title: 'Paste the style', icon: 'paintbrush', keys: 'Ctrl Alt V', when: writes((s) => !!worn && s.items.length > 0), run: (s) => s.act('Paste a style', (draft) => s.dress(draft, worn)) },
  { id: 'fit-height', title: 'Fit the frame to what is in it', icon: 'move-vertical', when: writes(on.frames), run: (s) => fitHeight(s) },
  { id: 'start', title: 'Start the prototype here', icon: 'play', when: writes((s) => s.frames.length === 1), run: (s) => s.act('Start here', (draft) => draft.set(null, { start: s.frames[0].id })) },
  { id: 'rename', title: 'Rename', icon: 'pencil', keys: 'F2', when: writes((s) => s.picked.length === 1), run: (s) => (s.one ? s.canvas.onrename(s.one) : s.canvas.rename(s.frames[0].id)) },
  { id: 'picture', title: 'Save as a picture', icon: 'image', when: (s) => s.picked.length === 1, run: (s) => s.canvas.onexport(s.one ?? s.frames[0]) },
  { id: 'zoom-in', title: 'Zoom in', icon: 'zoom-in', keys: 'Ctrl =', also: 'Ctrl +', when: on.board, run: (s) => s.canvas.stage.zoomIn() },
  { id: 'zoom-out', title: 'Zoom out', icon: 'zoom-out', keys: 'Ctrl -', when: on.board, run: (s) => s.canvas.stage.zoomOut() },
  { id: 'zoom-real', title: 'Real size', icon: 'scan', keys: 'Ctrl 0', also: 'Shift 0', when: on.board, run: (s) => s.canvas.stage.zoomTo(1) },
  { id: 'zoom-fit', title: 'The whole board', icon: 'maximize', keys: 'Shift 1', when: on.board, run: (s) => s.canvas.fit() },
  { id: 'zoom-picked', title: 'What is picked', icon: 'focus', keys: 'Shift 2', when: on.any, run: (s) => s.canvas.fit(s.picked.map((item) => s.canvas.boxOf(item)).filter(Boolean), { most: 2 }) },
  { id: 'links', title: 'Show where links lead', icon: 'waypoints', keys: 'Shift L', when: on.board, run: (s) => ((s.links = !s.links), s.draw()) },
  { id: 'rulers', title: 'Show rulers and guides', icon: 'ruler', keys: 'Shift R', when: on.board, run: (s) => ((s.rulers = !s.rulers), s.draw()) },
  { id: 'panes', title: 'Show or hide the side panes', icon: 'panel-left', keys: 'Ctrl \\', also: 'Ctrl .', when: on.board, run: (s) => s.canvas.onpanes() },
  { id: 'follow', title: 'Follow what an AI does', icon: 'crosshair', when: on.board, run: (s) => ((s.follows = !s.follows), s.draw()) },
  { id: 'dark', title: 'Show it in the dark', icon: 'moon', keys: 'Shift D', when: on.board, run: (s) => ((s.scheme = s.scheme === 'dark' ? 'light' : 'dark'), s.draw()) },
  { id: 'play', title: 'Play the prototype', icon: 'play', keys: 'Shift P', when: on.board, run: (s) => s.canvas.onplay(s.frames[0] ?? s.one?.frame ?? s.board.start) },
  { id: 'help', title: 'The keys', icon: 'keyboard', keys: '?', when: () => true, run: (s) => s.canvas.onhelp() },
  { id: 'reference', title: 'Copy where it is, for an AI', icon: 'link', when: on.any, run: (s) => s.canvas.oncopy(s.words().map((w) => `${s.board.name}, frame ${w.frame}${w.element ? `, ${w.element}` : ''}`).join('\n')) },
]
export const command = (id) => COMMANDS.find((c) => c.id === id)

// ---- keys

export const TOOLS = [
  { id: 'move', title: 'Move and pick', icon: 'mouse-pointer', keys: 'V' },
  { id: 'hand', title: 'Look around', icon: 'hand', keys: 'H' },
  { id: 'frame', title: 'Frame', icon: 'frame', keys: 'F' },
  { id: 'box', title: 'Box', icon: 'square', keys: 'R' },
  { id: 'ellipse', title: 'Ellipse', icon: 'circle', keys: 'O' },
  { id: 'text', title: 'Text', icon: 'type', keys: 'T' },
  { id: 'note', title: 'Note', icon: 'message-circle', keys: 'C' },
]

const NAMED = { Escape: 'Escape', Enter: 'Enter', Tab: 'Tab', Delete: 'Delete', Backspace: 'Backspace', F2: 'F2' }

// chord writes a key press as the commands do: "Ctrl Shift G".
export function chord(event) {
  const parts = []
  if (event.ctrlKey || event.metaKey) parts.push('Ctrl')
  if (event.altKey) parts.push('Alt')
  const digit = /^(?:Digit|Numpad)(\d)$/.exec(event.code)?.[1]
  const bracket = { BracketLeft: '[', BracketRight: ']' }[event.code]
  // With Alt a Mac writes another letter: the key itself says which it was.
  const letter = event.altKey ? /^Key([A-Z])$/.exec(event.code)?.[1] : null
  const key = NAMED[event.key] ?? digit ?? (/^[[\]{}]$/.test(event.key) ? bracket : null) ?? letter ?? (event.key.length === 1 ? event.key.toUpperCase() : event.key)
  if (event.shiftKey && !/^[?+]$/.test(key)) parts.push('Shift')
  return [...parts, key].join(' ')
}

// The browser's own copy, cut and paste come as events of the page (main.js).
const byKeys = new Map(COMMANDS.filter((c) => !c.native).flatMap((c) => [c.keys, c.also].filter(Boolean).map((keys) => [keys, c])))

// press runs the command of a key press, and says whether there was one.
export function press(studio, event) {
  const keys = chord(event)
  const found = byKeys.get(keys)
  if (found?.when(studio)) {
    studio.attempt(() => found.run(studio))
    return true
  }
  const tool = TOOLS.find((t) => t.keys === keys)
  if (tool && (!studio.readOnly || /^(move|hand)$/.test(tool.id))) {
    studio.tool = tool.id
    studio.draw()
    return true
  }
  const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
  if (arrow && !event.ctrlKey && !event.metaKey && !event.altKey) {
    const far = event.shiftKey ? 10 : 1
    if (studio.picked.length && !studio.readOnly) studio.attempt(() => nudge(studio, arrow[0] * far, arrow[1] * far))
    else {
      const { at } = studio.canvas.stage
      studio.canvas.stage.set({ x: at.x - arrow[0] * far * 40, y: at.y - arrow[1] * far * 40 })
    }
    return true
  }
  return false
}

// ---- links, for the menu and the inspector

export const linkTargets = (studio, item) => studio.board.frames.filter((f, i, all) => f.file !== item.file && all.findIndex((g) => g.file === f.file) === i)
export const setLink = (studio, item, address) => studio.act(`${address ? 'Link' : 'Unlink'} ${studio.called(item)}`, (draft) => linkTo(draft, item.file, item.key, address))
