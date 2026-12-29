// changed.js: a picture that a run changed, as the parts of the page show it: how it was and how it is, what each of the
// two weighs, and what the project's own file is to them.
import { html, nothing } from '../~kit/html.js'
import { folderOf, kindOf, nameOf } from '../pictures/project.js'
import { HOW } from '../pictures/run.js'
import { bytes, lighter, pixels } from './words.js'

export const CHANGE = '//' // what the key of one begins with, before its path: no path of a project does
export const ALONE = { new: 'New: there was none before', gone: 'Gone: this is how it was', moved: 'Moved, and the same as before' }
const ALIKE = 0.02 // how much the shapes of two pictures may differ that lie one over the other
const TITLES = { png: 'PNG', jpg: 'JPEG', webp: 'WebP', gif: 'GIF', avif: 'AVIF' }

const shapeOf = ({ width, height }) => width / height

// changeItem is one of them as the page takes its pictures. large asks for the pictures themselves, and not only for the
// small ones. was is how it was, for one that is there still; beside, that the two have other shapes.
export function changeItem(changed, one, large = false) {
  const { path, how, before, after } = one
  const both = how === 'changed'
  const look = (side) => ({ ...one[side], src: (large && !one[side]?.wrong && changed.address(one, side)) || one[side]?.small })
  const [was, is] = [both && before ? look('before') : null, how === 'gone' ? look('before') : look('after')]
  const known = [was, is].filter((side) => side?.width)
  const beside = known.length === 2 && Math.abs(shapeOf(was) / shapeOf(is) - 1) > ALIKE
  const [first] = known.toSorted((a, b) => b.width - a.width)
  return {
    key: CHANGE + path,
    change: one,
    title: nameOf(path),
    was,
    is,
    beside,
    src: is.src,
    small: (after ?? before)?.small,
    width: first?.width,
    height: first?.height,
    shape: known.length === (both ? 2 : 1) ? known.reduce((sum, side) => sum + shapeOf(side), 0) : both ? 8 / 3 : 4 / 3,
    size: changed.weight(one, how === 'gone' ? 'before' : 'after') ?? 0,
    day: null,
  }
}

// became says in a line what has become of one: 1.2 MB → 340 KB, or New, 412 KB.
export function became(changed, one) {
  const [before, after] = ['before', 'after'].map((side) => changed.weight(one, side))
  if (one.how === 'changed') return before === null || after === null ? HOW.changed : `${bytes(before)} → ${bytes(after)}`
  const weight = after ?? before
  return `${HOW[one.how]}${weight === null ? '' : `, ${bytes(weight)}`}`
}

// table holds how it was against how it is.
export function table(changed, one) {
  const sides = [one.was && 'before', one.how !== 'gone' && 'after'].filter(Boolean)
  const of = (side) => {
    const weight = changed.weight(one, side)
    return { Size: one[side]?.width ? pixels(one[side]) : '', Weight: weight === null ? '' : bytes(weight), Kind: TITLES[kindOf(side === 'before' ? one.was : one.path)] }
  }
  const rows = ['Size', 'Weight', 'Kind']
  if (sides.length < 2 || one.how === 'moved') {
    const facts = of(sides.at(-1))
    return html`<dl>${place(one)}${rows.map((name) => (facts[name] ? html`<dt>${name}</dt><dd>${facts[name]}</dd>` : nothing))}</dl>`
  }
  const [was, is] = sides.map(of)
  const [before, after] = sides.map((side) => changed.weight(one, side))
  return html`<dl>${place(one)}</dl>
    <table class="was">
      <thead><tr><td></td><th scope="col">Before</th><th scope="col">After</th></tr></thead>
      <tbody>${rows.map((name) => html`<tr ?data-same=${was[name] === is[name]}><th scope="row">${name}</th><td>${was[name]}</td><td>${is[name]}</td></tr>`)}</tbody>
    </table>
    ${before && after ? html`<p class="sum"><b>${lighter(before, after)}</b></p>` : nothing}`
}

const place = ({ path, was }) => html`<dt>Folder</dt><dd class="path" title=${folderOf(path)}>${folderOf(path) || 'The project’s own'}</dd>
  ${was && was !== path ? html`<dt>It was</dt><dd class="path" title=${was}>${was}</dd>` : nothing}`

// standsOf says what the project's own file is: after or before, as the run has them, or other; none where it has none.
export function standsOf({ changed, files }, one) {
  const own = files?.find(one.path)
  if (!own) return 'none'
  return ['after', 'before'].find((side) => own.size === changed.weight(one, side)) ?? 'other'
}

// SAYS is what a person has to know of that, before the run is merged.
export const SAYS = {
  none: 'It is not in your project yet. Merging the run brings it in.',
  before: 'Your project still has the old one. Merging the run brings this one in.',
  other: 'Your project’s own file is another by now.',
  gone: 'Your project still has it. Merging the run takes it away.',
}
