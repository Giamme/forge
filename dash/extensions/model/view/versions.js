// versions.js: a model as a run of Forge found it and as it left it. It opens as any model does, to be looked at from all
// sides and to have it move; but what shows is what two commits hold, so nothing of it is changed here. What is another
// between the two is marked in the view and in the list, and told in the pane beside them.
import { html, live, nothing } from '../~kit/html.js'
import { listed } from '../ai/words.js'
import { baseOf, wordsOf } from '../doc/library.js'
import { HOW, changesOf, differences, fieldsOf, textsOf } from '../doc/run.js'
import { EMPTY, find, readScene, walk } from '../doc/scene.js'
import { labelOf } from './fields.js'
import { signOf } from './signs.js'

const FIELDS = { in: 'group', position: 'place', rotation: 'turn' } // as the pane of an object calls them
const SIDES = [{ value: 'before', title: 'Before' }, { value: 'after', title: 'After' }]

// A Version has what the page asks of a Doc (doc/doc.js), and nothing that changes one.
export class Version {
  // one is a change as doc/run.js lists it, with its texts; run is { id, goal, list }.
  constructor(one, run) {
    Object.assign(this, { one, run, fixed: true, problem: null, undoes: null, redoes: null })
    const read = (text) => {
      if (typeof text !== 'string') return null
      try {
        return readScene(text)
      } catch (error) {
        return { scene: EMPTY, problems: [{ where: 'the file', message: error.message }] }
      }
    }
    this.sides = { before: read(one.before), after: read(one.after) }
    this.apart = differences(this.sides.before?.scene, this.sides.after?.scene)
    this.turn(this.sides.after ? 'after' : 'before')
  }

  turn(side) {
    this.side = side
    Object.assign(this, this.sides[side] ?? { scene: EMPTY, problems: [{ where: 'the file', message: 'git has nothing of it' }] })
  }

  // both says that there are two sides to look at.
  get both() {
    return this.one.how === 'changed' && !!this.sides.before && !!this.sides.after
  }

  // folder is no place in the project: the project's own file may say something else.
  get folder() {
    return `${this.one.path}@${this.run.id}`
  }

  get path() {
    return `${this.one.path}/scene.json`
  }

  get name() {
    return baseOf(this.one.path)
  }

  get shown() {
    return this.scene
  }

  get text() {
    return this.one[this.side]
  }

  // marks are the objects that are another than on the other side, or look another way.
  get marks() {
    if (!this.both) return []
    const { objects, looks } = this.apart
    const out = new Set([...objects.changed, ...(this.side === 'after' ? objects.came : objects.went)])
    walk(this.scene, ({ name, material }) => void (looks.changed.includes(material) && out.add(name)))
    return [...out]
  }

  // says is what the run did to the model, in a line.
  get says() {
    const { how, was } = this.one
    if (how !== 'changed') return how === 'moved' ? `Was ${wordsOf(baseOf(was))}` : HOW[how]
    const parts = []
    for (const [what, { came, went, changed }] of [['', this.apart.objects], ['material ', this.apart.looks], ['movement ', this.apart.clips]]) {
      for (const [names, is] of [[came, 'new'], [changed, 'changed'], [went, 'gone']]) if (names.length) parts.push(`${what}${listed(names, 6)} ${is}`)
    }
    return parts.join(', ') || 'only its light, its ground or its notes changed'
  }

  show() {}
  follow = async () => true
  undo = async () => null
  redo = async () => null

  // ---- what the page asks of a model that only shows (viewed.js has the same)

  // title is what the app's tab says.
  get title() {
    return `${wordsOf(this.name)}, ${this.side} the run`
  }

  // told is what the AI's tools hear of it, and about what goes along with a message.
  get told() {
    return { place: 'run', run: this.run.goal, side: this.side, model: this.one.path }
  }

  get about() {
    return { id: 'version', title: this.title, icon: 'box', text: `They look at the model ${this.one.path} as it was ${this.side} the run “${this.run.goal}”: ${this.says}. The project's own file may be another.` }
  }

  // why nothing of it can be changed.
  why = 'This is the model as the run left it: open the model itself to change it'

  strip = strip
  pane = (studio, facts) => ({ icon: 'activity', title: 'What the run changed', body: told(studio, facts) })
}

