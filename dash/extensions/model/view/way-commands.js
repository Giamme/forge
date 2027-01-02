// way-commands.js: what a person can do in the ways of working that are not for whole objects (ways.js): each command once,
// with its words, its key and when it is there, as commands.js has those of the model. `ways` says in which.
import { PAINTS } from '../paint/fields.js'
import { change } from '../doc/edit.js'
import { find, kindOf, walk } from '../doc/scene.js'
import { netOf } from '../geo/net.js'
import { groupsOf, turnedInto } from './choosing.js'
import { Slide } from './pulling.js'
import { LABELS, LEVELS, MASK } from './sculpting.js'
import { WAYS } from './ways.js'

const WIDER = 1.18 // how much wider one press has a brush be
const inWay = (...ways) => (s) => ways.includes(s.ways.way)
const own = (s) => s.ways.set[s.ways.way]
const worksIn = (kind) => (s) => s.ways.way === 'paint' && kind in PAINTS
const go = (way) => (s) => s.ways.go(s.ways.way === way ? 'objects' : way)

// ---- for a brush

const widen = (by) => (s) => s.ways.change(own(s).wide ? { wide: Number((own(s).wide * by).toPrecision(3)) } : { size: Math.min(600, Math.max(4, own(s).size * by)) })
const mirrored = (s) => {
  const { mirror } = own(s)
  s.ways.change({ mirror: mirror.includes('x') ? mirror.filter((one) => one !== 'x') : [...mirror, 'x'] })
}

const level = (by) => (s) => s.ways.change({ level: Math.min(LEVELS.length - 1, Math.max(0, own(s).level + by)) })
const onForm = (s) => inWay('sculpt')(s) && own(s).level < LEVELS.length - 1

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
  return mark(s, 'Invert the mask', all ? { select: { not: { mark: MASK } }, how: 'only' } : { select: { all: true } })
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

// ---- for a mesh

const hand = (s) => s.ways.hand
// inMesh is the way itself, and mesh that its points, edges and faces are worked on, and no pen is out (pen.js).
const inMesh = inWay('mesh')
const mesh = (s) => inMesh(s) && !hand(s).pen
const some = (s) => mesh(s) && Boolean(hand(s).of) && hand(s).picked.size > 0
// whole says that the body itself is worked on, and not a form of it, which only moves its points.
const whole = (s) => mesh(s) && s.ways.held.form === null
const cutting = (s) => whole(s) && some(s)
const isKind = (...kinds) => (s) => cutting(s) && kinds.includes(own(s).kind)
const amount = (what) => (s, waits) => hand(s).begin(what, { waits: Boolean(waits) })
// does is a change of what is picked that needs no more to be said.
// as picks of another kind: whoever asks for it with a pen in the hand lays that down.
const as = (kind) => (s) => {
  if (hand(s).pen) s.ways.change({ part: 'edit' })
  hand(s).as(kind)
}
const does = (title, kind, fields = () => ({}), after = 'new') => (s) => hand(s).apply(`${title} ${hand(s).called} of ${s.ways.held.name}`, { kind, select: hand(s).both(), ...fields(s) }, { after })
// each is such a one that makes one thing of all that it is about: so it is one of its own for each side.
const each = (title, kind, fields) => (s) => hand(s).apply(`${title} ${hand(s).called} of ${s.ways.held.name}`, hand(s).whom().parts.map(({ select }) => ({ kind, select, ...fields })), { after: 'none' })
// here is where a menu opens that a key asks for: at the pointer, or over the middle of the view.
const here = (s) => {
  const { left, top, width, height } = s.stage.el.getBoundingClientRect()
  const { x, y } = s.stage.hands.at ?? { x: width / 2, y: height / 2 }
  return { x: left + x, y: top + y }
}
const ask = (s, anchor, items) => s.bridge.menu(anchor ?? here(s), items.map((one) => one && { ...one, run: () => s.attempt(() => one.run(s)) }))

