// way-commands.js: what a person can do in the ways of working that are not for whole objects (ways.js): each command once,
// with its words, its key and when it is there, as commands.js has those of the model. `way` says in which ways.
import { change } from '../doc/edit.js'
import { LABELS, MASK } from './sculpting.js'
import { WAYS } from './ways.js'

const WIDER = 1.18 // how much wider one press has a brush be
const inWay = (...ways) => (s) => ways.includes(s.ways.way)
const own = (s) => s.ways.set[s.ways.way]
const go = (way) => (s) => s.ways.go(s.ways.way === way ? 'objects' : way)

// ---- for a brush

const widen = (by) => (s) => s.ways.change({ size: Math.min(600, Math.max(4, own(s).size * by)) })
const mirrored = (s) => {
  const { mirror } = own(s)
  s.ways.change({ mirror: mirror.includes('x') ? mirror.filter((one) => one !== 'x') : [...mirror, 'x'] })
}

// ---- a mask

const marks = (s) => s.ways.held?.state?.layers.get(`mark ${MASK}`)?.data
const isMasked = (s) => inWay('sculpt')(s) && Boolean(marks(s)?.some((n) => n > 0))
function mark(s, title, fields) {
  const { held } = s.ways
  s.edit(`${title}: ${held.name}`, (scene) => change(scene, held.name, { modifiers: [...(held.object.modifiers ?? []), { kind: 'mark', ...fields }] }))
}
// cleared are the changes of an object without the mask that was painted last, where nothing came after it that goes by it.
export function cleared(modifiers) {
  let end = modifiers.length
  while (end && modifiers[end - 1].kind === 'mark' && (modifiers[end - 1].name ?? MASK) === MASK) end--
  const left = modifiers.slice(0, end)
  if (!left.some((one) => one.kind === 'mark' && (one.name ?? MASK) === MASK)) return left
  return [...left, { kind: 'mark', select: { all: true }, value: 0, how: 'only' }]
}
function invert(s) {
  const all = marks(s)
  if (all?.every((n) => n >= 1)) return clear(s)
  return mark(s, 'Turn the mask round', all ? { select: { not: { mark: MASK } }, how: 'only' } : { select: { all: true } })
}
function clear(s) {
  const { held } = s.ways
  s.edit(`No mask: ${held.name}`, (scene) => change(scene, held.name, { modifiers: cleared(held.object.modifiers ?? []) }))
}
function soften(s) {
  const { held, hand } = s.ways
  const soft = Number(hand.radius({ place: s.ways.middle(), copy: held.copies()[0] }).toPrecision(2))
  mark(s, 'Soften the mask', { select: { mark: MASK, soft }, how: 'only' })
}

const brushes = Object.keys(LABELS)
const nextBrush = (by) => (s) => s.ways.change({ brush: brushes[(brushes.indexOf(own(s).brush) + by + brushes.length) % brushes.length] })

export const WAY_COMMANDS = [
  { id: 'way-objects', title: 'Back to objects', icon: 'box', keys: 'Escape', when: (s) => s.ways.on, run: go('objects') },
  { id: 'wider', title: 'Wider brush', icon: 'maximize-2', keys: ']', when: inWay('sculpt'), run: widen(WIDER) },
  { id: 'narrower', title: 'Narrower brush', icon: 'minimize-2', keys: '[', when: inWay('sculpt'), run: widen(1 / WIDER) },
  { id: 'mirrored', title: 'The same on the other side', icon: 'mirrored', keys: 'X', check: (s) => own(s).mirror.includes('x'), when: inWay('sculpt'), run: mirrored },
  { id: 'less', title: 'The other way round', icon: 'flip-vertical', keys: 'D', check: (s) => own(s).less, when: inWay('sculpt'), run: (s) => s.ways.change({ less: !own(s).less }) },
  { id: 'brush-next', title: 'The next brush', keys: '.', when: inWay('sculpt'), run: nextBrush(1) },
  { id: 'brush-before', title: 'The brush before', keys: ',', when: inWay('sculpt'), run: nextBrush(-1) },
  { id: 'brush-mask', title: 'Paint a mask', icon: 'brush-mask', keys: 'M', check: (s) => own(s).brush === MASK, when: inWay('sculpt'), run: (s) => s.ways.change({ brush: own(s).brush === MASK ? 'draw' : MASK }) },
  { id: 'mask-invert', title: 'Turn the mask round', icon: 'contrast', keys: 'Ctrl I', when: inWay('sculpt'), run: invert },
  { id: 'mask-soften', title: 'Soften the mask', icon: 'droplet', when: isMasked, run: soften },
  { id: 'mask-clear', title: 'Take the mask away', icon: 'eraser', keys: 'Alt M', when: isMasked, run: clear },
  { id: 'refine', title: 'Finer mesh for this brush', icon: 'grid-3x3', keys: 'Shift R', when: (s) => inWay('sculpt')(s) && s.ways.held?.form === null, run: (s) => s.ways.hand.refine() },
]
export const wayCommand = (id) => WAY_COMMANDS.find((one) => one.id === id)

// GOES are the ways themselves, for the lists of all commands.
export const GOES = Object.entries(WAYS).filter(([way]) => way !== 'objects').map(([way, { title, icon, keys, about }]) => ({
  id: `way-${way}`,
  title: `${title}: ${about[0].toLowerCase()}${about.slice(1)}`,
  icon,
  keys,
  goes: true,
  check: (s) => s.ways?.way === way,
  when: (s) => !!s.ways && !!s.doc && !s.ways.why(),
  run: go(way),
}))

// pressIn does what a key says in the way that is on, and answers whether it said anything there.
export function pressIn(studio, keys) {
  const found = WAY_COMMANDS.find((one) => (one.keys === keys || one.also === keys) && one.when(studio))
  if (!found) return false
  studio.attempt(() => found.run(studio))
  return true
}

