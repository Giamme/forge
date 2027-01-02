// handing.js: the dialog that makes pictures of how the bodies of the open model look, named and packed as another program
// wants them (out/textures.js), and writes them into the project. It says before what comes out, and after that what to do
// with it there.
import { html, live, nothing, render } from '../~kit/html.js'
import { put } from '../doc/acts.js'
import { TEXTURES } from '../doc/library.js'
import { PRESETS, texturesFor } from '../out/textures.js'
import { bodiesOf } from '../paint/coats.js'
import { choice, row } from './fields.js'
import { sized } from './files.js'
import { bakeAgain, game, oldIn } from './pairing.js'
import { picturesOf } from './pictures.js'
import { YOU } from './studio.js'

const PROGRAMS = Object.entries(PRESETS).map(([value, { label }]) => ({ value, title: label[0].toUpperCase() + label.slice(1) }))
const SIZES = [{ value: '', title: 'As each is painted' }, ...[512, 1024, 2048, 4096].map((n) => ({ value: String(n), title: `${n.toLocaleString('en')} × ${n.toLocaleString('en')}` }))]
const SLOTS = ['colour', 'normal', 'surface', 'glow']

let liked = { for: 'unity', size: '', glb: true } // as it was chosen last

export function openHanding(studio) {
  const { doc, library } = studio
  const { scene, left } = game(studio.scene) // what changes meanwhile is not in it
  const all = bodiesOf(scene, studio.builder).filter(({ made }) => made?.mesh.index.length).map(({ object }) => object.name)
  const picked = studio.picked.filter((name) => all.includes(name))
  const want = { ...liked, of: picked.length ? 'picked' : 'all' }
  let job = null // { done, files, wrong }: what is being made, and then what was, or why nothing was
  let open = true
  let old = null // what there is to say of those that are not as they were baked any more

  const dialog = document.createElement('dialog')
  dialog.className = 'handing'
  dialog.setAttribute('aria-label', 'Textures for another program')
  dialog.tabIndex = -1
  const folder = () => `${doc.folder}/${TEXTURES}/${want.for}`

  async function begin() {
    const own = (job = { done: null, wrong: null })
    draw()
    try {
      studio.must()
      // What goes in is as the program needs it, whatever the view shows.
      const pictures = await picturesOf(scene, (path) => library.bytes(path))
      const names = want.of === 'picked' ? picked : []
      const { files, use, notes } = await texturesFor(studio.coats, studio.builder, scene, names, { for: want.for, ...(want.size ? { size: Number(want.size) } : {}), glb: want.glb ? doc.name : null, title: scene.title ?? doc.name, pictures })
      if (library !== studio.library) throw new Error('Another project is open now')
      if (!open) return // it was given up
      const at = folder()
      await studio.act((on) => put(on, files.map(({ name, bytes }) => [`${at}/${name}`, bytes]), YOU, `Textures for ${PRESETS[want.for].label}`))
      Object.assign(own, { done: { files, use, notes, at } })
    } catch (error) {
      own.wrong = error.message
    }
    if (open) draw()
  }

  const choose = (what, value) => {
    if (want[what] === value) return
    want[what] = value
    job = null
    liked = { for: want.for, size: want.size, glb: want.glb }
    draw()
    if (what === 'of') look()
  }

  const look = async () => {
    old = await oldIn(studio, { names: want.of === 'picked' ? picked : [] })
    if (open) draw()
  }

  // first has what is old be baked again, which is a step of its own, and then the dialog is there once more.
  const first = () => {
    const { pairs } = old
    dialog.close()
    return studio.attempt(async () => (await bakeAgain(studio, pairs), openHanding(studio)))
  }
  const older = () =>
    old
      ? html`<p class="wrong" role="alert"><fd-icon name="alert" size="14"></fd-icon><span>${old.says} ${job?.done ? 'These are not up to date.' : 'Else these are not up to date.'}</span></p>
          <button type="button" class="fd-key" data-size="small" ?disabled=${studio.readOnly} @click=${first}>Bake again first</button>`
      : nothing

  // before is what will come out: which picture has what in it.
  const before = () => {
    const preset = PRESETS[want.for]
    const like = (want.of === 'picked' ? picked : all)[0] ?? doc.name
    return html`<p class="quiet">Pictures ${preset.about}. A body has only those that it needs.${left ? ` ${left}.` : ''}</p>
      <dl>${SLOTS.map((slot) => html`<div><dt>${preset[slot].name(like)}.png</dt><dd>${preset[slot].about}</dd></div>`)}</dl>`
  }

  const after = ({ files, use, notes, at }) => html`<p role="status"><b>${files.length} files</b>, ${sized(files.reduce((sum, { bytes }) => sum + bytes.length, 0))}, are in ${at}.${left ? ` ${left}.` : ''}</p>
      <dl>${files.map(({ name, about }) => html`<div><dt>${name}</dt><dd>${about}</dd></div>`)}</dl>
      <h3>In ${PRESETS[want.for].label}</h3><p>${use}</p>
      ${notes.length ? html`<h3>What no picture has</h3>${notes.map((one) => html`<p>${one}</p>`)}` : nothing}`

  function draw() {
    const works = Boolean(job && !job.done && !job.wrong)
    render(
      html`<header><h2>Textures for another program</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
        <div class="wishes">
          ${row('For', html`<fd-segmented label="The program" .options=${PROGRAMS} .value=${live(want.for)} @change=${({ detail }) => choose('for', detail.value)}></fd-segmented>`)}
          ${row('Of', html`<fd-segmented label="Of which bodies" .options=${[{ value: 'all', title: all.length === 1 ? all[0] : `All ${all.length} bodies` }, ...(picked.length && picked.length < all.length ? [{ value: 'picked', title: picked.length === 1 ? picked[0] : `The ${picked.length} picked` }] : [])]} .value=${live(want.of === 'picked' && picked.length < all.length ? 'picked' : 'all')} @change=${({ detail }) => choose('of', detail.value)}></fd-segmented>`)}
          ${row('Size', choice({ label: 'Size', value: want.size, options: SIZES, set: (size) => choose('size', size) }))}
          ${row('With a .glb', html`<fd-switch bare label=${want.of === 'picked' && picked.length < all.length ? 'Those bodies too, as a .glb' : 'The model too, as a .glb'} .value=${live(want.glb)} @change=${({ detail }) => choose('glb', detail.value)}></fd-switch>`, 'A .glb whose bodies have the places that the pictures go by')}
        </div>
        <div class="fd-scroll outcome" role="group" tabindex="0" aria-label="What comes out" aria-busy=${works}>
          ${!want.glb && !job?.done ? html`<p class="quiet">Without the .glb the pictures only fit a body that was laid flat before: Model lays the others flat for that file.</p>` : nothing}
          ${job?.wrong ? html`<p class="wrong" role="alert"><fd-icon name="alert" size="14"></fd-icon>${job.wrong}</p>` : nothing}
          ${works ? html`<fd-progress label="Making the pictures"></fd-progress>` : nothing}
          ${job && !job.done && !job.wrong ? nothing : older()}
          ${job?.done ? after(job.done) : before()}
        </div>
        <footer>${job?.done ? html`<button type="button" class="fd-key" data-variant="primary" @click=${() => dialog.close()}>Done</button>` : html`<button type="button" class="fd-key" data-variant="primary" ?disabled=${works || studio.readOnly || !all.length} data-tip=${studio.readOnly ? nothing : `Into ${folder()}`} @click=${begin}>${works ? 'Making them…' : 'Make them'}</button>`}</footer>`,
      dialog,
    )
  }

  dialog.addEventListener('close', () => {
    open = false
    dialog.remove()
    studio.stage?.focus()
  })
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  document.body.append(dialog)
  draw()
  studio.attempt(look)
  dialog.showModal()
  dialog.focus() // and not its first key, which closes it
  return dialog
}