function bridge(s) {
  const { of, kind, picked } = hand(s)
  const groups = groupsOf(of, kind, picked)
  if (groups.length !== 2) throw new Error(`Pick two ends for a bridge, faces or open edges: now they are ${groups.length === 1 ? 'one' : groups.length}`)
  // Two ends of one side have two of the other beside them, which get a bridge of their own.
  const sides = hand(s).sides().filter(({ ids }) => groupsOf(of, kind, ids).length === 2)
  const all = sides.length === 2 ? sides.map(({ ids }) => groupsOf(of, kind, ids)) : [groups]
  return hand(s).apply(`Bridge in ${s.ways.held.name}`, all.map((ends) => ({ kind: 'bridge', from: hand(s).choiceOf(kind, ends[0]), to: hand(s).choiceOf(kind, ends[1]) })), { after: 'new' })
}

const removing = (s, anchor) =>
  ask(s, anchor, [
    { title: 'Delete the faces', icon: 'trash', danger: true, run: () => hand(s).apply(`Delete faces of ${s.ways.held.name}`, { kind: 'delete', select: facesOfPicked(s) }, { after: 'none' }) },
    null,
    ...[['faces', 'Make the faces one'], ['edges', 'Take the edges out'], ['points', 'Take the points out']].map(([what, title]) => ({
      title: `${title}, and stay closed`,
      disabled: what === 'faces' ? own(s).kind !== 'faces' : what === 'edges' && own(s).kind === 'points',
      run: () => dissolve(s, what),
    })),
    { title: 'Make the points one', icon: 'merge', run: () => each('Merge', 'merge', { how: 'one' })(s) },
  ])
// facesOfPicked are the faces that are picked, or those that have what is.
function facesOfPicked(s) {
  const { of, kind } = hand(s)
  const net = netOf(of)
  return kind === 'faces' ? hand(s).both() : hand(s).both('faces', (picked) => new Set([...picked].flatMap((id) => (kind === 'edges' ? net.edges[id].faces : net.around(id)))))
}
function dissolve(s, what) {
  const { of, kind } = hand(s)
  const select = hand(s).both(what, (picked) => turnedInto(of, kind, what, picked))
  return hand(s).apply(`Dissolve ${what} of ${s.ways.held.name}`, { kind: 'dissolve', select, ...(what === 'faces' ? {} : { what }) }, { after: 'none' })
}

const merging = (s, anchor) =>
  ask(s, anchor, [
    { title: 'All into one, in their middle', run: () => each('Merge', 'merge', { how: 'one' })(s) },
    { title: 'Each patch into one', run: () => does('Merge', 'merge', () => ({ how: 'parts' }), 'none')(s) },
    { title: 'Those that lie on one another', run: () => does('Merge', 'merge', () => ({}), 'none')(s) },
  ])

// others are the bodies that this one can be cut with.
function cutWith(s, anchor) {
  const { name } = s.ways.held
  const own_ = find(s.scene, name)
  const list = []
  walk(s.scene, (one) => {
    if (one === own_.object || own_.path.includes(one)) return one !== own_.object
    if (['shape', 'join', 'file'].includes(kindOf(one))) list.push(one.name)
    return !one.join
  })
  if (!list.length) throw new Error('There is no other body in the model to cut it with')
  const cut = async (how, other) => {
    await hand(s).apply(`${{ subtract: 'Cut', union: 'Join', intersect: 'Share' }[how]} ${name} with ${other}`, { kind: 'boolean', with: other, ...(how === 'subtract' ? {} : { how }) }, { after: 'new' })
    // It goes by where the other one is, which stays for that, and stands before what came of it.
    if (!find(s.scene, other)?.object.hidden) s.ways.says(`${other} is still there: hide it to see what came of it`)
  }
  const by = (how) => list.slice(0, 40).map((other) => ({ title: other, run: () => s.attempt(() => cut(how, other)) }))
  return s.bridge.menu(anchor ?? here(s), [
    { title: 'Cut out of it', icon: 'squares-subtract', items: by('subtract') },
    { title: 'Join on to it', icon: 'squares-unite', items: by('union') },
    { title: 'Leave what both share', icon: 'squares-intersect', items: by('intersect') },
  ])
}

