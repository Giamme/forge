// commands.js: what a person can do to the open drawing, by a key, the menu under the right button, the palette or a
// control: each command once, with the words, the key and when it is there. And the tools.
import { caps, chord } from '../~kit/controls.js'
import { held, shownBy } from '../doc/held.js'
import { decimalsOf } from '../doc/decimals.js'
import { add, align, asPath, boxOfAll, breakUp, combine, combined, copyOf, detach, duplicate, flip, group, move, partsApart, remove, reorder, spread, topmost, turn, ungroup } from '../doc/edit.js'
import { svgIn } from '../doc/export.js'
import { gradientOf, stopsOf } from '../doc/gradient.js'
import { free, isLocked, locksOf, loose, setLocked, unlock } from '../doc/lock.js'
import { boxOf, drawnKids, isGroup, isShape, kindOf, pathOf, targetOf, viewOf } from '../doc/measure.js'
import { dress, inherits, INITIAL, stylesOf } from '../doc/style.js'
import { attr, isElement, parse } from '../doc/xml.js'
import { write } from '../geo/path.js'
import { simplify } from '../geo/simple.js'
import { isWrapper } from './canvas.js'
import { LOOKS } from './studio.js'
import { editWords } from './text.js'

// ---- to the elements

export function removePicked(studio) {
  const draft = studio.doc.draft()
  remove(draft, studio.picked)
  studio.commit(draft, `Delete ${studio.called()}`, { pick: [] })
}

const middleOf = (box) => [box.x + box.width / 2, box.y + box.height / 2]

// away is how far copies that are picked were moved from what they are of; nothing for all else.
function away({ doc, twin }, keys) {
  if (twin?.made.join() !== keys.join()) return [0, 0]
  const [of, made] = [twin.of, keys].map((all) => all.map((key) => doc.drawing.get(key)))
  if (!of.every(Boolean)) return [0, 0]
  const [from, to] = [of, made].map((nodes) => boxOfAll(doc.drawing, nodes))
  if (!from || !to) return [0, 0]
  const [a, b] = [middleOf(from), middleOf(to)]
  return [b[0] - a[0], b[1] - a[1]]
}

// duplicatePicked puts a copy over what is picked, in its place. Of a copy that was moved away since, the next one lies as
// far on again: so come steps, stripes and rows.
export function duplicatePicked(studio) {
  const keys = topmost(studio.nodes).map((node) => node.key)
  const draft = studio.doc.draft()
  const made = duplicate(draft, keys, away(studio, keys))
  unlock(draft, made)
  studio.commit(draft, `Copy ${studio.called()}`, { pick: made })
  studio.twin = { of: keys, made }
}

export function groupPicked(studio) {
  const draft = studio.doc.draft()
  const key = group(draft, studio.picked)
  studio.commit(draft, `Group ${studio.called()}`, { pick: [key] })
}

export function ungroupPicked(studio) {
  const draft = studio.doc.draft()
  const keys = ungroup(draft, studio.nodes.filter((node) => kindOf(node) === 'g').map((node) => node.key))
  if (draft.drawing.text === studio.doc.text) return studio.say('It stays a group', 'What it holds would look different without it.', 'hollow-amber')
  return studio.commit(draft, `Ungroup ${studio.called()}`, { pick: keys })
}

// detachPicked makes copies that follow another element elements of their own.
export function detachPicked(studio) {
  const draft = studio.doc.draft()
  const keys = detach(draft, studio.nodes.filter((node) => kindOf(node) === 'use').map((node) => node.key))
  studio.commit(draft, `Detach ${studio.called()}`, { pick: keys })
}

const does = (title, work) => (studio) => {
  const draft = studio.doc.draft()
  work(draft, studio.picked, studio)
  studio.commit(draft, `${title} ${studio.called()}`)
}

const JOINS = { union: 'Join', subtract: 'Subtract', intersect: 'Intersect', exclude: 'Exclude' }
const joined = (way) => (studio) => {
  const draft = studio.doc.draft()
  const key = combine(draft, studio.picked, way)
  studio.commit(draft, `${JOINS[way]} ${studio.called()}`, { pick: key ? [key] : [] })
  if (!key) studio.say('Nothing was left of them', 'The shapes have no part in common.', 'hollow-amber')
}

// separate makes a shape of each part of a path that stands apart; a hole stays with what it is cut from.
function separate(studio) {
  const draft = studio.doc.draft()
  const [key] = studio.picked
  studio.commit(draft, 'Take it apart', { pick: breakUp(draft, key) })
}

