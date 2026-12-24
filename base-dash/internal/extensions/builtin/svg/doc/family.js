// family.js: the drawings of a folder as one set, as the icons of an app are: what most of them share, and what sets one
// of them apart.
import { evenScale } from '../geo/matrix.js'
import { number, plain } from '../geo/number.js'
import { colorsOf, recolor } from './colors.js'
import { rescale, scaleTo } from './edit.js'
import { insideOf, isShape, kindOf, strokeOf, viewOf } from './measure.js'
import { dressAll, sheetText, stylesOf } from './style.js'
import { isElement } from './xml.js'

const LEAST = 4 // drawings that make a set
const MOST = 0.6 // of them that have to agree

const scaleOf = (drawing, node) => evenScale(insideOf(drawing, node)) || 1
const lined = (drawing) => {
  const styles = stylesOf(drawing)
  return [...drawing.elements.values()].filter((node) => (isShape(node) || kindOf(node) === 'text') && styles.get(node, 'stroke') !== 'none')
}
const most = (values) => {
  const count = new Map()
  for (const value of values) count.set(value, (count.get(value) ?? 0) + 1)
  return [...count].sort((a, b) => b[1] - a[1])[0]
}

// moves says that something in a drawing moves by itself.
const moves = (drawing) => [...drawing.elements.values()].some((node) => /^(animate|animateTransform|animateMotion|set)$/.test(kindOf(node)) || (kindOf(node) === 'style' && /@(-webkit-)?keyframes\b/.test(sheetText(drawing, node))))

// traits are what a drawing has in common with others, or has not: each a word; and moves.
export function traits(drawing) {
  if (drawing.problem || !drawing.root) return null
  const view = viewOf(drawing)
  const styles = stylesOf(drawing)
  const lines = lined(drawing)
  const colors = colorsOf(drawing).map((color) => color.key)
  const special = [...drawing.elements.values()].some((node) => /^(image|linearGradient|radialGradient|pattern)$/.test(kindOf(node)))
  return {
    size: `${plain(view.width)} × ${plain(view.height)}`,
    lines: lines.length ? most(lines.map((node) => plain(2 * strokeOf(drawing, node) * scaleOf(drawing, node))))[0] : 'none',
    ends: lines.length ? most(lines.map((node) => styles.get(node, 'stroke-linecap') ?? 'butt'))[0] : undefined,
    corners: lines.length ? most(lines.map((node) => styles.get(node, 'stroke-linejoin') ?? 'miter'))[0] : undefined,
    paint: special || colors.length > 1 ? 'many' : (colors[0] ?? 'none'),
    moves: moves(drawing),
  }
}

// setLines makes the lines so wide, the others by as much; own is the width that most of them have now.
const setLines = (wide, own) => (draft) =>
  draft.do((change, drawing) => {
    const lines = lined(drawing)
    const now = (node) => 2 * strokeOf(drawing, node) * scaleOf(drawing, node)
    const by = wide / now(lines.find((node) => plain(now(node)) === own))
    dressAll(change, lines.map((node) => [node, number(2 * strokeOf(drawing, node) * by, 3)]), 'stroke-width')
  })

const setStrokes = (name, value) => (draft) => draft.do((change, drawing) => dressAll(change, lined(drawing).map((node) => [node, value]), name))

// What each trait says of the one that stands out, and how it joins the others.
const TRAITS = {
  size: {
    say: (all, own) => `The others here are ${all}, and it is ${own}.`,
    title: (all) => `Make it ${all}`,
    run: (all, own, { lines }) => (draft) => {
      const [width, height] = all.split(' × ').map(Number)
      const before = traits(draft.drawing).lines
      rescale(draft, { width, height })
      // Lines that are as wide as the others' stay so.
      if (before !== 'none' && before === lines?.value) setLines(Number(before), traits(draft.drawing).lines)(draft)
    },
  },
  lines: {
    say: (all, own) => (own === 'none' || all === 'none' ? (all === 'none' ? 'The others here are drawn with no lines, and it has some.' : 'The others here are drawn with lines, and it is not.') : `The others here have lines ${all} wide, and it has ${own}.`),
    title: (all, own) => all !== 'none' && own !== 'none' && `Make its lines ${all}`,
    run: (all, own) => setLines(Number(all), own),
  },
  ends: {
    say: (all, own) => `The lines of the others here end ${all}, and its lines ${own}.`,
    title: (all) => `End them ${all}`,
    run: (all) => setStrokes('stroke-linecap', all),
  },
  corners: {
    say: (all, own) => `The corners of the others’ lines are ${all}, and its own ${own}.`,
    title: (all) => `Make them ${all}`,
    run: (all) => setStrokes('stroke-linejoin', all),
  },
  paint: {
    say: (all, own) => (all === 'currentcolor' ? 'The others here take the colour of the text around them, and it does not.' : own === 'many' ? `The others here are all ${all}, and it has more colours.` : `The others here are ${all}, and it is ${own}.`),
    title: (all, own) => own !== 'many' && all !== 'many' && (all === 'currentcolor' ? 'Take the colour of the text' : `Make it ${all}`),
    run: (all) => (draft) => draft.do((change, drawing) => colorsOf(drawing).forEach((color) => recolor(change, color, all === 'currentcolor' ? 'currentColor' : all))),
  },
}
const WORDS = { butt: 'flat', square: 'square', round: 'round', miter: 'sharp', bevel: 'cut' }