const dressing = (s, anchor) =>
  ask(s, anchor, [
    { title: 'That of the object', run: () => does('Material on', 'dress', () => ({}), 'same')(s) },
    null,
    ...Object.keys(s.scene.materials).slice(0, 60).map((material) => ({ title: material, run: () => does(`${material} on`, 'dress', () => ({ material }), 'same')(s) })),
  ])

async function naming(s) {
  const { value } = await s.bridge.ui.prompt({ title: 'Name what is picked', label: 'Name', value: '', confirm: 'Name it' })
  const name = value?.trim()
  if (!name) return
  const { kind } = own(s)
  await hand(s).apply(`Name ${hand(s).called}: ${name}`, { kind: kind === 'faces' ? 'tag' : 'mark', select: hand(s).choice(), name }, { after: 'same' })
}

// ---- for a light mesh over a sculpt: `over` says of a command that it is for that alone

const overSculpt = (s) => inMesh(s) && Boolean(hand(s).sculpt)
const holds = (part, key, tool) => ({
  check: (s) => hand(s).part === part && own(s)[key] === tool,
  when: (s) => overSculpt(s) && (part !== 'flow' || hand(s).flows),
  run: (s) => (hand(s).pen?.open && hand(s).pen.stop(), s.ways.change({ part, [key]: tool })),
})
const lined = (s) => inMesh(s) && Boolean(hand(s).pen?.chosen)

// even evens points out: what is picked, or all of the mesh. Pressed again it goes on. On a sculpt they stay on that, elsewhere
// in the surface that they make.
function even(s) {
  const { ways } = s
  const own_ = hand(s)
  const title = `Even out ${own_.picked.size ? own_.called : 'the points'} of ${ways.held.name}`
  const picked = own_.picked.size ? own_.choice({ points: true }) : { all: true }
  return own_.apply(title, { kind: 'relax', select: picked, ...(own_.stays ? { on: own_.sculpt } : { keep: true }), ...own_.mirrored }, { after: 'same' })
}

function bothToo(s) {
  const own_ = hand(s)
  const on = own_.axes.length > 0
  if (own_.part === 'flow' && own_.pen.change) return own_.pen.write(on ? `Each side of ${s.ways.held.name} by itself` : `Both sides of ${s.ways.held.name} alike`, { mirror: on ? null : ['x'] })
  return s.ways.change({ both: !on })
}

const pickNext = (by) => (s) => {
  const { of, kind, picked } = hand(s)
  const count = { faces: of.faces.length, edges: netOf(of).edges.length, points: of.points.length / 3 }[kind]
  const last = [...picked].at(-1)
  hand(s).pick([last === undefined ? (by > 0 ? 0 : count - 1) : (last + by + count) % count])
}

const brushes = Object.keys(LABELS)
const nextBrush = (by) => (s) => s.ways.change({ brush: brushes[(brushes.indexOf(own(s).brush) + by + brushes.length) % brushes.length] })

// layered says whether a layer is picked in the tree.
const layered = (s) => inWay('paint')(s) && Boolean(s.texturing?.layer)