function toPath(studio) {
  const draft = studio.doc.draft()
  for (const node of studio.nodes) if (isShape(node)) asPath(draft, node.key)
  studio.commit(draft, `Make ${studio.called()} a path`)
}

// fewer draws the picked paths with fewer points, none of it further off than nobody sees.
function fewer(studio) {
  const { doc } = studio
  const draft = doc.draft()
  const view = viewOf(doc.drawing)
  let [before, after] = [0, 0]
  for (const node of studio.nodes.filter((one) => kindOf(one) === 'path')) {
    const digits = decimalsOf(draft.drawing).inside(draft.get(node.key))
    const d = write(simplify(pathOf(draft.drawing, draft.get(node.key)), Math.max(view.width, view.height) / 400), digits)
    const had = attr(node, 'd') ?? ''
    if (d.length >= had.length) continue
    ;[before, after] = [before + had.length, after + d.length]
    draft.do((change, drawing) => change.set(drawing.get(node.key), 'd', d))
  }
  if (!before) return studio.say('Nothing to simplify', 'It has no more points than it needs.')
  studio.commit(draft, `Simplify ${studio.called()}`)
  return studio.say('Simplified', `Its path is ${Math.round((1 - after / before) * 100)} % shorter.`)
}

// hide leaves an element out of what is drawn, or puts it back.
export function hide(studio, keys = studio.picked) {
  const draft = studio.doc.draft()
  const own = held(draft, keys)
  const nodes = draft.nodes(own)
  const shown = nodes.some((node) => attr(node, 'display') !== 'none')
  draft.do((change) => nodes.forEach((node) => change.set(node, 'display', shown ? 'none' : null)))
  studio.commit(draft, `${shown ? 'Hide' : 'Show'} ${studio.called(keys)}`)
}

// lock has the pointer go past an element and what is in it, and an AI leave it alone; or takes that back. The layers pick
// it still.
export const allLocked = (nodes) => nodes.length > 0 && nodes.every(isLocked)
export function lock(studio, keys = studio.picked) {
  const draft = studio.doc.draft()
  const nodes = draft.nodes(keys)
  const locked = allLocked(nodes)
  setLocked(draft, locked ? nodes.flatMap(locksOf).map((node) => node.key) : keys, !locked)
  studio.commit(draft, `${locked ? 'Unlock' : 'Lock'} ${studio.called(keys)}`)
}

// Of what is locked an arrow key moves nothing.
export function nudge(studio, dx, dy) {
  const keys = free(studio.nodes).map((node) => node.key)
  if (!keys.length) return
  const draft = studio.doc.draft()
  move(draft, keys, dx, dy)
  studio.commit(draft, `Move ${studio.called(keys)}`, { join: `nudge ${keys}` })
}

// ---- a style to take along

const PAINT = ['fill', 'fill-opacity', 'stroke', 'stroke-opacity', 'stroke-width', 'stroke-linecap', 'stroke-linejoin', 'stroke-dasharray', 'opacity', 'mix-blend-mode']
const TYPE = ['font-family', 'font-size', 'font-weight', 'font-style', 'letter-spacing']
let worn = null // {path, said: {property: value}, plain: {property: a colour in place of a gradient}}

const leafOf = (node) => (isGroup(node) ? drawnKids(node).map(leafOf).find(Boolean) : isShape(node) || kindOf(node) === 'text' ? node : null)

function takeStyle(studio) {
  const { doc } = studio
  const node = leafOf(studio.nodes[0])
  const styles = stylesOf(doc.drawing)
  const said = Object.fromEntries([...PAINT, ...(kindOf(node) === 'text' ? TYPE : [])].map((name) => [name, styles.get(node, name)]))
  const plain = {}
  for (const name of ['fill', 'stroke']) {
    const gradient = gradientOf(doc.drawing, said[name])
    if (gradient) plain[name] = stopsOf(doc.drawing, gradient)[0]?.color ?? 'none'
  }
  worn = { path: doc.path, said, plain }
  studio.say('Its style is copied', `Pick something and paste it with ${caps('Ctrl Alt V').join(' ')}.`, 'green')
}

