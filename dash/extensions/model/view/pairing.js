// pairing.js: high-poly bodies and their light versions on the page (doc/pair.js): the mark, which of the two shows, the keys
// that make a light version and bake it again, and what the pane of an object says of them.
import { html, live, nothing } from '../~kit/html.js'
import { keptIn, ungrouped } from '../ai/frozen.js'
import { hasBody } from '../ai/within.js'
import { listed } from '../ai/words.js'
import { aged } from '../doc/check.js'
import { change, remove } from '../doc/edit.js'
import { HIGH, LIGHTENED } from '../doc/high.js'
import { BAKED } from '../doc/library.js'
import { SEEN, bakedState, forGame, highsIn, isOver, leftWithout, lightsOut, pairsOf, seenAs, seenOf, usedOf } from '../doc/pair.js'
import { find } from '../doc/scene.js'
import { bakedAgain } from '../out/lightened.js'
import { control, number, row } from './fields.js'
import { openFlow } from './flow-start.js'
import { openLightening } from './lightening.js'

const holdsBodies = (object) => hasBody(object) || Boolean(object.children?.some(holdsBodies))
const thousands = (n) => Math.round(n).toLocaleString('en')
const its = (names, one, many) => (names.length === 1 ? one : many)

// pairsHere are the pairs that what is picked has to do with, or all of the model where nothing is.
export const pairsHere = (studio) => (studio.doc ? pairsOf(studio.scene, studio.picked) : [])

// on is what the out/ functions work with, as the page has it.
export const makers = (studio) => ({
  builder: studio.builder,
  coats: studio.coats,
  ready: async (scene) => {
    await studio.builder.ready(scene)
    await studio.coats.ready(scene)
  },
  signed: studio.library.signed,
})

// worked does something to the open model that takes a while, and writes it down as one step: work gets the scene and
// gives { scene, files }. While it is at it, busy says so.
export async function worked(studio, title, work, how = {}) {
  studio.must()
  if (studio.busy) throw new Error('The last one is still being made')
  const { doc } = studio
  const { scene } = doc
  studio.busy = title
  studio.draw()
  try {
    const made = await work(scene)
    if (studio.doc !== doc) return null
    if (doc.scene !== scene) throw new Error('The model was changed meanwhile: do it again')
    await studio.commit(made.scene, title, { ...how, files: made.files })
    return made
  } finally {
    studio.busy = null
    studio.draw()
  }
}

// workLine says what is being made for as long as that goes on: the dialog that began it may be closed long before.
export function workLine({ busy }) {
  if (!busy) return nothing
  const [first, ...rest] = busy.split(' ')
  return html`<div class="strip at-work"><fd-progress label="At work"></fd-progress><span><b>${first.replace(/e$/, '')}ing</b> ${rest.join(' ')}</span></div>`
}

export function markHigh(studio, on = null, names = studio.picked) {
  const is = on ?? !names.every((name) => find(studio.scene, name).object.high)
  return studio.edit(is ? `Mark ${studio.called(names)} as high-poly` : `${studio.called(names)} for the game again`, (scene) => names.reduce((out, name) => change(out, name, { high: is || null }), scene))
}

// show has this of the pairs be seen. To and fro at one go is one step.
export const show = (studio, way, pairs = pairsHere(studio)) => studio.edit({ light: 'Show the light version', high: 'Show the high-poly body', both: 'Show both' }[way], (scene) => seenAs(scene, pairs, way), { join: 'seen' })

// bakeAgain has light bodies look like their sculpts do now.
export async function bakeAgain(studio, pairs = pairsHere(studio)) {
  const names = pairs.map(({ object }) => object.name)
  const made = await worked(studio, `Bake ${studio.called(names)} again`, (scene) => bakedAgain(makers(studio), scene, names, studio.doc.folder))
  if (made) studio.say(`${studio.called(names)} ${its(names, 'looks', 'look')} like the sculpt again`)
}

// oldIn is what there is to say of the light versions that go into a file as they were baked, and are not like that any more: { pairs,
// says }, or null where all is well. names are the bodies that go there, and all of them where none are said.
export async function oldIn(studio, { names, ...how } = {}) {
  const { doc: { scene }, library } = studio
  const pairs = lightsOut(game(scene, how).scene, names)
  await library.signed(pairs.flatMap(({ object: { name, baked }, of }) => usedOf(scene, name, of, baked?.files)).map(({ path }) => path))
  const all = pairs.filter((pair) => aged(scene, [pair], library.sign).length)
  return all.length ? { pairs: all, says: aged(scene, all, library.sign).map(({ say }) => say).join(' ') } : null
}

