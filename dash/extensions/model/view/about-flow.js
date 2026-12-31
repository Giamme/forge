// about-flow.js: what stands in the pane beside a light mesh that is worked on over its sculpt: how many faces it has, the lines
// that its edges follow, each to be picked and taken away, and how good it is.
import { html, nothing } from '../~kit/html.js'
import { find } from '../doc/scene.js'
import { CHANGES } from '../geo/change.js'
import { RAD, aimed, clamp, moved, unit } from '../geo/vec.js'
import { number, row } from './fields.js'
import { FACES, LINES, flowOf, kindOf, lineSay } from './flowing.js'
import { Goodness } from './goodness.js'
import { ODD } from './meshing.js'

// facesOf is how many faces are asked for, also while the mesh with them is still being made; null where an edge says it.
export function facesOf({ busy, held, pen }) {
  const change = busy ? flowOf(find(busy, held.name).object) : pen.change
  return change?.faces ?? (change?.edge ? null : FACES)
}

const SIGNS = { path: 'flow-line', ring: 'flow-ring', round: 'flow-round', sharp: 'box' }
const thousands = (n) => Math.round(n).toLocaleString('en')
const count = (n, one) => `${thousands(n)} ${one}${n === 1 ? '' : 's'}`

// short is a length as one says it of something of this size: 0.4 mm, 2.1 cm.
export function short(metres) {
  const [n, unit] = metres < 0.01 ? [metres * 1000, 'mm'] : metres < 1 ? [metres * 100, 'cm'] : [metres, 'm']
  return `${Number(n.toPrecision(2))} ${unit}`
}

// madeOf says whether the mesh that the file says is still being made, and why it cannot be.
export function madeOf({ held, busy = null }) {
  const { made } = held.now()
  return { waits: Boolean(made.waiting || busy), wrong: made.error?.replace(`${held.name}: `, '').replace(/^(flow|lay|move|slide|relax): /, '') ?? null }
}

export class AboutFlow {
  constructor(studio) {
    this.studio = studio
    this.goodness = new Goodness(studio)
  }

  // page is that of the hand on a light mesh, or nothing where there is no sculpt beneath.
  page(hand) {
    if (!hand?.sculpt) return nothing
    const { change } = hand.pen ?? {}
    return html`<section class="fd-section about-flow" aria-label="Over its sculpt"><h3>Over ${hand.sculpt}</h3>
      ${hand.flows && hand.part === 'flow' ? this.amount(hand) : nothing}
      ${hand.part === 'flow' && change ? this.lines(hand, change) : nothing}
      ${this.good(hand)}
    </section>`
  }

  amount(hand) {
    const { fields } = CHANGES.flow
    const faces = facesOf(hand)
    return row('Faces', html`<div class="part">${number({ tip: 'About how many faces', value: faces, min: fields.faces.min, max: fields.faces.max, step: 100, digits: 0, placeholder: 'by the edge', set: (n, now) => n && !now && this.studio.attempt(() => setFaces(hand, n)) })}<span class="much">${faces ? `${thousands(faces * 2)} triangles` : nothing}</span></div>`, fields.faces.about)
  }

  lines(hand, { lines = [], dense = [] }) {
    const { pen, of } = hand
    const { studio } = this
    // How many edges run along each line, as the mesh said it when it was made.
    const told = hand.ahead ? null : of?.told?.find(({ kind }) => kind === 'flow')?.flow?.lines
    const line = (list, i, sign, title, says, wrong) => html`<li ?data-on=${pen.chosen?.list === list && pen.chosen.i === i}><button type="button" class="folder" aria-pressed=${pen.chosen?.list === list && pen.chosen.i === i} @click=${() => pen.choose(list, i)}><fd-icon name=${sign} size="15"></fd-icon><b>${title}</b><small>${says}</small></button>${wrong ? html`<fd-icon class="odd-line" name="triangle-alert" size="13" data-tip=${wrong} aria-label=${wrong}></fd-icon>` : nothing}<button type="button" class="fd-tool" aria-label=${`Take ${title.toLowerCase()} ${i + 1} away`} data-tip="Take it away" @click=${() => studio.attempt(() => pen.drop({ list, i }))}><fd-icon name="x" size="13"></fd-icon></button></li>`
    if (!lines.length && !dense.length) return html`<p class="fd-caption">No lines yet: its edges run along the form by themselves.</p>`
    return html`<ul class="flow-lines" aria-label="Its lines">
      ${lines.map((one, i) => line('lines', i, SIGNS[kindOf(one)], `${i + 1}. ${LINES[kindOf(one)]}`, lineSay(one), told?.length === lines.length && !told[i] && !madeOf(hand).waits ? 'No edge runs along it: it lies on another line, or there are too few faces for it' : null))}
      ${dense.map((one, i) => line('dense', i, 'flow-dense', 'Smaller faces', `${one.times ?? 2} times, within ${short(one.radius)}`, null))}
    </ul>`
  }