// wearStyle paints what is picked as that was, each shape for itself. A gradient stands in the file it is from: elsewhere
// its first colour takes its place.
function wearStyle(studio) {
  const { path, said, plain } = worn
  const all = path === studio.doc.path ? said : { ...said, ...plain }
  const leaves = []
  const go = (node) => (isGroup(node) ? drawnKids(node).forEach(go) : (isShape(node) || kindOf(node) === 'text') && leaves.push(node.key))
  studio.nodes.forEach(go)
  studio.edit(`Paste a style on ${studio.called()}`, (draft) =>
    draft.do((change, drawing) => {
      const styles = stylesOf(drawing)
      for (const node of leaves.map((key) => drawing.get(key))) {
        for (const [name, value] of Object.entries(all)) {
          if ((TYPE.includes(name) && kindOf(node) !== 'text') || styles.get(node, name) === value) continue
          // What is so anyway is not said.
          const usual = value === INITIAL[name] && !(inherits(name) && node.parent && styles.get(node.parent, name) !== value)
          dress(change, node, name, usual ? null : value)
        }
      }
    }),
  )
}

// faint sets how much of what is picked shows, by the number keys: 4 is 40 %, 4 and 5 soon after it 45 %, 0 all of it, and
// 0 twice nothing.
const SOON = 700 // ms
const typed = { digit: '', when: 0, of: null }
function faint(studio, digit) {
  const of = studio.picked.join()
  // The second digit goes with the first only while the same things are picked.
  const first = Date.now() - typed.when < SOON && typed.of === of ? typed.digit : ''
  Object.assign(typed, { digit: first ? '' : digit, when: Date.now(), of })
  const share = (first ? Number(first + digit) : Number(digit) * 10 || 100) / 100
  const { picked } = studio
  studio.edit(`Look of ${studio.called()}`, (draft) => draft.do((change, drawing) => picked.forEach((key) => dress(change, drawing.get(key), 'opacity', share === 1 ? null : `${share}`))), { join: `faint ${of}` })
}

// ---- what is picked

const levelOf = (studio) => {
  const { drawing } = studio.doc
  let node = studio.nodes[0]?.parent ?? drawing.root
  if (!studio.nodes.length) for (let kids = drawnKids(node); kids.length === 1 && isWrapper(kids[0]); kids = drawnKids(node)) node = kids[0]
  return drawnKids(node)
}

const pickAll = (studio) => studio.pick(free(levelOf(studio)).map((node) => node.key))

// up picks the group that holds what is picked, or nothing.
function up(studio) {
  const { parent } = studio.nodes[0]
  studio.pick(parent && parent !== studio.doc.drawing.root && !isWrapper(parent) ? [parent.key] : [])
}

// into goes on to what an element holds: its parts, its points, its words.
function into(studio) {
  const [node] = studio.nodes
  if (isGroup(node)) return studio.pick(drawnKids(node).slice(-1).map((kid) => kid.key))
  if (studio.readOnly) return undefined
  if (kindOf(node) === 'text') return editWords(studio.canvas, node.key)
  return isShape(node) && studio.use('points')
}

function next(studio, by) {
  const [now] = studio.nodes.slice(-1)
  const all = levelOf(studio).filter((node) => node === now || !isLocked(node))
  if (!all.length) return
  const at = all.indexOf(now)
  studio.pick([all[at < 0 ? (by > 0 ? all.length - 1 : 0) : (at - by + all.length) % all.length].key])
}

// ---- the clipboard

// copy puts what is picked on the clipboard as a drawing of its own, of the size of this one; with nothing picked the
// whole file.
export function copy(studio) {
  const { doc, bridge } = studio
  const nodes = topmost(studio.nodes)
  if (!nodes.length) return bridge.ui.copy({ text: loose(doc.text) })
  const { markup, defs } = copyOf(doc.drawing, nodes)
  const { root } = doc.drawing
  const view = viewOf(doc.drawing)
  const spaces = root.attrs.filter((a) => /^xmlns/.test(a.name)).map((a) => ` ${a.name}="${a.value}"`).join('')
  return bridge.ui.copy({ text: `<svg${spaces || ' xmlns="http://www.w3.org/2000/svg"'} viewBox="${view.x} ${view.y} ${view.width} ${view.height}">${defs.length ? `<defs>${defs.join('')}</defs>` : ''}${loose(markup.join(''))}</svg>` })
}