// openRun shows what a run made of a model: the one at a path, or the first that it changed.
export async function openRun(studio, id, path = null) {
  const went = ++studio.went
  const { goal, list } = await changesOf(studio.bridge, { run: id })
  const known = Object.keys(HOW).flatMap((how) => list.filter((one) => one.how === how))
  if (!known.length) return void studio.say('The run changed no models', undefined, 'amber')
  return openVersion(studio, { id, goal, list: known }, known.find((one) => one.path === path) ?? known[0], went)
}

async function openVersion(studio, run, one, went = ++studio.went) {
  if (!one.read) await textsOf(studio.bridge, [one])
  return went === studio.went ? studio.enter(new Version(one, run)) : null
}

// turn shows the other side from where the eye is, with what was picked, where that is there too.
function turn(studio, side) {
  studio.doc.turn(side)
  studio.marks = studio.doc.marks
  studio.keep()
  studio.draw()
}

// strip is what stands over such a model in the place of the tools.
export function strip(studio) {
  const { run, one, side, both, says } = studio.doc
  const at = run.list.indexOf(one)
  const step = (by) => {
    const to = run.list[(at + by + run.list.length) % run.list.length]
    return html`<button type="button" class="fd-tool" aria-label=${by < 0 ? 'The one before' : 'The next one'} data-tip=${`${HOW[to.how]}: ${wordsOf(baseOf(to.path))}`} @click=${() => studio.attempt(() => openVersion(studio, run, to))}><fd-icon name=${by < 0 ? 'chevron-left' : 'chevron-right'} size="15"></fd-icon></button>`
  }
  const own = studio.library.model(one.path)
  return html`${both ? html`<fd-segmented label="Which side of the run" .options=${SIDES} .value=${live(side)} @change=${({ detail }) => turn(studio, detail.value)}></fd-segmented>` : html`<span class="run">${says}</span>`}
    ${run.list.length > 1 ? html`<span class="of">${step(-1)}<small>${at + 1} of ${run.list.length}</small>${step(1)}</span>` : nothing}
    ${own ? html`<button type="button" class="fd-key" data-size="small" data-tip="As it is in the project now" @click=${() => studio.attempt(() => studio.open(own.path))}>Open the model</button>` : nothing}`
}

// told is what the run did to the model, line by line. A line shows its thing, on the side that has it. facts are the
// model's own (about-scene.js).
export function told(studio, facts) {
  const { doc } = studio
  const { apart, both, run, sides } = doc
  const scenes = { before: sides.before?.scene, after: sides.after?.scene }
  const fields = (of) => fieldsOf(of(scenes.before), of(scenes.after)).map((key) => FIELDS[key] ?? labelOf(key).toLowerCase()).join(', ')
  const lines = (list, sign, more, show) => {
    const line = (name, words, side) => {
      const there = !doc.both || doc.side === side || !!show.on?.(doc.scene, name)
      return html`<li><button type="button" @click=${() => {
        if (!there) turn(studio, side)
        show(name)
      }}><fd-icon name=${sign(scenes[side], name)} size="14"></fd-icon><b>${name}</b><span>${words}</span></button></li>`
    }
    return [...list.came.map((name) => line(name, 'new', 'after')), ...list.changed.map((name) => line(name, more(name), 'after')), ...list.went.map((name) => line(name, 'gone', 'before'))]
  }
  const section = (title, items) => (items.length ? html`<section class="fd-section"><h3>${title}</h3><ul class="changes">${items}</ul></section>` : nothing)
  const own = (name) => (scene) => {
    const { object, path } = find(scene, name)
    return { ...object, in: path.at(-1)?.name ?? null }
  }
  const pick = Object.assign((name) => studio.pick([name]), { on: find })
  const look = Object.assign((name) => {
    Object.assign(studio, { pane: 'materials', look: name })
    studio.draw()
  }, { on: (scene, name) => scene.materials[name] })
  const clip = Object.assign((name) => studio.show({ clip: name }), { on: (scene, name) => scene.clips[name] })
  return html`<section class="fd-section"><h3>The run</h3><p>${run.goal}</p></section>
    ${both
      ? html`${section('Objects', lines(apart.objects, (scene, name) => signOf(find(scene, name).object), (name) => fields(own(name)), pick))}
          ${section('Materials', lines(apart.looks, () => 'palette', (name) => fields((scene) => scene.materials[name]), look))}
          ${section('Movements', lines(apart.clips, () => 'play', () => 'changed', clip))}
          ${apart.world ? html`<section class="fd-section"><h3>Light and ground</h3><p>${fields((scene) => scene.world) || 'Changed'}</p></section>` : nothing}`
      : html`<section class="fd-section"><h3>The model</h3><p>${doc.says}</p></section>`}
    ${facts}`
}