export const WAY_COMMANDS = [
  { id: 'way-objects', title: 'Back to objects', icon: 'box', keys: 'Escape', when: (s) => s.ways.on, run: go('objects') },
  { id: 'wider', ways: ['sculpt', 'paint'], title: 'Wider brush', icon: 'maximize-2', keys: ']', when: inWay('sculpt', 'paint'), run: widen(WIDER) },
  { id: 'narrower', ways: ['sculpt', 'paint'], title: 'Narrower brush', icon: 'minimize-2', keys: '[', when: inWay('sculpt', 'paint'), run: widen(1 / WIDER) },
  { id: 'mirrored', ways: ['sculpt', 'paint'], title: 'The same on the other side', icon: 'mirrored', keys: 'X', check: (s) => own(s).mirror.includes('x'), when: inWay('sculpt', 'paint'), run: mirrored },
  { id: 'less', ways: ['sculpt'], title: 'Reverse the brush', icon: 'flip-vertical', keys: 'D', check: (s) => own(s).less, when: inWay('sculpt'), run: (s) => s.ways.change({ less: !own(s).less }) },
  { id: 'brush-next', ways: ['sculpt'], title: 'The next brush', keys: '.', when: inWay('sculpt'), run: nextBrush(1) },
  { id: 'brush-before', ways: ['sculpt'], title: 'The brush before', keys: ',', when: inWay('sculpt'), run: nextBrush(-1) },
  { id: 'level-larger', ways: ['sculpt'], title: 'Work on larger forms', icon: 'chevron-up', keys: 'PageUp', when: inWay('sculpt'), run: level(-1) },
  { id: 'level-finer', ways: ['sculpt'], title: 'Work on finer forms', icon: 'chevron-down', keys: 'PageDown', when: inWay('sculpt'), run: level(1) },
  { id: 'form-alone', ways: ['sculpt'], title: 'Hide the fine detail', icon: 'form-alone', keys: 'W', check: (s) => own(s).bare && onForm(s), when: onForm, run: (s) => s.ways.change({ bare: !own(s).bare }) },
  { id: 'brush-mask', ways: ['sculpt'], title: 'Paint a mask', icon: 'brush-mask', keys: 'M', check: (s) => own(s).brush === MASK, when: inWay('sculpt'), run: (s) => s.ways.change({ brush: own(s).brush === MASK ? 'draw' : MASK }) },
  { id: 'mask-invert', ways: ['sculpt'], title: 'Invert the mask', icon: 'contrast', keys: 'Ctrl I', when: inWay('sculpt'), run: invert },
  { id: 'mask-soften', ways: ['sculpt'], title: 'Soften the mask', icon: 'droplet', when: isMasked, run: soften },
  { id: 'mask-clear', ways: ['sculpt'], title: 'Take the mask away', icon: 'eraser', keys: 'Alt M', when: isMasked, run: clear },
  { id: 'flow-line', ways: ['mesh'], over: true, title: 'Draw a line that edges follow', icon: 'flow-line', keys: 'D', ...holds('flow', 'pen', 'line') },
  { id: 'flow-ring', ways: ['mesh'], over: true, title: 'Ring round a limb', icon: 'flow-ring', keys: 'O', ...holds('flow', 'pen', 'ring') },
  { id: 'flow-round', ways: ['mesh'], over: true, title: 'Rings about an eye or a mouth', icon: 'flow-round', keys: 'Shift O', ...holds('flow', 'pen', 'round') },
  { id: 'flow-dense', ways: ['mesh'], over: true, title: 'Smaller faces in a place', icon: 'flow-dense', keys: 'J', ...holds('flow', 'pen', 'dense') },
  { id: 'flow-pick', ways: ['mesh'], over: true, title: 'Pick a line', icon: 'mouse-pointer', keys: 'Shift D', ...holds('flow', 'pen', 'pick') },
  { id: 'lay-quad', ways: ['mesh'], over: true, title: 'Lay a face by four corners, or pull an edge out', icon: 'lay-quad', keys: 'Q', ...holds('lay', 'lays', 'quad') },
  { id: 'lay-strip', ways: ['mesh'], over: true, title: 'Lay a row of faces', icon: 'lay-strip', keys: 'T', ...holds('lay', 'lays', 'strip') },
  { id: 'lay-ring', ways: ['mesh'], over: true, title: 'Lay a band round a limb', icon: 'lay-ring', keys: 'U', ...holds('lay', 'lays', 'ring') },
  { id: 'lay-round', ways: ['mesh'], over: true, title: 'Lay a band about an eye or a mouth', icon: 'lay-round', keys: 'Shift U', ...holds('lay', 'lays', 'round') },
  { id: 'lay-patch', ways: ['mesh'], over: true, title: 'Fill a field between four corners', icon: 'lay-patch', keys: 'Shift Q', ...holds('lay', 'lays', 'patch') },
  { id: 'corner-back', ways: ['mesh'], over: true, title: 'Take the last corner back', keys: 'Backspace', when: (s) => inMesh(s) && Boolean(hand(s).pen?.corners?.length), run: (s) => hand(s).pen.back() },
  { id: 'both-sides', ways: ['mesh'], over: true, title: 'The same on the other side', icon: 'mirrored', keys: 'Alt X', check: (s) => hand(s).axes.length > 0, when: overSculpt, run: bothToo },
  { id: 'stays', ways: ['mesh'], over: true, title: 'Points stay on the sculpt', icon: 'magnet', keys: 'Shift M', check: (s) => own(s).stays, when: (s) => overSculpt(s) && mesh(s), run: (s) => s.ways.change({ stays: !own(s).stays }) },
  { id: 'odd', ways: ['mesh'], title: 'Mark points without four edges', icon: 'op-odd', keys: 'Alt O', check: (s) => own(s).odd, when: inMesh, run: (s) => (s.ways.change({ odd: !own(s).odd }), hand(s).again()) },
  { id: 'points', ways: ['mesh'], title: 'Points', icon: 'op-points', keys: 'Alt 1', check: (s) => mesh(s) && own(s).kind === 'points', when: inMesh, run: as('points') },
  { id: 'edges', ways: ['mesh'], title: 'Edges', icon: 'op-edges', keys: 'Alt 2', check: (s) => mesh(s) && own(s).kind === 'edges', when: inMesh, run: as('edges') },
  { id: 'faces', ways: ['mesh'], title: 'Faces', icon: 'op-faces', keys: 'Alt 3', check: (s) => mesh(s) && own(s).kind === 'faces', when: inMesh, run: as('faces') },
  { id: 'pick-box', ways: ['mesh'], title: 'Pick with a box', icon: 'square-dashed-mouse-pointer', keys: 'B', check: (s) => hand(s).boxing, when: mesh, run: (s) => ((hand(s).boxing = !hand(s).boxing), s.draw('panes')) },
  { id: 'pick-all', ways: ['mesh'], title: 'Pick all of it', keys: 'Ctrl A', when: mesh, run: (s) => hand(s).all() },
  { id: 'pick-none', ways: ['mesh'], title: 'Pick nothing', keys: 'Alt A', when: some, run: (s) => hand(s).pick([]) },
  { id: 'pick-others', ways: ['mesh'], title: 'Pick all but that', keys: 'Ctrl I', when: mesh, run: (s) => hand(s).turnRound() },
  { id: 'pick-more', ways: ['mesh'], title: 'Pick those beside it too', keys: '=', also: '+', when: some, run: (s) => hand(s).more(1) },
  { id: 'pick-less', ways: ['mesh'], title: 'Leave its rim out', keys: '-', when: some, run: (s) => hand(s).more(-1) },
  { id: 'pick-next', ways: ['mesh'], title: 'Pick the next', keys: 'N', when: mesh, run: pickNext(1) },
  { id: 'pick-before', ways: ['mesh'], title: 'Pick the one before', keys: 'Shift N', when: mesh, run: pickNext(-1) },
  { id: 'fit-mesh', ways: ['mesh'], title: 'Look at what is picked', keys: 'F', when: some, run: (s) => s.ways.fit() },
  { id: 'extrude', ways: ['mesh'], title: 'Extrude', icon: 'op-extrude', keys: 'E', when: isKind('faces', 'edges'), run: amount('extrude') },
  { id: 'inset', ways: ['mesh'], title: 'Inset', icon: 'op-inset', keys: 'I', when: isKind('faces'), run: amount('inset') },
  { id: 'bevel', ways: ['mesh'], title: 'Bevel', icon: 'op-bevel', keys: 'Ctrl B', when: cutting, run: amount('bevel') },
  { id: 'loopcut', ways: ['mesh'], title: 'Loop cut', icon: 'op-loopcut', keys: 'Ctrl R', check: (s) => hand(s).tool === 'loopcut', when: whole, run: (s) => hand(s).use('loopcut') },
  { id: 'knife', ways: ['mesh'], title: 'Knife: two places', icon: 'slice', keys: 'K', check: (s) => hand(s).tool === 'knife', when: whole, run: (s) => hand(s).use('knife') },
  { id: 'slide', ways: ['mesh'], title: 'Slide along its edges', icon: 'op-slide', keys: 'Shift G', when: cutting, run: (s) => hand(s).follows((at) => new Slide(s.stage, s, at)) },
  { id: 'relax', ways: ['mesh'], title: 'Even the points out', icon: 'op-relax', keys: 'Shift E', when: whole, run: even },
  { id: 'bridge', ways: ['mesh'], title: 'Bridge two ends', icon: 'op-bridge', keys: 'Shift B', when: isKind('faces', 'edges'), run: bridge },
  { id: 'fill', ways: ['mesh'], title: 'Fill a hole', icon: 'op-fill', keys: 'Shift F', when: whole, run: (s) => (some(s) && own(s).kind === 'edges' ? does('Fill', 'fill')(s) : hand(s).apply(`Fill the holes of ${s.ways.held.name}`, { kind: 'fill' }, { after: 'new' })) },
  { id: 'merge', ways: ['mesh'], title: 'Merge points', icon: 'merge', keys: 'M', menu: true, when: cutting, run: merging },
  { id: 'divide', ways: ['mesh'], title: 'Divide', icon: 'grid-2x2', when: isKind('faces'), run: does('Divide', 'divide') },
  { id: 'split', ways: ['mesh'], title: 'Split off', icon: 'split', keys: 'Y', when: isKind('faces'), run: does('Split', 'split') },
  { id: 'remove', ways: ['mesh'], title: 'Delete or dissolve', icon: 'trash', keys: 'X', also: 'Delete', menu: true, danger: true, when: (s) => cutting(s) || lined(s), run: (s, anchor) => (lined(s) ? hand(s).pen.drop() : removing(s, anchor)) },
  { id: 'flip', ways: ['mesh'], title: 'Turn faces over', icon: 'flip-vertical', keys: 'Alt N', when: isKind('faces'), run: does('Turn over', 'flip', () => ({}), 'same') },
  { id: 'thicken', ways: ['mesh'], title: 'Give it a thickness', icon: 'op-solidify', when: whole, run: amount('solidify') },
  { id: 'mirror-mesh', ways: ['mesh'], title: 'Make its left the mirror of its right', icon: 'mirrored', when: whole, run: (s) => hand(s).apply(`Mirror ${s.ways.held.name}`, { kind: 'mirror' }, { after: 'none' }) },
  { id: 'boolean', ways: ['mesh'], title: 'Cut or join with another body', icon: 'squares-subtract', menu: true, when: whole, run: cutWith },
  { id: 'dress', ways: ['mesh'], title: 'Material on these faces', icon: 'palette', menu: true, when: isKind('faces'), run: dressing },
  { id: 'name', ways: ['mesh'], title: 'Name what is picked', icon: 'tag', keys: 'F2', when: cutting, run: naming },
  { id: 'mask-picked', ways: ['mesh'], title: 'Mask what is picked', icon: 'brush-mask', when: cutting, run: does('Mask', 'mark', () => ({}), 'same') },
  { id: 'paint-brush', ways: ['paint'], title: 'Paint with a brush', icon: 'paintbrush', keys: 'B', check: (s) => own(s).tool === 'brush', when: inWay('paint'), run: (s) => s.ways.change({ tool: 'brush' }) },
  { id: 'paint-erase', ways: ['paint'], title: 'Rub out', icon: 'eraser', keys: 'E', check: (s) => own(s).tool === 'erase', when: inWay('paint'), run: (s) => s.ways.change({ tool: own(s).tool === 'erase' ? 'brush' : 'erase' }) },
  { id: 'paint-take', ways: ['paint'], title: 'Take up what is under the pointer', icon: 'pipette', keys: 'I', when: inWay('paint'), run: (s) => s.ways.hand.take() },
  { id: 'paint-smudge', ways: ['paint'], title: 'Smudge', icon: 'tool-smudge', keys: 'Shift S', check: (s) => own(s).tool === 'smudge', when: worksIn('smudge'), run: (s) => s.ways.change({ tool: 'smudge' }) },
  { id: 'paint-blur', ways: ['paint'], title: 'Blur', icon: 'tool-blur', keys: 'Shift B', check: (s) => own(s).tool === 'blur', when: worksIn('blur'), run: (s) => s.ways.change({ tool: 'blur' }) },
  { id: 'paint-sharpen', ways: ['paint'], title: 'Sharpen', icon: 'tool-sharpen', keys: 'Shift H', check: (s) => own(s).tool === 'sharpen', when: worksIn('sharpen'), run: (s) => s.ways.change({ tool: 'sharpen' }) },
  { id: 'paint-clone', ways: ['paint'], title: 'Clone from another place', icon: 'stamp', keys: 'Shift C', check: (s) => own(s).tool === 'clone', when: worksIn('clone'), run: (s) => s.ways.change({ tool: 'clone' }) },
  { id: 'paint-fill', ways: ['paint'], title: 'Fill a part', icon: 'paint-bucket', keys: 'Shift F', check: (s) => own(s).tool === 'fill', when: inWay('paint'), run: (s) => s.ways.change({ tool: 'fill' }) },
  { id: 'paint-decal', ways: ['paint'], title: 'Press a picture on', icon: 'image', keys: 'Shift P', check: (s) => own(s).tool === 'decal', when: inWay('paint'), run: (s) => s.ways.change({ tool: 'decal' }) },
  { id: 'paint-text', ways: ['paint'], title: 'Press words on', icon: 'type', keys: 'T', check: (s) => own(s).tool === 'text', when: inWay('paint'), run: (s) => s.ways.change({ tool: 'text' }) },
  { id: 'paint-label', ways: ['paint'], title: 'Press a label on', icon: 'tag', keys: 'Shift L', check: (s) => own(s).tool === 'label', when: inWay('paint'), run: (s) => s.ways.change({ tool: 'label' }) },
  { id: 'layer-drop', ways: ['paint'], title: 'Take the layer away', icon: 'trash', keys: 'Delete', also: 'Backspace', when: layered, run: (s) => s.texturing.drop() },
  { id: 'layer-copy', ways: ['paint'], title: 'Copy the layer', icon: 'copy', keys: 'Ctrl D', when: layered, run: (s) => s.texturing.duplicate() },
  { id: 'layer-group', ways: ['paint'], title: 'Put the layers into a group', icon: 'folder-plus', keys: 'Ctrl G', when: layered, run: (s) => s.texturing.group() },
  { id: 'layer-ungroup', ways: ['paint'], title: 'Take the group apart', icon: 'folder-open', keys: 'Ctrl Shift G', when: (s) => layered(s) && s.texturing.layer.kind === 'group', run: (s) => s.texturing.ungroup() },
  { id: 'layer-higher', ways: ['paint'], title: 'Put the layer higher', icon: 'chevron-up', keys: 'Alt ArrowUp', when: layered, run: (s) => s.texturing.raise(1) },
  { id: 'layer-lower', ways: ['paint'], title: 'Put the layer lower', icon: 'chevron-down', keys: 'Alt ArrowDown', when: layered, run: (s) => s.texturing.raise(-1) },
  { id: 'layer-mask', ways: ['paint'], title: 'Paint on its mask', icon: 'brush-mask', keys: 'M', check: (s) => s.texturing.masks, when: layered, run: (s) => s.texturing.pick(s.texturing.places, { masks: !s.texturing.masks }) },
  { id: 'refine', ways: ['sculpt'], title: 'Finer mesh for this brush', icon: 'grid-3x3', keys: 'Shift R', when: (s) => inWay('sculpt')(s) && s.ways.held?.form === null, run: (s) => s.ways.hand.refine() },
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
  when: (s) => !!s.ways && !!s.doc && !s.ways.why(undefined, way),
  run: go(way),
}))

// pressIn does what a key says in the way that is on, and answers whether it said anything there.
export function pressIn(studio, keys) {
  const found = WAY_COMMANDS.find((one) => (one.keys === keys || one.also === keys) && one.when(studio))
  if (!found) return false
  studio.attempt(() => found.run(studio))
  return true
}