// paste puts the drawing in a text into this one: where it was when both have the same size, also over what it is a copy
// of, else in the middle.
export function paste(studio, text) {
  const found = svgIn(text) ?? (/^\s*<[a-z][\w-]*[\s/>]/i.test(text) && !parse(`<g>${text}</g>`).problem ? `<svg xmlns="http://www.w3.org/2000/svg">${text}</svg>` : null)
  if (!found) throw new Error('There is no SVG in what was copied')
  const { root } = parse(found)
  const draft = studio.doc.draft()
  const view = viewOf(draft.drawing)
  const inner = found.slice(root.head, root.tail).trim()
  if (!inner) throw new Error('There is nothing in the SVG that was copied')
  // What it says of its paint on itself goes along in a group.
  const said = root.attrs.filter((a) => /^(fill|stroke|color|opacity|font|text|style|transform$)/.test(a.name)).map((a) => ` ${a.name}="${found.slice(a.valueFrom, a.valueTo)}"`).join('')
  const parts = said ? [`<g${said}>${inner}</g>`] : root.kids.filter(isElement).map((kid) => found.slice(kid.from, kid.to))
  const keys = add(draft, parts)
  unlock(draft, keys)
  const drawn = keys.filter((key) => boxOf(draft.drawing, draft.get(key)))
  const own = viewOf({ root })
  if (own.said && (own.width !== view.width || own.height !== view.height || own.x !== view.x || own.y !== view.y)) {
    const box = boxOfAll(draft.drawing, draft.nodes(drawn))
    if (box) move(draft, drawn, view.x + (view.width - box.width) / 2 - box.x, view.y + (view.height - box.height) / 2 - box.y)
  }
  studio.commit(draft, 'Paste', { pick: keys })
}

// ---- the list

const on = {
  doc: (s) => !!s.doc,
  any: (s) => s.nodes.length > 0,
  many: (s) => topmost(s.nodes).length > 1,
  shapes: (s) => s.nodes.length > 1 && combined(s.doc.drawing, s.nodes).length > 1,
  shape: (s) => s.nodes.length > 0 && s.nodes.every(isShape),
  groups: (s) => s.nodes.some((node) => kindOf(node) === 'g'),
  copies: (s) => s.nodes.length > 0 && s.nodes.every((node) => kindOf(node) === 'use' && targetOf(s.doc.drawing, node)),
}
const writes = (when) => (s) => !s.readOnly && !!s.doc && when(s)
const toggle = (name) => (s) => {
  s[name] = !s[name]
  s.draw()
}
const inPoints = (s) => s.tool === 'points'

