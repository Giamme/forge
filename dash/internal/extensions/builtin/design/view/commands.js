// commands.js: what a person can do to what is picked, by a key, the menu under the right button, the
// palette or a control: each command once, with the words, the key and when it is there.
import { caps, chord, steady, undoes } from '../~kit/controls.js'
import { union } from '../~kit/snap.js'
import { SYSTEM } from '../doc/board.js'
import { contentHeight, flowOf, holderOf, isFree, resize, setSizing, shift } from '../doc/box.js'
import { addFrame, copyFrame, copyFrames, copyOf, isLocked, isRoot, locksOf, moveTo, removeAll, setAttribute, setLocked, spotFor } from '../doc/edit.js'
import { isHome, ownSize } from '../doc/framing.js'
import { nameIn } from '../doc/home.js'
import { leaned } from '../doc/lean.js'
import { linkTo } from '../doc/linking.js'
import { elements, value } from '../doc/markup.js'
import { setSection } from '../doc/leaves.js'
import { isMine, onElement, rulesOf, said, sets, setStyle } from '../doc/style.js'
import { copies, loosen, remove as removeSections, round } from './areas.js'
import { boxed, canLay, canUnbox, free, laid, laidFor, shown, unboxed } from './boxes.js'
import { close as closeCells } from './cells.js'
import { compareFrames } from './compare.js'
import { copy, hasCopied, hasThings, isForeign, paste, pasteOver } from './clipboard.js'
import { toggle } from './columns.js'
import { canMake, edit, hasAlike, make, pickAlike } from './copies.js'
import { flip } from './flip.js'
import { showAll, sizer } from './framing.js'
import { openExport } from './export.js'
import { openStarts } from './starts.js'
import { editable, tops } from './studio.js'
import { swaps } from './swap.js'
import { hasSystem } from './system.js'
import { aligned, face, hasWords, resized } from './type.js'
import { save as saveVersion } from './versions.js'

const named = (studio, items, more = 'things') => (items.length === 1 ? studio.called(items[0]) : `${items.length} ${more}`)
const picks = (frame, keys) => keys.map((key) => ({ frame: frame.id, key }))

// ---- frames and elements

export function remove(studio) {
  const { items, frames } = studio
  if (studio.sections.length) return removeSections(studio)
  const [one, more] = frames
  // The frame of a component is a look at it: that is put away, and the component stays with the assets.
  if (one) return studio.act(more ? `Delete ${frames.length} frames` : isHome(one) ? `Put the frame of ${nameIn(one.file)} away` : `Delete ${one.title || one.id}`, (draft) => frames.forEach((frame) => draft.dropFrame(frame.id)), { pick: () => [] })
  const files = Map.groupBy(items, (item) => item.file)
  // What stood beside it is picked next, so that the keys go on.
  const [first] = tops(items)
  const next = items.length === 1 ? (elements(first.node.parent).find((n, i, all) => all[i - 1] === first.node) ?? elements(first.node.parent).find((n, i, all) => all[i + 1] === first.node)) : null
  return studio.act(`Delete ${named(studio, items)}`, (draft) => files.forEach((list, file) => removeAll(draft, file, list.map((item) => item.key))), { pick: () => (next ? picks(first.frame, [next.key]) : []) })
}

export function duplicate(studio) {
  const { frames, sections } = studio
  if (sections.length) return studio.act(`Copy ${sections.length === 1 ? `the section ${sections[0].title}` : `${sections.length} sections`}`, (draft) => copies(studio, draft), { pick: (made) => made })
  if (frames.length) return studio.act(`Copy ${frames.length === 1 ? frames[0].title || frames[0].id : `${frames.length} frames`}`, (draft) => copyFrames(draft, frames.map((frame) => frame.id)), { pick: (ids) => ids.map((frame) => ({ frame })) })
  const items = tops(studio.items)
  const [{ frame, file, view }] = items
  const free = items.every((item) => isFree(view, item.key))
  const held = items.map(studio.hold)
  const keys = items.map((item) => item.key)
  // A copy that was moved away from what it is a copy of says where the next one goes.
  const { twin } = studio
  const again = twin?.file === file && `${twin.made}` === `${keys}`
  const far = keys.map((key, i) => {
    const [from, to] = again ? [view.box(twin.keys[i]), view.box(key)] : []
    const by = from && to && { x: Math.round(to.x - from.x), y: Math.round(to.y - from.y) }
    return by?.x || by?.y ? by : { x: 16, y: 16 }
  })
  return studio.act(
    `Copy ${named(studio, items)}`,
    (draft) => {
      const made = copyOf(draft, file, keys)
      if (free) held.forEach((h, i) => shift(draft, { ...h, key: made[i] }, far[i], 'element'))
      studio.twin = { file, keys, made }
      return made
    },
    { pick: (made) => picks(frame, made) },
  )
}

