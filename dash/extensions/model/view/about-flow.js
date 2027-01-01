// about-flow.js: what stands in the pane beside a light mesh that is worked on over its sculpt: how many faces it has, the lines
// that its edges follow, each to be picked and taken away, and how good it is.
import { html, nothing } from '../~kit/html.js'
import { find } from '../doc/scene.js'
import { CHANGES } from '../geo/change.js'
import { RAD, add, aimed, clamp, dot, moved, mul, unit } from '../geo/vec.js'
import { number, row } from './fields.js'
import { LINES, facesMeant, kindOf, lineSay } from './flowing.js'
import { Goodness } from './goodness.js'
import { ODD } from './meshing.js'
import { wayCommand } from './way-commands.js'

const WAYS = 200 // from which a place is looked at to find one where nothing stands before it
const STEEP = 0.94 // how much up or down such a way goes at most

// facesOf is how many faces are asked for, also while the mesh with them is still being made; null where an edge says it.
export const facesOf = ({ busy, held }) => facesMeant(busy ? find(busy, held.name).object : held.object)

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

// toldBy is what the mesh in a hand said of itself when it was made (geo/flow.js), and nothing while something is newer than that.
const toldBy = ({ ahead, of }) => (ahead ? null : of?.told?.find(({ kind }) => kind === 'flow')?.flow) ?? {}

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
    const { pen } = hand
    const { studio } = this
    // How many edges run along each line, where none do, and what is too small, as the mesh said it when it was made.
    const { lines: told, gaps = [], small = [] } = toldBy(hand)
    const isMade = told?.length === lines.length && !madeOf(hand).waits
    const gapOf = (i) => gaps.find(({ n }) => n === i)
    const lineWrong = (i) => (!isMade ? null : !told[i] ? 'No edge runs along it: it lies on another line, or there are too few faces for it' : gapOf(i) ? `No edge runs along ${Math.max(1, Math.round(gapOf(i).part * 100))} % of it: the faces are too large for it there, or another line is too close` : null)
    const line = (list, i, sign, title, says, wrong) => html`<li ?data-on=${pen.chosen?.list === list && pen.chosen.i === i}><button type="button" class="folder" aria-pressed=${pen.chosen?.list === list && pen.chosen.i === i} @click=${() => pen.choose(list, i)}><fd-icon name=${sign} size="15"></fd-icon><b>${title}</b><small>${says}</small></button>${wrong ? html`<fd-icon class="odd-line" name="alert" size="13" data-tip=${wrong} aria-label=${wrong}></fd-icon>` : nothing}<button type="button" class="fd-tool" aria-label=${`Take ${title.toLowerCase()} ${i + 1} away`} data-tip="Take it away" @click=${() => studio.attempt(() => pen.drop({ list, i }))}><fd-icon name="x" size="13"></fd-icon></button></li>`
    if (!lines.length && !dense.length) return html`<p class="fd-caption">No lines yet: its edges run along the form by themselves.</p>`
    return html`<ul class="flow-lines" aria-label="Its lines">
      ${lines.map((one, i) => line('lines', i, SIGNS[kindOf(one)], `${i + 1}. ${LINES[kindOf(one)]}`, lineSay(one), lineWrong(i)))}
      ${dense.map((one, i) => line('dense', i, 'flow-dense', 'Smaller faces', `${one.times ?? 2} times, within ${short(one.radius)}`, small.includes(i) && !madeOf(hand).waits ? 'It is smaller than a face there, so it changes nothing' : null))}
    </ul>`
  }

  // ---- how good it is

  good(hand) {
    const { waits, wrong } = madeOf(hand)
    if (wrong) return html`<p class="wrong" role="alert">${wrong[0].toUpperCase() + wrong.slice(1)}. Take the last step back, or change it.</p>`
    const found = this.goodness.look(hand)
    if (!found) return nothing
    const { faces, quads, fewer, more, corners, far, rims } = found
    const { odd } = hand.own
    const size = hand.beneath.stands()[0]?.size ?? 1
    // What no face lies on yet is far from the mesh, however well the rest fits.
    const isPart = far && rims && far.most > hand.beneath.long * 0.04
    const isOther = far?.isOther && hand.pen?.change?.mirror
    const turn = () => (hand.ways.change({ odd: !odd }), hand.again())
    const { asked, wrong: folded = [] } = waits ? {} : toldBy(hand)
    return html`<dl class="goodness" aria-label="How good it is" aria-busy=${waits}>
      <div><dt>Four corners</dt><dd>${quads === faces ? html`<span><b>all</b> of ${count(faces, 'face')}</span>` : html`<span><b>${((quads / faces) * 100).toFixed(quads / faces > 0.99 ? 1 : 0)} %</b> of ${count(faces, 'face')}</span>`}</dd></div>
      <div data-tip="A closed form needs some of them. They do well where it is flat and still, and badly where it bends"><dt>Not four edges</dt><dd>${fewer + more ? html`<span><b>${count(fewer + more, 'point')}</b></span><button type="button" class="fd-key" data-size="small" aria-pressed=${odd} @click=${turn}>${odd ? 'Hide them' : 'Show them'}</button>` : html`<span><b>no point</b></span>`}</dd></div>
      ${odd && fewer + more ? html`<p class="fd-caption odd-says"><i style=${`background:${ODD.fewer}`}></i>${thousands(fewer)} with fewer than four <i style=${`background:${ODD.more}`}></i>${thousands(more)} with more</p>` : nothing}
      ${corners ? html`<p class="fd-caption">Besides, ${count(corners, 'point')} at open rims ${corners === 1 ? 'has' : 'have'} more than three, as the corners of a hole have.</p>` : nothing}
      <div data-tip="How far the surface of the sculpt lies from the mesh. What is finer than its faces goes into the bumps that are baked on it"><dt>Off the sculpt</dt><dd>${isPart ? html`<span>not all covered yet</span><button type="button" class="fd-tool" aria-label="Look where the largest gap is" data-tip="Look where the largest gap is" @click=${() => this.shows(hand, far.at)}><fd-icon name="scan-search" size="14"></fd-icon></button>` : far ? html`<span><b>${short(far.mean * size)}</b>, ${short(far.most * size)} at most</span><button type="button" class="fd-tool" aria-label="Look where it is furthest" data-tip="Look where that is" @click=${() => this.shows(hand, far.at)}><fd-icon name="scan-search" size="14"></fd-icon></button>` : found.wrong ? found.wrong : html`<span class="quiet">being looked at…</span>`}</dd></div>
    </dl>${folded.length ? html`<div class="other-side" role="status"><p>${count(folded.length, 'face')} of it ${folded.length === 1 ? 'is' : 'are'} wrong still, folded over or across a gap: more faces, smaller ones there, or a line less mend that.</p><button type="button" class="fd-key wide-key" data-size="small" @click=${() => this.shows(hand, folded[0])}><fd-icon name="scan-search" size="13"></fd-icon>Look where that is</button></div>` : nothing}
      ${asked ? html`<p class="fd-caption">More than the ${thousands(asked)} faces that it was asked for: four have to go round each thin part.</p>` : nothing}
      ${isOther ? html`<div class="other-side" role="status"><p>Its ${this.sideOf(hand, far.at)} side is another one: the mirror leaves out what only that has, and the mesh lies ${short(far.most * size)} off it.</p><button type="button" class="fd-key wide-key" data-size="small" @click=${() => this.studio.attempt(() => wayCommand('both-sides').run(this.studio))}><fd-icon name="mirrored" size="13"></fd-icon>Each side by itself</button></div>` : nothing}`
  }

  // sideOf is what the side is called that a mirror makes, on which a place lies.
  sideOf(hand, at) {
    const axis = hand.axes.find((k) => at[k] < 0) ?? 0
    return ['left', 'lower', 'back'][axis]
  }

  // shows turns the view to a place of the sculpt, and marks it.
  shows(hand, at) {
    const { beneath } = hand
    const [stand] = beneath.stands()
    if (!stand || !at) return
    const far = beneath.long * stand.size * 0.45
    const [x, y, z] = freeWay(beneath, stand, at, far)
    this.studio.stage.go({ target: moved(stand.matrix, at), turn: Math.atan2(x, z) / RAD, lift: Math.asin(clamp(y, -1, 1)) / RAD, far })
    hand.marks(at)
  }
}