export const COMMANDS = [
  { id: 'copy', title: 'Copy', icon: 'copy', keys: 'Ctrl C', native: true, when: on.doc, run: copy },
  { id: 'cut', title: 'Cut', icon: 'scissors', keys: 'Ctrl X', native: true, when: writes(on.any), run: async (s) => (await copy(s), removePicked(s)) },
  { id: 'duplicate', title: 'Duplicate', icon: 'copy-plus', keys: 'Ctrl D', when: writes(on.any), run: duplicatePicked },
  { id: 'delete', title: 'Delete', icon: 'trash', keys: 'Delete', also: 'Backspace', danger: true, when: writes(on.any), run: removePicked },
  { id: 'all', title: 'Pick everything beside it', keys: 'Ctrl A', when: on.doc, run: pickAll },
  { id: 'none', title: 'Pick what holds it, then nothing', keys: 'Escape', also: 'Shift Enter', when: on.any, run: up },
  { id: 'into', title: 'Go into it: its parts, its points, its words', keys: 'Enter', when: (s) => s.nodes.length === 1, run: into },
  { id: 'next', title: 'Pick the next one', keys: 'Tab', when: on.doc, run: (s) => next(s, 1) },
  { id: 'before', title: 'Pick the one before', keys: 'Shift Tab', when: on.doc, run: (s) => next(s, -1) },
  { id: 'group', title: 'Group', icon: 'group', keys: 'Ctrl G', when: writes(on.any), run: groupPicked },
  { id: 'ungroup', title: 'Ungroup', icon: 'ungroup', keys: 'Ctrl Shift G', when: writes(on.groups), run: ungroupPicked },
  { id: 'detach', title: 'Detach the copy', icon: 'unlink', when: writes(on.copies), run: detachPicked },
  { id: 'original', title: 'Pick its original', icon: 'focus', when: (s) => s.nodes.length === 1 && on.copies(s), run: (s) => s.pick([targetOf(s.doc.drawing, s.nodes[0]).key]) },
  { id: 'copies', title: 'Pick its copies', icon: 'copy', when: (s) => s.nodes.length === 1 && shownBy(s.doc.drawing).has(s.nodes[0]), run: (s) => s.pick(shownBy(s.doc.drawing).get(s.nodes[0]).map((node) => node.key)) },
  { id: 'forward', title: 'Bring forward', icon: 'bring-to-front', keys: 'Ctrl ]', when: writes(on.any), run: does('Bring forward', (d, keys) => reorder(d, keys, 'up')) },
  { id: 'back', title: 'Send back', icon: 'send-to-back', keys: 'Ctrl [', when: writes(on.any), run: does('Send back', (d, keys) => reorder(d, keys, 'down')) },
  { id: 'front', title: 'Bring to the front', keys: ']', also: 'Ctrl Shift ]', when: writes(on.any), run: does('Bring to the front', (d, keys) => reorder(d, keys, 'front')) },
  { id: 'bottom', title: 'Send to the back', keys: '[', also: 'Ctrl Shift [', when: writes(on.any), run: does('Send to the back', (d, keys) => reorder(d, keys, 'back')) },
  { id: 'hide', title: 'Hide or show', icon: 'eye-off', keys: 'Ctrl Shift H', when: writes(on.any), run: (s) => hide(s) },
  { id: 'lock', title: 'Lock or unlock', icon: 'lock', keys: 'Ctrl Shift L', when: writes(on.any), run: (s) => lock(s) },
  { id: 'wear', title: 'Copy its style', icon: 'pipette', keys: 'Ctrl Alt C', when: (s) => s.nodes.length === 1 && !!leafOf(s.nodes[0]), run: takeStyle },
  { id: 'dress', title: 'Paste the style', icon: 'paintbrush', keys: 'Ctrl Alt V', when: writes((s) => !!worn && s.nodes.some(leafOf)), run: wearStyle },
  { id: 'union', title: 'Join', icon: 'squares-unite', keys: 'Alt Shift U', when: writes(on.shapes), run: joined('union') },
  { id: 'subtract', title: 'Subtract', icon: 'squares-subtract', keys: 'Alt Shift S', when: writes(on.shapes), run: joined('subtract') },
  { id: 'intersect', title: 'Intersect', icon: 'squares-intersect', keys: 'Alt Shift I', when: writes(on.shapes), run: joined('intersect') },
  { id: 'exclude', title: 'Exclude', icon: 'squares-exclude', keys: 'Alt Shift E', when: writes(on.shapes), run: joined('exclude') },
  { id: 'points', title: 'Edit its points', icon: 'spline-pointer', when: writes((s) => s.nodes.length === 1 && isShape(s.nodes[0])), run: (s) => s.use('points') },
  { id: 'path', title: 'Make it a path', icon: 'spline', keys: 'Ctrl E', when: writes((s) => s.nodes.some((node) => isShape(node) && kindOf(node) !== 'path')), run: toPath },
  { id: 'simplify', title: 'Simplify its path', icon: 'wand-sparkles', when: writes((s) => s.nodes.some((node) => kindOf(node) === 'path')), run: fewer },
  { id: 'apart', title: 'Take it apart', icon: 'unlink', when: writes((s) => s.nodes.length === 1 && kindOf(s.nodes[0]) === 'path' && partsApart(s.doc.drawing, s.nodes[0]).length > 1), run: separate },
  { id: 'words', title: 'Edit its words', icon: 'type', when: writes((s) => s.nodes.length === 1 && kindOf(s.nodes[0]) === 'text'), run: (s) => editWords(s.canvas, s.picked[0]) },
  { id: 'flip-x', title: 'Flip left to right', icon: 'flip-horizontal', keys: 'Shift H', when: writes(on.any), run: does('Flip', (d, keys) => flip(d, keys, 'x')) },
  { id: 'flip-y', title: 'Flip top to bottom', icon: 'flip-vertical', keys: 'Shift V', when: writes(on.any), run: does('Flip', (d, keys) => flip(d, keys, 'y')) },
  { id: 'turn-right', title: 'Turn by 90°', icon: 'rotate-cw', keys: 'Shift R', when: writes(on.any), run: does('Turn', (d, keys) => turn(d, keys, 90)) },
  { id: 'left', title: 'Align left', icon: 'align-start-vertical', keys: 'Alt A', when: writes(on.any), run: does('Align', (d, keys) => align(d, keys, 'left')) },
  { id: 'center', title: 'Align centre', icon: 'align-center-vertical', keys: 'Alt H', when: writes(on.any), run: does('Align', (d, keys) => align(d, keys, 'center')) },
  { id: 'right', title: 'Align right', icon: 'align-end-vertical', keys: 'Alt D', when: writes(on.any), run: does('Align', (d, keys) => align(d, keys, 'right')) },
  { id: 'top', title: 'Align top', icon: 'align-start-horizontal', keys: 'Alt W', when: writes(on.any), run: does('Align', (d, keys) => align(d, keys, 'top')) },
  { id: 'middle', title: 'Align middle', icon: 'align-center-horizontal', keys: 'Alt V', when: writes(on.any), run: does('Align', (d, keys) => align(d, keys, 'middle')) },
  { id: 'low', title: 'Align bottom', icon: 'align-end-horizontal', keys: 'Alt S', when: writes(on.any), run: does('Align', (d, keys) => align(d, keys, 'bottom')) },
  { id: 'spread-x', title: 'Space evenly across', icon: 'align-horizontal-space-between', keys: 'Alt Shift H', when: writes((s) => topmost(s.nodes).length > 2), run: does('Space', (d, keys) => spread(d, keys, 'x')) },
  { id: 'spread-y', title: 'Space evenly down', icon: 'align-vertical-space-between', keys: 'Alt Shift V', when: writes((s) => topmost(s.nodes).length > 2), run: does('Space', (d, keys) => spread(d, keys, 'y')) },
  { id: 'zoom-in', title: 'Zoom in', icon: 'zoom-in', keys: 'Ctrl =', also: 'Ctrl +', when: on.doc, run: (s) => s.canvas.stage.zoomIn() },
  { id: 'zoom-out', title: 'Zoom out', icon: 'zoom-out', keys: 'Ctrl -', when: on.doc, run: (s) => s.canvas.stage.zoomOut() },
  { id: 'zoom-fit', title: 'The whole drawing', icon: 'maximize', keys: 'Shift 1', also: 'Ctrl 0', when: on.doc, run: (s) => s.canvas.fit() },
  { id: 'zoom-picked', title: 'What is picked', icon: 'focus', keys: 'Shift 2', when: on.any, run: (s) => s.canvas.fit({ picked: true }) },
  { id: 'zoom-real', title: 'One unit a pixel', icon: 'scan', keys: 'Shift 0', when: on.doc, run: (s) => s.canvas.stage.zoomTo(1) },
  { id: 'grid', title: 'Show the grid', icon: 'grid-3x3', keys: 'Shift G', check: (s) => s.isGrid, when: on.doc, run: (s) => ((s.grid = !s.isGrid), s.draw()) },
  { id: 'keylines', title: 'Show the keylines', icon: 'crosshair', keys: 'Shift K', check: (s) => s.keylines, when: on.doc, run: toggle('keylines') },
  { id: 'snaps', title: 'Snap to the grid and to others', icon: 'magnet', keys: 'Shift S', check: (s) => s.snaps, when: on.doc, run: toggle('snaps') },
  { id: 'checker', title: 'Show where it is see-through', icon: 'eye', keys: 'Shift C', check: (s) => s.checker, when: on.doc, run: toggle('checker') },
  { id: 'ground', title: 'On light or on dark', icon: 'sun-moon', keys: 'D', when: on.doc, run: (s) => s.under.turn() },
  { id: 'follow', title: 'Follow what an AI does', icon: 'crosshair', check: (s) => s.follows, when: () => true, run: toggle('follows') },
  { id: 'code', title: 'Show its code', icon: 'code', keys: 'Ctrl U', check: (s) => s.pane === 'code', when: on.doc, run: (s) => s.openCode(s.nodes[0]) },
  { id: 'icons', title: 'Make an app’s icons', icon: 'app-window', when: (s) => !!s.doc && !s.doc.drawing.problem, run: (s) => s.make('pack', { drawing: s.doc.drawing, path: s.doc.path }) },
  { id: 'gallery', title: 'All drawings', icon: 'layout-grid', keys: 'Ctrl Backspace', when: on.doc, run: (s) => s.go('gallery') },
  { id: 'help', title: 'The keys', icon: 'keyboard', keys: '?', when: on.doc, run: (s) => s.openKeys() },
]
export const command = (id) => COMMANDS.find((one) => one.id === id)