// removed takes objects away. A light body that has its form from one of them stays, as a file.
export function removed(studio, names, title, how) {
  const keep = leftWithout(studio.doc.scene, names)
  if (!keep.length) return studio.commit(remove(studio.doc.scene, names), title, how)
  return keeps(studio, title, how, (scene, where) => {
    const { scene: kept, files } = keptIn(studio, scene, keep, where)
    return { scene: remove(kept, names), files, kept: keep }
  })
}

// ungroupedHere takes groups apart, and so does that: the light version of one of them stays as a file.
export function ungroupedHere(studio, names, title) {
  let pick = []
  const apart = (scene, where) => {
    const all = { scene, files: [], kept: [], pick: [] }
    for (const name of names) {
      const made = ungrouped(studio, all.scene, name, { ...where, taken: (path) => where.taken(path) || all.files.some(([one]) => one === path) })
      Object.assign(all, { scene: made.scene, files: [...all.files, ...made.files], kept: [...all.kept, ...made.kept], pick: [...all.pick, ...made.names] })
    }
    pick = all.pick
    return all
  }
  const { scene } = studio.doc
  if (names.every((name) => !leftWithout(scene, [name], { alone: true }).length)) return studio.commit(apart(scene, bakedIn(studio)).scene, title, { pick })
  return keeps(studio, title, {}, apart).then(() => studio.pick(pick))
}

const bakedIn = ({ doc, library }) => ({ folder: `${doc.folder}/${BAKED}`, taken: (path) => library.now.has(path) })

// keeps does something to the model by which light bodies lose what they have their form from: work gives { scene, files, kept }, kept
// being those that are files by then.
async function keeps(studio, title, how, work) {
  const made = await worked(studio, title, async (scene) => {
    await studio.builder.ready(scene)
    return work(scene, bakedIn(studio))
  }, how) // prettier-ignore
  if (!made) return
  await studio.reload()
  studio.say(`${listed(made.kept)} ${its(made.kept, 'is a file', 'are files')} now`, `${its(made.kept, 'It', 'They')} had ${its(made.kept, 'its', 'their')} form from what is gone.`)
}

// game is the open model as it goes out: { scene, left }, left being what stays out of it, in words, '' where nothing does.
export function game(scene, how) {
  const { scene: next, left } = forGame(scene, how)
  return { scene: next, left: left.length ? `${listed(left)} ${its(left, 'is', 'are')} high-poly and ${its(left, 'stays', 'stay')} out` : '' }
}

const writes = (test) => (studio) => Boolean(studio.doc) && !studio.readOnly && test(studio)
// Which of the two shows can be said in every way to work: it is about the view.
const see = (way) => ({ id: `see-${way}`, view: true, title: { light: 'Only the light version', high: 'Only the high-poly body', both: 'Both, one over the other' }[way], check: (s) => seenOf(s.scene, pairsHere(s)) === way, when: writes((s) => pairsHere(s).length > 0), run: (s) => show(s, way) })
const next = (s) => {
  const ways = Object.keys(SEEN)
  return show(s, ways[(ways.indexOf(seenOf(s.scene, pairsHere(s))) + 1) % ways.length])
}

export const PAIR_COMMANDS = [
  { id: 'high', title: 'High-poly, for baking', icon: 'gem', check: (s) => s.objects.length > 0 && s.objects.every(({ high }) => high), when: writes((s) => s.objects.length > 0 && s.objects.every((one) => holdsBodies(one) && !one.looksOf)), run: (s) => markHigh(s) },
  { id: 'light', title: 'Make the light version…', icon: 'feather', when: writes((s) => s.objects.length === 1 && holdsBodies(s.objects[0]) && !s.busy), run: (s) => openLightening(s) },
  { id: 'bake-again', title: 'Bake again', icon: 'refresh-cw', when: writes((s) => pairsHere(s).length > 0 && !s.busy), run: (s) => bakeAgain(s) },
  see('light'),
  see('high'),
  see('both'),
  { id: 'see-next', title: 'Light, high-poly, both', icon: 'eye', keys: 'Alt L', view: true, when: writes((s) => pairsHere(s).length > 0), run: next },
]

// ---- the pane

const count = (studio, name) => {
  const made = studio.builder.of(find(studio.scene, name).object, studio.scene)
  return made?.waiting ? null : (made?.mesh.index.length ?? 0) / 3
}

// signOn is what the page knows of the content of a file. One that nobody has looked into yet is looked into, and the pane drawn again.
const signOn = (studio) => (path) => {
  const { library } = studio
  if (library.sign(path) === undefined && !library.signing.has(path)) library.signed([path]).then(() => studio.library === library && studio.draw('panes'))
  return library.sign(path)
}

