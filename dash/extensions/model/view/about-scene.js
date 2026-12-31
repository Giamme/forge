// about-scene.js: what the whole model has: its light, its ground, what is behind it, how large it is, and what is
// wrong in it. It shows when nothing is picked.
import { html, live, nothing } from '../~kit/html.js'
import { changeWorld, worded } from '../doc/edit.js'
import { filled } from '../doc/fields.js'
import { lacksOf } from '../doc/lacks.js'
import { WORLD, walk } from '../doc/scene.js'
import { round } from '../geo/vec.js'
import { choice, control, labelOf, row, text } from './fields.js'
import { exportInto, sized } from './files.js'

const cap = (words) => words[0].toUpperCase() + words.slice(1)
const LIGHTS = { studio: 'Studio', soft: 'Soft', day: 'Day', sunset: 'Sunset', night: 'Night', none: 'None' }

export class AboutScene {
  constructor(studio) {
    this.studio = studio
  }

  page() {
    const { studio } = this
    const { scene, readOnly, stage } = studio
    const has = filled(WORLD, scene.world)
    const set = (key) => (value, now) => studio.edit(labelOf(key), (one) => changeWorld(one, { [key]: value }), { live: now })
    const line = (key) => row(labelOf(key), control(WORLD[key], { name: key, value: has[key], disabled: readOnly, of: 'world', set: set(key) }), WORLD[key].about)
    const behind = ['plain', 'sky', 'clear'].includes(has.background) ? has.background : 'colour'
    return html`<section class="fd-section"><h3>Light</h3>
        <div class="skies" role="radiogroup" aria-label="The light all around">${Object.entries(LIGHTS).map(([id, title]) => html`<button type="button" role="radio" aria-checked=${has.light === id} data-sky=${id} ?disabled=${readOnly} @click=${() => studio.attempt(() => set('light')(id))}><i></i><span>${title}</span></button>`)}</div>
        ${has.light === 'none' ? nothing : html`${line('strength')}${line('turn')}`}
        ${line('exposure')}
      </section>
      <section class="fd-section"><h3>Around it</h3>
        ${row('Ground', html`<fd-segmented class="wide-choice" label="Ground" ?disabled=${readOnly} .options=${[{ value: 'shadow', title: 'Shadow' }, { value: 'floor', title: 'Floor' }, { value: 'none', title: 'None' }]} .value=${live(has.ground)} @change=${({ detail }) => set('ground')(detail.value)}></fd-segmented>`, WORLD.ground.about)}
        ${row('Behind it', choice({ label: 'Behind it', disabled: readOnly, value: behind, options: [{ value: 'plain', title: 'The page' }, { value: 'sky', title: 'The sky' }, { value: 'colour', title: 'A colour' }, { value: 'clear', title: 'Nothing' }], set: (value) => set('background')(value === 'colour' ? '#dfe6ea' : value) }), WORLD.background.about)}
        ${behind === 'colour' ? row('Colour', control({ kind: 'colour' }, { name: 'background', value: has.background, disabled: readOnly, of: 'world', set: set('background') })) : nothing}
      </section>
      ${this.wrong()}
      ${this.facts(stage)}
      ${readOnly && !scene.about ? nothing : html`<section class="fd-section last"><h3>Note</h3>${text({ area: true, label: 'Note', value: scene.about, of: 'scene note', disabled: readOnly, placeholder: 'What the model is for, for you and your AI', set: (about) => studio.edit('Note on the model', (now) => worded(now, { about })) })}</section>`}`
  }

  // wrong tells what was left out of the file, and what could not be made.
  wrong() {
    const { studio } = this
    const { nodes } = studio.stage.world
    const list = studio.doc.problems.map(({ where, message }) => ({ where, message, show: nodes.has(where) && (() => studio.pick([where])) }))
    walk(studio.scene, (object) => {
      const { name } = object
      const made = object.shape || object.join ? studio.builder.of(object, studio.scene) : null
      const message = made?.error ?? made?.note
      const show = nodes.has(name) && (() => studio.pick([name]))
      if (message) list.push({ where: name, message: message.replace(`${name}: `, ''), show })
      for (const { say } of lacksOf(object, made)) list.push({ where: name, message: `${say}.`, show })
    })
    for (const { name, why } of studio.pictures.missing(studio.scene)) list.push({ where: name, message: `It shows without its picture: ${why}`, show: () => studio.openLook(name) })
    if (!list.length) return nothing
    return html`<section class="fd-section"><h3>What is wrong</h3><ul class="wrongs">${list.slice(0, 40).map(({ where, message, show }) => html`<li>${show ? html`<button type="button" @click=${show}>${where}</button>` : html`<b>${cap(where)}</b>`}<span>${message}</span></li>`)}</ul></section>`
  }

  facts(stage) {
    const { studio } = this
    stage.bring() // a model that was opened just now is not in the view yet
    const { objects, triangles, points } = stage.world.count()
    if (!objects) return nothing
    const { min, max } = stage.world.boxOf()
    const size = [0, 1, 2].map((i) => max[i] - min[i])
    const digits = Math.max(...size) < 1 ? 3 : 2
    return html`<section class="fd-section"><h3>Size</h3><dl class="facts">
      ${size[0] >= 0 ? html`<dt>All of it</dt><dd>${size.map((n) => round(n, digits)).join(' × ')} m</dd>` : nothing}
      <dt>Objects</dt><dd>${objects.toLocaleString('en')}</dd>
      <dt>Triangles</dt><dd>${triangles.toLocaleString('en')}</dd>
      ${points ? html`<dt>Points</dt><dd>${points.toLocaleString('en')}</dd>` : nothing}
      <dt>Movements</dt><dd>${Object.keys(studio.scene.clips).length || 'None'}</dd>
      ${this.exported()}
    </dl></section>`
  }

  // exported is where the project has the model's .glb, for whatever uses it there, and a key where the model is another
  // since.
  exported() {
    const { studio } = this
    const { doc, library, readOnly } = studio
    const files = doc.fixed ? [] : library.exports({ path: doc.folder })
    if (!files.length) return nothing
    const [copied, older] = [(file) => library.isCopy(file), (file) => library.isOlder(file, doc.text)]
    return html`<dt>Its .glb</dt><dd>${files.map((file) => html`<span class="place">${file.path !== `${doc.folder}/${doc.name}.glb` ? html`<b title=${file.path}>${file.path}</b>, ` : files.length > 1 ? 'Beside its scene, ' : nothing}${sized(file.size)}${copied(file) ? ', a copy' : nothing}${older(file) ? ', older than this' : nothing}</span>`)}${!readOnly && files.some((file) => older(file) && !copied(file)) ? html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.attempt(() => exportInto(studio))}>Export again</button>` : nothing}</dd>`
  }
}
