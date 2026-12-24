// parts.js: a logo taken apart where a gap goes all the way through it: its mark, and the words beside or beneath it. An
// icon is made of the mark alone.
import * as matrix from '../geo/matrix.js'
import { box, transform } from '../geo/path.js'
import { Draft } from './drawing.js'
import { breakUp, partsApart } from './edit.js'
import { boxOf, drawnKids, grown, insideOf, isGroup, kindOf, strokeOf, union, viewOf } from './measure.js'
import { stylesOf } from './style.js'

const LEAST = 0.008 // how wide a gap is at least, of the longer side
const LIKE = 0.6 // what is that wide of the widest gap parts it too
const MOST = 4 // parts: a mark, and three words
const LONG = 1.6 // how much wider than high words are at least
const PLAIN = [0.45, 2.1] // and a mark at least and at most
const LETTER = 1.12 // how much higher than the words a mark is at least that has their colour: else it is a letter
const LETTERS = 3 // that a name has at least, for this to know it as one
const ON_LINE = 0.08 // of a letter's height: how far from another's foot or head its own may be, and still stand on its line
const ALIKE = 0.03 // of a letter's height: what two may differ by and be taken for the same
const DOT = 0.4 // of a letter's height: how high the dot over it is at most, and how far from it
const LARGE = 1500 // elements: more than that are no logo

// leaves are the elements that draw something themselves, but for one.
function leaves(node, but, out = []) {
  for (const kid of drawnKids(node)) {
    if (kid.key === but) continue
    if (isGroup(kid)) leaves(kid, but, out)
    else out.push(kid)
  }
  return out
}

// pieces are what can stand apart: {key, at (which part of a path), box, text, paint}.
function piecesOf(drawing, but) {
  const page = viewOf(drawing)
  // What reaches beyond the page is cut off there.
  const seen = (b) => {
    if (!b) return null
    const [x, y] = [Math.max(b.x, page.x), Math.max(b.y, page.y)]
    const [width, height] = [Math.min(b.x + b.width, page.x + page.width) - x, Math.min(b.y + b.height, page.y + page.height) - y]
    return width >= 0 && height >= 0 ? { x, y, width, height } : null
  }
  const out = []
  const styles = stylesOf(drawing)
  for (const node of leaves(drawing.root, but)) {
    const kind = kindOf(node)
    const paint = `${styles.get(node, 'fill')} ${styles.get(node, 'stroke')}`
    const parts = kind === 'path' ? partsApart(drawing, node) : []
    if (parts.length < 2) out.push({ key: node.key, at: 0, box: seen(boxOf(drawing, node, { ink: true })), text: kind === 'text', paint })
    else {
      const inside = insideOf(drawing, node)
      const half = strokeOf(drawing, node) * matrix.evenScale(inside)
      for (const [at, part] of parts.entries()) out.push({ key: node.key, at, box: seen(grown(box(transform(part, inside)), half)), paint })
    }
  }
  return out.filter((one) => one.box)
}

// together says whether two pieces are of one letter: one is in the other, or its dot.
function together(a, b) {
  const across = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x)
  if (across <= Math.min(a.width, b.width) / 2) return false
  const gap = Math.max(a.y, b.y) - Math.min(a.y + a.height, b.y + b.height)
  const [low, high] = [Math.min(a.height, b.height), Math.max(a.height, b.height)]
  return gap <= 0 || (low < high * DOT && gap < high * DOT)
}

// lettersOf are the boxes of what stands together in some pieces.
function lettersOf(pieces) {
  const letters = []
  for (const { box: b } of pieces.toSorted((a, b) => a.box.x - b.box.x)) {
    const at = letters.findIndex((a) => together(a, b))
    if (at < 0) letters.push(b)
    else letters[at] = union([letters[at], b])
  }
  return letters
}