  // ---- how good it is

  good(hand) {
    const { waits, wrong } = madeOf(hand)
    if (wrong) return html`<p class="wrong" role="alert">${wrong[0].toUpperCase() + wrong.slice(1)}. Take the last step back, or change it.</p>`
    const found = this.goodness.look(hand)
    if (!found) return nothing
    const { faces, quads, fewer, more, far, rims } = found
    const { odd } = hand.own
    const size = hand.beneath.stands()[0]?.size ?? 1
    // What no face lies on yet is far from the mesh, however well the rest fits.
    const isPart = far && rims && far.most > hand.beneath.long * 0.04
    const turn = () => (hand.ways.change({ odd: !odd }), hand.again())
    return html`<dl class="goodness" aria-label="How good it is" aria-busy=${waits}>
      <div><dt>Four corners</dt><dd>${quads === faces ? html`<span><b>all</b> of ${count(faces, 'face')}</span>` : html`<span><b>${((quads / faces) * 100).toFixed(quads / faces > 0.99 ? 1 : 0)} %</b> of ${count(faces, 'face')}</span>`}</dd></div>
      <div data-tip="A closed form needs some of them. They do well where it is flat and still, and badly where it bends"><dt>Not four edges</dt><dd>${fewer + more ? html`<span><b>${count(fewer + more, 'point')}</b></span><button type="button" class="fd-key" data-size="small" aria-pressed=${odd} @click=${turn}>${odd ? 'Hide them' : 'Show them'}</button>` : html`<span><b>no point</b></span>`}</dd></div>
      ${odd && fewer + more ? html`<p class="fd-caption odd-says"><i style=${`background:${ODD.fewer}`}></i>${thousands(fewer)} with fewer than four <i style=${`background:${ODD.more}`}></i>${thousands(more)} with more</p>` : nothing}
      <div data-tip="How far the surface of the sculpt lies from the mesh. What is finer than its faces goes into the bumps that are baked on it"><dt>Off the sculpt</dt><dd>${isPart ? html`<span>not all covered yet</span><button type="button" class="fd-tool" aria-label="Look where the largest gap is" data-tip="Look where the largest gap is" @click=${() => this.shows(hand, far.at)}><fd-icon name="scan-search" size="14"></fd-icon></button>` : far ? html`<span><b>${short(far.mean * size)}</b>, ${short(far.most * size)} at most</span><button type="button" class="fd-tool" aria-label="Look where it is furthest" data-tip=${far.isOther ? 'Look where that is: on the side that the mirror makes, where the sculpt is another' : 'Look where that is'} @click=${() => this.shows(hand, far.at)}><fd-icon name="scan-search" size="14"></fd-icon></button>` : found.wrong ? found.wrong : html`<span class="quiet">being looked at…</span>`}</dd></div>
    </dl>`
  }

  // shows turns the view to a place of the sculpt, and marks it.
  shows(hand, at) {
    const { beneath } = hand
    const [stand] = beneath.stands()
    if (!stand || !at) return
    const [x, y, z] = unit(aimed(stand.matrix, beneath.ground.near(at).looks))
    this.studio.stage.go({ target: moved(stand.matrix, at), turn: Math.atan2(x, z) / RAD, lift: clamp(Math.asin(y) / RAD, -70, 70), far: beneath.long * stand.size * 0.45 })
    hand.marks(at)
  }
}

// setFaces has the mesh have about so many faces; who says that has another budget in mind, where it has one.
export function setFaces(hand, faces) {
  const { pen, held } = hand
  const { name, object } = held
  if (faces === pen.change?.faces) return undefined
  const said = [`About ${thousands(faces)} faces for ${name}`, { faces, edge: null }]
  return object.budget ? pen.budgets(...said, (made) => Math.max(faces * 2, made.mesh.index.length / 3)) : pen.write(...said)
}