export const TOOLS = [
  { id: 'select', title: 'Pick and move', icon: 'mouse-pointer', keys: 'V' },
  { id: 'points', title: 'Points', icon: 'spline-pointer', keys: 'A', about: 'Drag a point or a side; press a side for a new point; press a point twice to make it smooth or a corner.' },
  { id: 'pen', title: 'Pen', icon: 'pen-tool', keys: 'P', about: 'Press for a corner, drag for a curve. The first point closes it, the last one or Enter ends it, Backspace takes the last point back.' },
  { id: 'pencil', title: 'Pencil', icon: 'pencil', keys: 'Shift P', about: 'Draw by hand: the line becomes a few smooth curves.' },
  { id: 'rect', title: 'Rectangle', icon: 'square', keys: 'R' },
  { id: 'ellipse', title: 'Ellipse', icon: 'circle', keys: 'O' },
  { id: 'line', title: 'Line', icon: 'slash', keys: 'L' },
  { id: 'polygon', title: 'Polygon', icon: 'hexagon', keys: 'Y', about: 'While you draw, the up and down arrows give it more or fewer corners.' },
  { id: 'star', title: 'Star', icon: 'star', keys: 'S', about: 'While you draw, up and down give it more or fewer points, left and right cut it deeper or less.' },
  { id: 'text', title: 'Text', icon: 'type', keys: 'T' },
  { id: 'gradient', title: 'Gradient', icon: 'blend', keys: 'G', about: 'Drag over a shape from where its colours begin to where they end. Pull the ends and the stops; press the line for another stop.' },
  { id: 'scale', title: 'Scale, lines and all', icon: 'scaling', keys: 'K' },
  { id: 'hand', title: 'Look around', icon: 'hand', keys: 'H' },
]