// family is what the drawings of a folder share: {many, shared: {trait: {value, n}}}. all is their traits; null when
// there are too few, or they have nothing in common.
export function family(all) {
  const known = all.filter(Boolean)
  if (known.length < LEAST) return null
  const shared = {}
  for (const name of Object.keys(TRAITS)) {
    const values = known.map((one) => one[name]).filter((value) => value !== undefined)
    const [value, n] = most(values) ?? []
    if (value !== undefined && value !== 'many' && n >= LEAST - 1 && n >= values.length * MOST && !(name !== 'size' && value === 'none')) shared[name] = { value, n }
  }
  return Object.keys(shared).length ? { many: known.length, shared } : null
}

// differs is what a drawing has another way than its family, as check says what is wrong: [{id, lamp, say, nodes, fix}].
export function differs(own, set) {
  if (!own || !set) return []
  return Object.entries(set.shared).flatMap(([name, { value }]) => {
    if (own[name] === undefined || own[name] === value || (own[name] === 'none' && name !== 'lines')) return []
    const { say, title, run } = TRAITS[name]
    const words = title(WORDS[value] ?? value, own[name])
    return [{ id: `set-${name}`, lamp: 'info', say: say(WORDS[value] ?? value, WORDS[own[name]] ?? own[name]), nodes: [], ...(words && { fix: { title: words, run: run(value, own[name], set.shared) } }) }]
  })
}

// SHAPE is how many times longer or flatter than the others' a page may be for the drawing to be meant as one of them.
const SHAPE = 1.5
const shapeOf = (size) => {
  const [width, height] = size.split(' × ').map(Number)
  return width / height
}

// apart is what sets a drawing apart from its family: nothing where they have no size in common, as in a folder of
// anything, and nothing for one of another shape. The logo among a brand's marks is something else, and nobody has to make
// a square of it.
export function apart(own, set) {
  if (!own || !set?.shared.size) return []
  const by = shapeOf(own.size) / shapeOf(set.shared.size.value)
  return by > SHAPE || by < 1 / SHAPE ? [] : differs(own, set)
}

// joined makes a drawing one of a family. One of another size is drawn anew in the family's: an icon gets the room around
// it that icons have, and what is drawn fits into that with lines as wide as the others'.
export function joined(draft, set) {
  const { size, lines } = set.shared
  const mend = (name) => differs(traits(draft.drawing), set).find((one) => one.id === `set-${name}`)?.fix?.run(draft)
  mend('ends')
  mend('corners')
  if (!size || size.value === traits(draft.drawing).size) mend('lines')
  else {
    const [width, height] = size.value.split(' × ').map(Number)
    const how = { tight: true, margin: Math.max(width, height) <= 64 ? Math.max(width, height) / 12 : 0 }
    const own = traits(draft.drawing).lines
    const wide = lines && lines.value !== 'none' && own !== 'none' ? Number(lines.value) : 0
    if (wide) {
      // How wide lines are now says how large the rest may be, and that how wide they have to be now.
      const first = draft.drawing
      for (let i = 0, k = scaleTo(first, { width, height }, how)?.k; k && i < 5; i++) {
        draft.drawing = first
        setLines(wide / k, own)(draft)
        ;({ k } = scaleTo(draft.drawing, { width, height }, how))
      }
    }
    rescale(draft, { width, height }, how)
    if (wide) setLines(wide, traits(draft.drawing).lines)(draft)
  }
  mend('paint')
}

// said is a family in a line, for its folder's name: 24 × 24, lines 2, round.
export const said = (set) =>
  set ? Object.entries(set.shared).map(([name, { value }]) => (name === 'size' ? value : name === 'lines' ? `lines ${value}` : name === 'paint' ? (value === 'currentcolor' ? 'text colour' : value) : name === 'ends' ? `${WORDS[value]} ends` : `${WORDS[value]} corners`)).join(', ') : ''

export const hasElements = (drawing) => !!drawing.root?.kids.some(isElement)