// wordy says whether pieces stand as the letters of a name do: some side by side, most of them on one line with another,
// and not all alike, as the drops under a cloud are. One of the mark's size, as it is or turned, is no letter: a leaf
// under a row of leaves is one of them.
function wordy(pieces, mark) {
  if (pieces.some(({ text }) => text)) return true
  const letters = lettersOf(pieces)
  if (letters.length < LETTERS) return false
  const alike = (a, b) => Math.abs(a - b) <= Math.max(a, b) * ALIKE
  if (letters.some((b) => (alike(b.width, mark.width) && alike(b.height, mark.height)) || (alike(b.width, mark.height) && alike(b.height, mark.width)))) return false
  const high = letters.map((b) => b.height).toSorted((a, b) => a - b)[letters.length >> 1]
  const near = (a, b) => Math.abs(a - b) <= high * ON_LINE
  const lined = letters.filter((a) => letters.some((b) => a !== b && (near(a.y, b.y) || near(a.y + a.height, b.y + b.height))))
  const [first] = letters
  const same = (a, b) => Math.abs(a - b) <= high * ALIKE
  return lined.length > letters.length / 2 && !letters.every((b) => same(b.width, first.width) && same(b.height, first.height))
}

// told says which of the parts is the mark, where the others are words; null where they are something else. beside says
// that they stand side by side, as letters do.
function told(parts, beside) {
  const all = parts.map((pieces) => {
    const { width, height } = union(pieces.map((one) => one.box))
    const ratio = width / (height || 1e-9)
    return { pieces, high: height, words: ratio > LONG && (pieces.length > 1 || pieces[0].text), mark: ratio > PLAIN[0] && ratio < PLAIN[1] }
  })
  const [mark] = all.filter((one) => one.mark).toSorted((a, b) => b.words - a.words || b.high - a.high).slice(-1)
  const others = all.filter((one) => one !== mark)
  if (!mark || !others.every((one) => one.words || one.pieces.some(({ text }) => text))) return null
  const words = others.flatMap((one) => one.pieces)
  if (!wordy(words, union(mark.pieces.map((one) => one.box)))) return null
  const inks = new Set(words.map(({ paint }) => paint))
  const alike = mark.pieces.every(({ paint }) => inks.has(paint))
  return beside && alike && mark.high < Math.max(...others.map(({ high }) => high)) * LETTER ? null : { mark: mark.pieces, words }
}

// partsOf are the mark and the words of a logo, {drawing, mark, words}: the keys of each in a drawing of which it broke
// up the paths that go across both. null for one that has no such parts. but is the key of a ground they stand on.
export function partsOf(drawing, but = null) {
  if (drawing.elements.size > LARGE) return null
  const pieces = piecesOf(drawing, but)
  if (pieces.length < 3) return null
  const whole = union(pieces.map((one) => one.box))
  let best = null
  for (const [from, size] of [['x', 'width'], ['y', 'height']]) {
    const sorted = pieces.toSorted((a, b) => a.box[from] - b.box[from])
    const gaps = []
    let end = Infinity
    for (const [i, { box: b }] of sorted.entries()) {
      if (b[from] > end) gaps.push({ at: i, wide: b[from] - end })
      end = Math.max(end === Infinity ? -Infinity : end, b[from] + b[size])
    }
    const widest = Math.max(0, ...gaps.map(({ wide }) => wide))
    if (widest < Math.max(whole.width, whole.height) * LEAST || widest <= (best?.widest ?? 0)) continue
    const cuts = [0, ...gaps.filter(({ wide }) => wide >= widest * LIKE).map(({ at }) => at), sorted.length]
    const found = cuts.length <= MOST + 1 && told(cuts.slice(1).map((to, i) => sorted.slice(cuts[i], to)), from === 'x')
    if (found) best = { widest, ...found }
  }
  if (!best) return null
  const draft = new Draft(drawing)
  const marks = new Set(best.mark.map(({ key }) => key))
  const both = new Set(best.words.filter(({ key }) => marks.has(key)).map(({ key }) => key))
  const broken = new Map([...both].map((key) => [key, breakUp(draft, key)]))
  const keys = (list) => [...new Set(list.map(({ key, at }) => broken.get(key)?.[at] ?? key))]
  return { drawing: draft.drawing, mark: keys(best.mark), words: keys(best.words) }
}