const byKeys = new Map(COMMANDS.flatMap((one) => (one.native ? [] : [one.keys, one.also].filter(Boolean).map((keys) => [keys, one]))))
const ARROWS = { ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] }

const HELD = /^(Ctrl|Alt) /
// press does what a key says, and answers whether it said anything. A key with Ctrl or Alt is the studio's also while it
// can do nothing: it would split a terminal in the app then, or show the page's source in the browser.
export function press(studio, event) {
  const keys = chord(event)
  const { canvas } = studio
  const { points, pen } = canvas
  const arrow = !event.ctrlKey && !event.metaKey && !event.altKey && ARROWS[event.key]
  const far = studio.step * (event.shiftKey ? 10 : 1)
  const run = (work) => (studio.attempt(work), true)
  if (pen.works) {
    if (keys === 'Enter' || keys === 'Escape') return run(() => pen.end())
    if (/^(Backspace|Delete|Ctrl Z)$/.test(keys)) return run(() => pen.back())
  }
  if (inPoints(studio) && !studio.readOnly && points.shape(studio.doc.drawing)) {
    const there = points.picked.length > 0
    if (keys === 'Escape' || keys === 'Enter') return run(() => (there && keys === 'Escape' ? points.pick([]) : studio.use('select')))
    if (keys === 'Ctrl A') return run(() => points.all())
    if (keys === 'Tab' || keys === 'Shift Tab') return run(() => points.next(event.shiftKey ? -1 : 1))
    if (there && /^(Backspace|Delete)$/.test(keys)) return run(() => points.remove())
    if (there && arrow) return run(() => points.nudge(arrow[0] * far, arrow[1] * far))
  }
  if (studio.tool === 'gradient' && !studio.readOnly && !event.ctrlKey && !event.metaKey && !event.altKey && canvas.ramp.press(event, arrow ? arrow[0] || arrow[1] : 0)) return true
  if (keys === 'Escape' && studio.tool !== 'select') return run(() => studio.use('select'))
  const found = byKeys.get(keys)
  if (found?.when(studio)) return run(() => found.run(studio))
  if (found && HELD.test(keys)) return true
  const tool = TOOLS.find((one) => one.keys === keys)
  if (tool && (!studio.readOnly || LOOKS.includes(tool.id))) return run(() => studio.use(tool.id))
  if (/^\d$/.test(keys) && !studio.readOnly && studio.picked.length) return run(() => faint(studio, keys))
  if (!arrow) return false
  if (studio.picked.length && !studio.readOnly) return run(() => nudge(studio, arrow[0] * far, arrow[1] * far))
  const { at } = canvas.stage
  canvas.stage.set({ x: at.x - arrow[0] * 40, y: at.y - arrow[1] * 40 })
  return true
}