// stateSay says in a line how the pictures of a light body stand to what they were made of, '' where all is well.
function stateSay(scene, pair, sign) {
  const state = bakedState(scene, pair, sign)
  if (!state) return ''
  if (state.none) return 'Nothing was baked on it yet.'
  const plain = state.off ? ' Its pictures do not fit its new form: it is plain until it is baked again.' : ''
  if (!state.changed.length && state.files.length) return `${listed(state.files)} ${its(state.files, 'holds', 'hold')} something else since it was baked.${plain}`
  if (!state.changed.length && !state.own) return 'An earlier version of Model baked it, and laid its faces elsewhere on the pictures: it is plain until it is baked again.'
  return `${state.own ? 'It was' : `${listed(state.changed)} ${its(state.changed, 'was', 'were')}`} changed since it was baked.${plain}`
}

// pairPage is the part of the pane that is about this, of one body or group.
export function pairPage(studio, object) {
  const { scene, readOnly } = studio
  if (!holdsBodies(object)) return nothing
  const { name, looksOf } = object
  const pairs = pairsOf(scene, [name])
  const high = highsIn(scene).has(name)
  if (readOnly && !pairs.length && !high) return nothing
  const does = (work) => () => studio.attempt(work)
  const lights = pairs.filter((one) => one.object.name !== name)
  const mine = pairs.find((one) => one.object.name === name)
  const wrong = pairs.map((one) => [one, stateSay(scene, one, signOn(studio))]).filter(([, says]) => says)
  const line = (one) => html`<button type="button" class="fd-key wide-key plain-key" data-size="small" @click=${() => studio.pick([one])}><span>${one}</span>${triangles(count(studio, one))}</button>`
  const triangles = (n) => (n ? html`<span class="much">${thousands(n)}</span>` : nothing)
  return html`<section class="fd-section pair" aria-label="For a game"><h3>For a game</h3>
    ${looksOf ? nothing : row('High-poly', control(HIGH.high, { name: 'high', value: high, disabled: readOnly || (high && !object.high), of: name, set: (on) => studio.attempt(() => markHigh(studio, on, [name])) }), HIGH.high.about)}
    ${mine ? row('Sculpt', html`<div class="lines">${mine.of.map(line)}</div>`, 'the high-poly bodies whose bumps and colours it wears') : nothing}
    ${lights.length ? row('Light', html`<div class="lines">${lights.map((one) => line(one.object.name))}</div>`, 'what the game gets, with its triangles') : nothing}
    ${looksOf ? row('Budget', number({ tip: 'Budget in triangles', value: object.budget ?? null, min: 1, max: LIGHTENED.budget.max, digits: 0, step: 100, clearable: true, placeholder: 'none', disabled: readOnly, set: (n, now) => studio.attempt(() => studio.edit(`Budget of ${name}`, (one) => change(one, name, { budget: n }), { live: now })) }), LIGHTENED.budget.about) : nothing}
    ${mine && isOver(object, count(studio, name)) ? html`<p class="wrong">It has ${thousands(count(studio, name))} triangles, more than its budget.</p>` : nothing}
    ${pairs.length ? html`<fd-segmented class="wide-choice" label="Which of the two shows" ?disabled=${readOnly} .options=${Object.entries(SEEN).map(([value, { label, about }]) => ({ value, title: label, tip: about }))} .value=${live(seenOf(scene, pairs))} @change=${({ detail }) => studio.attempt(() => show(studio, detail.value, pairs))}></fd-segmented>` : nothing}
    ${wrong.map(([one, says]) => html`<p class="wrong">${lights.length > 1 ? `${one.object.name}: ` : ''}${says}</p>`)}
    ${readOnly ? nothing : html`<div class="keys">${pairs.length ? html`<button type="button" class="fd-key" data-size="small" data-variant=${wrong.length ? 'primary' : nothing} ?disabled=${Boolean(studio.busy)} data-tip="Its bumps, colours and hollows as the sculpt has them now" @click=${does(() => bakeAgain(studio, pairs))}><fd-icon name="refresh-cw" size="13"></fd-icon>${studio.busy ? 'At work…' : pairs.some(({ object: { baked } }) => baked?.of) ? 'Bake again' : 'Bake'}</button>` : nothing}
      <button type="button" class="fd-key" data-size="small" ?disabled=${Boolean(studio.busy)} data-tip="A body with few faces that looks like this one" @click=${does(() => openLightening(studio, name))}><fd-icon name="feather" size="13"></fd-icon>${mine ? 'Make it anew…' : 'Make the light version…'}</button>
      ${studio.ways?.on ? nothing : html`<button type="button" class="fd-key" data-size="small" ?disabled=${Boolean(studio.busy)} data-tip="Lines that the edges of its light mesh follow, and faces laid by hand" @click=${does(() => openFlow(studio))}><fd-icon name="way-flow" size="13"></fd-icon>Draw the edge flow…</button>`}</div>`}
  </section>`
}