// freeWay is from where a place of the sculpt is seen from so far, in the scene: from as straight before it as nothing stands between,
// or from there where something does everywhere.
function freeWay({ ground, long }, { matrix, size }, at, far) {
  const { looks } = ground.near(at)
  const from = add(at, mul(looks, long * 1e-4))
  const ways = Array.from({ length: WAYS }, (_, i) => {
    // Evenly round a ball.
    const y = 1 - (2 * (i + 0.5)) / WAYS
    const [turn, wide] = [i * Math.PI * (3 - Math.sqrt(5)), Math.sqrt(1 - y * y)]
    return [Math.cos(turn) * wide, y, Math.sin(turn) * wide]
  })
  const flat = (way) => Math.abs(unit(aimed(matrix, way))[1]) < STEEP // the view turns no further up or down
  const best = [looks, ...ways].filter((way) => dot(way, looks) > 0.05 && flat(way)).toSorted((a, b) => dot(b, looks) - dot(a, looks)).find((way) => !ground.tree.ray(...from, ...way, far / size))
  return unit(aimed(matrix, best ?? looks))
}

// setFaces has the mesh have about so many faces; who says that has another budget in mind, where it has one.
export function setFaces(hand, faces) {
  const { pen, held } = hand
  const { name, object } = held
  if (faces === pen.change?.faces) return undefined
  const said = [`About ${thousands(faces)} faces for ${name}`, { faces, edge: null }]
  return object.budget ? pen.budgets(...said, (made) => Math.max(faces * 2, made.mesh.index.length / 3)) : pen.write(...said)
}