// order moves what is picked among its neighbours, each in the box it stands in: 1 to come later, which is in front, -1 to
// come before.
export function order(studio, by, { far = false } = {}) {
  const items = tops(studio.items)
  const [{ file, frame }] = items
  const goes = (draft) => {
    for (const [parent, mine] of Map.groupBy(items, ({ node }) => node.parent)) {
      const kids = elements(parent)
      const at = mine.map(({ node }) => kids.indexOf(node))
      const index = by > 0 ? (far ? kids.length : Math.min(kids.length, Math.max(...at) + 2)) : far ? 0 : Math.max(0, Math.min(...at) - 1)
      moveTo(draft, file, mine.map(({ key }) => key), parent.key, index)
    }
  }
  return studio.act(`Move ${named(studio, items)} ${by > 0 ? 'forward' : 'back'}`, goes, { pick: () => picks(frame, items.map(({ key }) => key)) })
}

// nudge moves what is picked with the arrows: a free thing or a frame by pixels, one in the flow past its
// neighbour, where the arrow goes the way the neighbours do.
export function nudge(studio, x, y) {
  const { standing, sections, items } = studio
  if (standing.length || sections.length) {
    const move = (draft) => {
      for (const { id, ...at } of sections) setSection(draft, id, { x: at.x + x, y: at.y + y })
      for (const frame of standing) draft.set(frame.id, { x: frame.x + x, y: frame.y + y })
    }
    return studio.act(sections.length ? 'Move sections' : 'Move frames', move, { join: `nudge ${[...sections, ...standing].map((f) => f.id)}` })
  }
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
  const items = shown(studio, tops(studio.items))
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
  const items = frames.length ? [] : tops(studio.items).filter(({ view, key }) => isFree(view, key) && view.box(key))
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

export const isHidden = ({ view, key }) => view.style(key)?.display === 'none'

// hide has an element not shown, or shown again as it was: on a frame for one width, only there.
export function hide(studio, items = studio.items) {
  const hidden = items.every(isHidden)
  return studio.act(`${hidden ? 'Show' : 'Hide'} ${named(studio, items)}`, (draft) => {
    for (const { file, key, node, view } of items) {
      const own = /(?:^|;)\s*display:\s*([^;]+)/.exec(value(node, 'style') ?? '')?.[1].trim()
      const kept = value(node, 'data-shown')
      if (view.reach && !view.reach.wide) {
        setStyle(draft, view, key, { display: hidden ? shownAs(view, key, kept) : 'none' })
        continue
      }
      if (!hidden && own && own !== 'none') setAttribute(draft, file, key, 'data-shown', own)
      if (view.reach) setStyle(draft, view, key, { display: null }) // what is said only here would win over it
      onElement(draft, file, key, { display: hidden ? kept : 'none' })
      if (hidden && kept) setAttribute(draft, file, key, 'data-shown', null)
    }
  })
}
// shownAs is what an element says to be there on one frame: nothing where only that one hides it, else what it is on others.
function shownAs(view, key, kept) {
  const rest = rulesOf(view, key).filter((entry) => !isMine(entry, 'display'))
  if (said(rest, 'display')?.value !== 'none') return null
  return kept ?? said(rest.filter((entry) => sets(entry.rule, 'display')?.value !== 'none'), 'display')?.value ?? 'revert'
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

// atSize shows the page of a frame at another size too, all of it, in a frame beside it. What was only placed on it is laid out
// first. Where that was so, or components had to give way, it says so: these do on every page that has them.
export function atSize(studio, frame, { title, width, height }) {
  const name = frame.title || frame.id
  let [gave, isLaid] = [[], false]
  const done = studio.act(
    `${name} as ${title.toLowerCase()}`,
    (draft) => {
      isLaid = laidFor(studio, draft, frame, { width, height })
      const id = copyFrame(draft, frame.id, { same: true, width, height, title: `${name}, ${title.toLowerCase()}`.slice(0, 80) })
      gave = showAll(studio, draft, id, frame)
      return id
    },
    { pick: (id) => [{ frame: id }], isSized: true },
  )
  if (isLaid) {
    studio.bridge.ui.toast({
      title: `${name} is laid out in rows and columns now`,
      description: 'What is only placed somewhere makes no room on a narrow page. Nothing on it has moved.',
    })
  }
  if (gave.length) {
    const isOne = gave.length === 1
    studio.bridge.ui.toast({
      title: isOne ? `The component ${gave[0]} gives way too` : `The components ${gave.slice(0, -1).join(', ')} and ${gave.at(-1)} give way too`,
      description: `It holds for this width alone, on every page that has ${isOne ? 'it' : 'them'}.`,
    })
  }
  return done
}

// named frames: "Slide", and "Slide 2" once there is one.
const unused = (title, frames) => {
  const taken = new Set(frames.map((frame) => frame.title))
  for (let n = 1; ; n++) if (!taken.has(n === 1 ? title : `${title} ${n}`)) return n === 1 ? title : `${title} ${n}`
}

// sized puts an empty frame of a size that has a name on the board, right of the frame one is at, and shows it.
export function sized(studio, { title, width, height }) {
  const { board, picked } = studio
  const beside = board.frame(picked.at(-1)?.frame)
  const name = unused(title, board.frames)
  studio.tool = 'move'
  const done = studio.act(`New frame ${name}`, (draft) => addFrame(draft, { title: name, width, height, ...(beside && spotFor(draft, { width, height }, beside)) }), { pick: (id) => [{ frame: id }] })
  studio.canvas.show(studio.picked[0])
  return done
}

// fitHeight makes a frame as high as what its page holds, and that of a component as large as the component.
export function fitHeight(studio, frames = studio.frames) {
  const { canvas } = studio
  const sizeOf = (frame) => (isHome(frame) && ownSize(frame, canvas.viewOf(frame.id, null))) || { height: contentHeight(canvas.viewOf(frame.id)) }
  return studio.act(`Fit ${frames.length === 1 ? frames[0].title || frames[0].id : 'frames'} to what is in it`, (draft) => frames.forEach((frame) => draft.set(frame.id, sizeOf(frame))))
}

// hug has what is picked take the size of what is in it, along the ways a side of it stands for: "e", "se". The frame of a
// component stands for the component.
export function hug(studio, side) {
  const [frame] = studio.frames
  const items = frame && isHome(frame) ? studio.styled : tops(studio.items)
  if (!items.length) return frame && /[ns]/.test(side) ? fitHeight(studio) : undefined
  const axes = [/[ew]/.test(side) && 'x', /[ns]/.test(side) && 'y'].filter(Boolean)
  return studio.act(`Fit ${named(studio, items)} to what is in it`, (draft) => {
    for (const held of items.map(studio.hold)) for (const axis of axes) setSizing(draft, held, axis, 'hug', null, studio.entry(held.rules))
  })
}

// grow makes what is picked larger or smaller with the arrows, by pixels: to the right and down is more.
export function grow(studio, x, y) {
  const { frames } = studio
  const to = (box) => ({ width: Math.max(1, Math.round(box.width) + x), height: Math.max(1, Math.round(box.height) + y) })
  const only = ({ width, height }) => (x ? { width } : { height })
  if (frames.length) return studio.act('Resize frames', (draft) => frames.forEach((frame) => sizer(studio, frame)(draft, only(to(frame)))), { join: `grow ${frames.map((f) => f.id)}` })
  const items = shown(studio, tops(studio.items.filter(({ node }) => !isLocked(node))))
  if (!items.length) return undefined
  return studio.act(`Resize ${named(studio, items)}`, (draft) => {
    for (const held of items.map(studio.hold)) resize(draft, held, leaned(held.box, { ...held.box, ...only(to(held.box)) }), studio.entry(held.rules))
  }, { join: `grow ${items.map((item) => item.key)}` })
}

// ---- going about

// What is locked is picked in the layers only.
const loose = (node) => elements(node).filter((kid) => !isLocked(kid))

export function selectAll(studio) {
  const { one, frames, board } = studio
  const all = (frame, node) => studio.pick(picks(frame, loose(node).map((kid) => kid.key)))
  if (one) return all(one.frame, one.node.parent)
  if (frames.length === 1) return all(frames[0], board.page(frames[0].file).body)
  return studio.pick(studio.placed.map((frame) => ({ frame: frame.id })))
}

const up = (studio) => {
  if (studio.celled) return closeCells(studio) // the grid that is edited, first
  const { one } = studio
  if (!one) return studio.pick([])
  const parent = one.node.parent
  return studio.pick([{ frame: one.frame.id, key: parent && parent !== one.page.body && parent !== one.page.root && parent.tag !== 'html' ? parent.key : null }], { show: true })
}
const down = (studio) => {
  const { one, frames, board, canvas, sections } = studio
  if (sections.length) return studio.standing.length ? studio.pick([{ frame: studio.standing[0].id }], { show: true }) : undefined
  if (one && (editable(one) || /^(img|svg)$/.test(one.node.tag))) return studio.readOnly || isLocked(one.node) ? undefined : canvas.into(one, null, { all: true })
  const kid = one ? loose(one.node)[0] : frames[0] && loose(board.page(frames[0].file).body)[0]
  return kid && studio.pick([{ frame: (one?.frame ?? frames[0]).id, key: kid.key }], { show: true })
}
const next = (studio, by) => {
  const { one, frames } = studio
  if (one) {
    const kids = elements(one.node.parent).filter((kid) => kid === one.node || !isLocked(kid))
    return studio.pick([{ frame: one.frame.id, key: kids[(kids.indexOf(one.node) + by + kids.length) % kids.length].key }], { show: true })
  }
  const { placed } = studio
  if (!placed.length) return undefined
  const at = placed.indexOf(frames[0])
  return studio.pick([{ frame: placed[(at + by + placed.length) % placed.length].id }], { show: true })
}
// around goes to the next frame, or the one before, as large as it goes.
const around = (studio, by) => {
  const { items, frames, placed, canvas } = studio
  if (!placed.length) return
  const here = (items[0]?.frame ?? frames[0])?.id
  const at = here ? placed.findIndex(({ id }) => id === here) : by > 0 ? -1 : 0
  const to = placed.at((at + by) % placed.length)
  studio.pick([{ frame: to.id, key: null }])
  canvas.fit([to])
}

// ---- a style to take along

const STYLES = ['color', 'background', 'background-color', 'border', 'border-width', 'border-style', 'border-color', 'border-radius', 'box-shadow', 'opacity', 'padding', 'gap', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-align', 'text-transform', 'text-decoration', 'filter', 'backdrop-filter']
let worn = null
const takeStyle = (studio) => {
  const { view, key } = studio.one
  const rules = rulesOf(view, key)
  worn = Object.fromEntries(STYLES.map((name) => [name, said(rules, name)?.value]).filter(([, to]) => to))
  studio.bridge.ui.toast({ title: 'Its style is copied', description: `Pick something and paste it with ${caps('Ctrl Alt V').join(' ')}.` })
}

// ---- the commands

const on = {
  board: (s) => !!s.board?.frames.length,
  any: (s) => s.picked.length > 0,
  items: (s) => s.items.length > 0,
  one: (s) => !!s.one,
  frames: (s) => s.frames.length > 0,
  movable: (s) => s.items.length > 0 && s.items.every((item) => item.node.parent),
  // One frame has nothing to line up with.
  aligned: (s) => s.items.length > 0 || s.frames.length > 1,
}
const writes = (when) => (s) => !s.readOnly && when(s)

export const COMMANDS = [
  { id: 'undo', title: 'Undo', icon: 'undo', keys: 'Ctrl Z', when: writes((s) => !!s.board?.undoes), pressed: writes((s) => !!s.board), run: (s) => s.undo() },
  { id: 'redo', title: 'Redo', icon: 'redo', keys: 'Ctrl Shift Z', also: 'Ctrl Y', when: writes((s) => !!s.board?.redoes), pressed: writes((s) => !!s.board), run: (s) => s.undo(false) },
  { id: 'copy', title: 'Copy', icon: 'copy', keys: 'Ctrl C', native: true, when: on.any, run: (s) => copy(s) },
  { id: 'cut', title: 'Cut', icon: 'scissors', keys: 'Ctrl X', native: true, when: writes(on.any), run: (s) => copy(s) && remove(s) },
  { id: 'paste', title: 'Paste', icon: 'clipboard-paste', keys: 'Ctrl V', native: true, when: writes(hasCopied), run: (s) => paste(s) },
  { id: 'paste-match', title: 'Paste to match this board', icon: 'clipboard-paste', keys: 'Ctrl Shift V', native: true, when: writes(isForeign), run: (s) => paste(s, null, null, { match: true }) },
  { id: 'paste-over', title: 'Paste in its place', icon: 'replace', keys: 'Ctrl Shift R', when: writes((s) => hasThings() && s.items.length > 0 && s.items.every(({ page, node }) => node.parent && !isRoot(page, node))), run: pasteOver },
  { id: 'duplicate', title: 'Duplicate', icon: 'copy-plus', keys: 'Ctrl D', when: writes(on.any), run: duplicate },
  { id: 'ask', title: 'Ask about this', icon: 'sparkles', keys: 'Shift Q', when: writes((s) => !!s.asks && s.picked.length === 1), run: (s) => s.asks.mark(s.picked[0]) },
  { id: 'delete', title: 'Delete', icon: 'trash', keys: 'Delete', also: 'Backspace', danger: true, when: writes(on.any), run: remove },
  { id: 'all', title: 'Pick everything beside it', keys: 'Ctrl A', when: () => true, run: selectAll },
  { id: 'none', title: 'Pick what it stands in', keys: 'Escape', also: 'Shift Enter', when: on.any, run: up },
  { id: 'into', title: 'Go into it, or edit its words', keys: 'Enter', when: on.any, run: down },
  { id: 'next', title: 'Pick the next one', keys: 'Tab', when: on.any, run: (s) => next(s, 1) },
  { id: 'alike', title: 'Pick all like it', icon: 'square-stack', keys: 'Ctrl Alt A', when: hasAlike, run: pickAlike },
  { id: 'before', title: 'Pick the one before', keys: 'Shift Tab', when: on.any, run: (s) => next(s, -1) },
  { id: 'swap', title: 'Put another in its place', icon: 'replace', when: writes((s) => !!swaps(s)), run: (s) => s.canvas.onswap() },
  { id: 'group', title: 'Group', icon: 'group', keys: 'Ctrl G', also: 'Ctrl Alt G', when: writes(on.movable), run: (s) => boxed(s) },
  { id: 'ungroup', title: 'Ungroup', icon: 'ungroup', keys: 'Ctrl Shift G', when: writes((s) => canUnbox(s) || s.sections.length > 0), run: (s) => (s.sections.length ? loosen(s) : unboxed(s)) },
  { id: 'section', title: 'Put a section round them', icon: 'square-dashed', when: writes((s) => s.frames.length > 0), run: round },
  { id: 'layout', title: 'Lay it out as it stands', icon: 'layout-list', keys: 'Shift A', when: writes((s) => on.movable(s) || canLay(s)), run: laid },
  { id: 'free', title: 'Lift out of the flow, or put back', icon: 'move', keys: 'Shift F', when: writes(on.movable), run: free },
  { id: 'forward', title: 'Bring forward', icon: 'bring-to-front', keys: 'Ctrl ]', when: writes(on.movable), run: (s) => order(s, 1) },
  { id: 'back', title: 'Send back', icon: 'send-to-back', keys: 'Ctrl [', when: writes(on.movable), run: (s) => order(s, -1) },
  { id: 'front', title: 'Bring to the front', keys: ']', also: 'Ctrl Shift ]', when: writes(on.movable), run: (s) => order(s, 1, { far: true }) },
  { id: 'bottom', title: 'Send to the back', keys: '[', also: 'Ctrl Shift [', when: writes(on.movable), run: (s) => order(s, -1, { far: true }) },
  { id: 'component', title: 'Make it a component', icon: 'diamond-plus', keys: 'Ctrl Alt K', when: writes(canMake), run: make },
  { id: 'original', title: 'Edit the component', icon: 'component', when: writes((s) => !!s.one && !!value(s.one.node, 'data-component')), run: (s) => edit(s, value(s.one.node, 'data-component'), s.one) },
  { id: 'hide', title: 'Hide or show', icon: 'eye-off', keys: 'Ctrl Shift H', when: writes(on.items), run: (s) => hide(s) },
  { id: 'lock', title: 'Lock or unlock', icon: 'lock', keys: 'Ctrl Shift L', when: writes(on.items), run: (s) => lock(s) },
  { id: 'left', title: 'Align left', icon: 'align-start-vertical', keys: 'Alt A', when: writes(on.aligned), run: (s) => align(s, 'x', 'start') },
  { id: 'center', title: 'Align centre', icon: 'align-center-vertical', keys: 'Alt H', when: writes(on.aligned), run: (s) => align(s, 'x', 'center') },
  { id: 'right', title: 'Align right', icon: 'align-end-vertical', keys: 'Alt D', when: writes(on.aligned), run: (s) => align(s, 'x', 'end') },
  { id: 'top', title: 'Align top', icon: 'align-start-horizontal', keys: 'Alt W', when: writes(on.aligned), run: (s) => align(s, 'y', 'start') },
  { id: 'middle', title: 'Align middle', icon: 'align-center-horizontal', keys: 'Alt V', when: writes(on.aligned), run: (s) => align(s, 'y', 'center') },
  { id: 'low', title: 'Align bottom', icon: 'align-end-horizontal', keys: 'Alt S', when: writes(on.aligned), run: (s) => align(s, 'y', 'end') },
  { id: 'flip-x', title: 'Flip left to right', icon: 'flip-horizontal', keys: 'Shift H', when: writes(on.items), run: (s) => flip(s, 'x') },
  { id: 'flip-y', title: 'Flip top to bottom', icon: 'flip-vertical', keys: 'Shift V', when: writes(on.items), run: (s) => flip(s, 'y') },
  { id: 'tidy', title: 'Space evenly', icon: 'align-horizontal-space-between', keys: 'Alt Shift T', when: writes((s) => s.picked.length > 2), run: (s) => tidy(s) },
  { id: 'bold', title: 'Bold, or not', icon: 'bold', keys: 'Ctrl B', yields: true, when: writes(hasWords), run: (s) => face(s, 'bold') },
  { id: 'italic', title: 'In italics, or not', icon: 'italic', keys: 'Ctrl I', when: writes(hasWords), run: (s) => face(s, 'italic') },
  { id: 'underline', title: 'Underlined, or not', icon: 'underline', keys: 'Ctrl U', when: writes(hasWords), run: (s) => face(s, 'underline') },
  { id: 'strike', title: 'Struck out, or not', icon: 'strikethrough', keys: 'Ctrl Shift X', when: writes(hasWords), run: (s) => face(s, 'strike') },
  { id: 'larger', title: 'Larger type', icon: 'a-arrow-up', keys: 'Ctrl Shift >', also: 'Ctrl Shift .', when: writes(hasWords), run: (s) => resized(s, 1) },
  { id: 'smaller', title: 'Smaller type', icon: 'a-arrow-down', keys: 'Ctrl Shift <', also: 'Ctrl Shift ,', when: writes(hasWords), run: (s) => resized(s, -1) },
  { id: 'words-left', title: 'Its lines to the left', icon: 'text-align-start', keys: 'Ctrl Alt L', when: writes(hasWords), run: (s) => aligned(s, 'left') },
  { id: 'words-centre', title: 'Its lines in the middle', icon: 'text-align-center', keys: 'Ctrl Alt T', when: writes(hasWords), run: (s) => aligned(s, 'center') },
  { id: 'words-right', title: 'Its lines to the right', icon: 'text-align-end', keys: 'Ctrl Alt R', when: writes(hasWords), run: (s) => aligned(s, 'right') },
  { id: 'wear', title: 'Copy its style', icon: 'pipette', keys: 'Ctrl Alt C', when: on.one, run: takeStyle },
  { id: 'dress', title: 'Paste the style', icon: 'paintbrush', keys: 'Ctrl Alt V', when: writes((s) => !!worn && s.items.length > 0), run: (s) => s.act('Paste a style', (draft) => s.dress(draft, worn)) },
  { id: 'fit-height', title: 'Fit the frame to what is in it', icon: 'move-vertical', when: writes(on.frames), run: (s) => fitHeight(s) },
  { id: 'start', title: 'Start the prototype here', icon: 'play', when: writes((s) => s.frames.length === 1), run: (s) => s.act('Start here', (draft) => draft.set(null, { start: s.frames[0].id })) },
  { id: 'starts', title: 'Add frames from a starting point…', icon: 'copy-plus', when: (s) => on.board(s) && !s.readOnly, run: openStarts },
  { id: 'compare', title: 'Compare these two', icon: 'columns-2', when: (s) => s.frames.length === 2 && s.picked.length === 2, run: compareFrames },
  { id: 'version', title: 'Save a version', icon: 'save', when: writes(on.board), run: saveVersion },
  { id: 'rename', title: 'Rename', icon: 'pencil', keys: 'F2', when: writes((s) => s.picked.length === 1), run: (s) => (s.one ? s.canvas.onrename(s.one) : s.canvas.rename(s.sections.length ? `section ${s.sections[0].id}` : s.frames[0].id)) },
  { id: 'export', title: 'Save as…', icon: 'download', keys: 'Ctrl Alt E', when: (s) => on.board(s) && s.placed.length > 0, run: openExport },
  { id: 'picture', title: 'Save as a picture', icon: 'image', keys: 'Ctrl Shift E', when: (s) => s.picked.length === 1 && !s.sections.length, run: (s) => s.canvas.onexport(s.one ?? s.frames[0]) },
  { id: 'find', title: 'Find a layer or words', icon: 'search', keys: 'Ctrl F', when: on.board, run: (s) => s.canvas.onfind('layers') },
  { id: 'find-asset', title: 'Find something to put in', icon: 'shapes', keys: 'Shift I', when: writes((s) => !!s.board), run: (s) => s.canvas.onfind('assets') },
  { id: 'zoom-in', title: 'Zoom in', icon: 'zoom-in', keys: 'Ctrl =', also: 'Ctrl +', when: on.board, run: (s) => s.canvas.stage.zoomIn() },
  { id: 'zoom-out', title: 'Zoom out', icon: 'zoom-out', keys: 'Ctrl -', when: on.board, run: (s) => s.canvas.stage.zoomOut() },
  { id: 'zoom-real', title: 'Real size', icon: 'scan', keys: 'Ctrl 0', also: 'Shift 0', when: on.board, run: (s) => s.canvas.stage.zoomTo(1) },
  { id: 'zoom-fit', title: 'The whole board', icon: 'maximize', keys: 'Shift 1', when: on.board, run: (s) => s.canvas.fit() },
  { id: 'zoom-picked', title: 'What is picked', icon: 'focus', keys: 'Shift 2', when: on.any, run: (s) => s.canvas.fit(s.picked.map((item) => s.canvas.boxOf(item)).filter(Boolean), { most: 2 }) },
  { id: 'next-frame', title: 'The next frame', icon: 'skip-forward', keys: 'N', when: on.board, run: (s) => around(s, 1) },
  { id: 'frame-before', title: 'The frame before', icon: 'skip-back', keys: 'Shift N', when: on.board, run: (s) => around(s, -1) },
  { id: 'links', title: 'Show where links lead', icon: 'waypoints', keys: 'Shift L', when: on.board, run: (s) => ((s.links = !s.links), s.draw()) },
  { id: 'rulers', title: 'Show rulers and guides', icon: 'ruler', keys: 'Shift R', when: on.board, run: (s) => ((s.rulers = !s.rulers), s.draw()) },
  { id: 'columns', title: 'Show columns', icon: 'columns-3', keys: 'Shift G', when: on.board, run: toggle },
  { id: 'panes', title: 'Show or hide the side panes', icon: 'panel-left', keys: 'Ctrl \\', also: 'Ctrl .', when: on.board, run: (s) => s.canvas.onpanes() },
  { id: 'follow', title: 'Follow what an AI does', icon: 'crosshair', when: on.board, run: (s) => ((s.follows = !s.follows), s.draw()) },
  { id: 'dark', title: 'Show it in the dark', icon: 'moon', keys: 'Shift D', when: on.board, run: (s) => ((s.scheme = s.scheme === 'dark' ? 'light' : 'dark'), s.draw()) },
  { id: 'book', title: 'Its tokens and components as a page', icon: 'book-open', keys: 'Shift B', when: on.board, run: (s) => s.onbook(s.board.name) },
  { id: 'system', title: 'The design system', icon: 'blocks', when: (s) => hasSystem(s) && !s.board?.isSystem, run: (s) => s.onbook(SYSTEM) },
  { id: 'play', title: 'Play the prototype', icon: 'play', keys: 'Shift P', when: (s) => on.board(s) && !s.past, run: (s) => s.canvas.onplay(s.frames[0] ?? s.one?.frame ?? s.board.start) },
  { id: 'help', title: 'The keys', icon: 'keyboard', keys: '?', when: () => true, run: (s) => s.canvas.onhelp() },
  { id: 'reference', title: 'Copy where it is, for an AI', icon: 'link', when: on.any, run: (s) => s.canvas.oncopy(s.words().map((w) => `${s.board.name}, frame ${w.frame}${w.element ? `, ${w.element}` : ''}`).join('\n')) },
]
export const command = (id) => COMMANDS.find((c) => c.id === id)

// ---- keys

export const TOOLS = [
  { id: 'move', title: 'Move and pick', icon: 'mouse-pointer', keys: 'V' },
  { id: 'hand', title: 'Look around', icon: 'hand', keys: 'H' },
  { id: 'frame', title: 'Frame', icon: 'frame', keys: 'F' },
  { id: 'section', title: 'Section', icon: 'square-dashed', keys: 'Shift S' },
  { id: 'box', title: 'Box', icon: 'square', keys: 'R' },
  { id: 'ellipse', title: 'Ellipse', icon: 'circle', keys: 'O' },
  { id: 'text', title: 'Text', icon: 'type', keys: 'T' },
  { id: 'note', title: 'Note', icon: 'message-circle', keys: 'C' },
  { id: 'ask', title: 'Ask about this', icon: 'sparkles', keys: 'Q' },
]

// faint sets how much of what is picked shows, by the number keys: 4 is 40 %, 4 and 5 soon after it 45 %, 0 all of it, and
// 0 twice nothing.
const SOON = 700 // ms
const typed = { digit: '', when: 0, of: null }
function faint(studio, digit) {
  // The second digit goes with the first only while the same things are picked.
  const first = Date.now() - typed.when < SOON && typed.of === studio.picked ? typed.digit : ''
  Object.assign(typed, { digit: first ? '' : digit, when: Date.now(), of: studio.picked })
  const share = first ? Number(first + digit) : Number(digit) * 10 || 100
  studio.style(`Change how much of ${studio.items.length === 1 ? studio.called(studio.one) : `${studio.items.length} things`} shows`, { opacity: String(share / 100) })
}

// The browser's own copy, cut and paste come as events of the page (main.js).
const byKeys = new Map(COMMANDS.filter((c) => !c.native).flatMap((c) => [c.keys, c.also].filter(Boolean).map((keys) => [keys, c])))

const HELD = /^(Ctrl|Alt) /
// press runs the command of a key press, and says whether there was one. The keys of undo and redo count while a step
// is still being written, which no list has yet: the board does one after the other. A key with Ctrl or Alt is the
// board's also while it can do nothing: it would open a terminal in the app then, or a bookmark in the browser. One that
// yields is the app's while it can do nothing here: Ctrl B hides its sidebar.
export function press(studio, event) {
  const keys = chord(event)
  const hold = (tool) => {
    studio.tool = tool
    studio.draw()
    return true
  }
  if (keys === 'Escape' && studio.tool !== 'move') return hold('move')
  const found = byKeys.get(keys)
  if (found && (found.pressed ?? found.when)(studio)) {
    studio.attempt(() => (undoes(event) ? steady(event, () => found.run(studio)) : found.run(studio)))
    return true
  }
  if (found && HELD.test(keys) && !found.yields) return true
  const tool = TOOLS.find((t) => t.keys === keys)
  if (tool && (!studio.readOnly || /^(move|hand)$/.test(tool.id))) return hold(tool.id)
  if (/^\d$/.test(keys) && studio.items.length && !studio.readOnly) {
    studio.attempt(() => faint(studio, keys))
    return true
  }
  const arrow = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }[event.key]
  if (arrow && !event.altKey) {
    const far = event.shiftKey ? 10 : 1
    const held = event.ctrlKey || event.metaKey
    if (studio.picked.length && !studio.readOnly) studio.attempt(() => (held ? grow : nudge)(studio, arrow[0] * far, arrow[1] * far))
    else if (!held) {
      const { at } = studio.canvas.stage
      studio.canvas.stage.set({ x: at.x - arrow[0] * far * 40, y: at.y - arrow[1] * far * 40 })
    }
    return true
  }
  return false
}

// ---- links, for the menu and the inspector

export const linkTargets = (studio, item) => studio.board.frames.filter((f, i, all) => f.file !== item.file && all.findIndex((g) => g.file === f.file) === i)
export const setLink = (studio, item, address) => studio.act(`${address ? 'Link' : 'Unlink'} ${studio.called(item)}`, (draft) => linkTo(draft, item.view, item.key, address))
