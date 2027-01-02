// showing.js: the dialog that makes a sheet of the open model: some views of it side by side in a studio, with a thin frame and
// captions, for whoever is to see it (sheet.js). A small one shows at once what comes out; the large one is taken when it goes
// somewhere.
import { html, live, nothing, render } from '../~kit/html.js'
import { toBlob } from '../~kit/picture.js'
import { walk } from '../doc/scene.js'
import { VIEWS } from './eye.js'
import { choice, row } from './fields.js'
import { give, intoProject } from './files.js'
import { MOST, SHOWN, sheetOf } from './sheet.js'
import { SKIES } from './skies.js'

const YOURS = 'user'
const SMALL = { width: 960, samples: 10 }
const SIZES = [{ value: '1920', title: 'Medium' }, { value: '3840', title: 'Large' }]

let liked = { light: '', words: true, size: '1920' } // as it was chosen last

export function openShowing(studio) {
  const { stage, doc, scene, library } = studio // what changes meanwhile is not in it
  const from = stage.through ?? { ...stage.goal }
  const cameras = []
  walk(scene, (object) => void (object.camera && cameras.push(object.name)))
  const views = [...Object.entries(VIEWS).map(([value, { label }]) => ({ value, title: label })), { value: YOURS, title: 'As you see it' }, ...cameras.map((name) => ({ value: name, title: name }))]
  const want = { ...liked, views: [...SHOWN], title: scene.title ?? '' }
  let shown = null // { url, shape }: the small one
  let [wrong, works, open] = [null, false, true]

  const dialog = document.createElement('dialog')
  dialog.className = 'showing'
  dialog.setAttribute('aria-label', 'A sheet of several views')
  dialog.tabIndex = -1
  const name = () => `${doc.name}-sheet.png`
  const breath = () => new Promise((done) => requestAnimationFrame(() => setTimeout(done)))
  const taken = (how) =>
    sheetOf({ painter: stage.painter, builder: studio.builder, pictures: studio.pictures }, scene, {
      views: want.views.map((one) => (one !== YOURS ? one : typeof from === 'string' ? from : { caption: 'View', ...from })),
      light: want.light || null,
      title: want.words ? want.title.trim() : '',
      ...Object.fromEntries(['frame', 'captions', 'facts'].map((key) => [key, want.words])),
      ...how,
    }).canvas

  let turn = 0
  async function begin() {
    const own = ++turn
    draw()
    try {
      await Promise.all([studio.builder.ready(scene), studio.pictures.ready(scene)])
      await studio.coats.ready(scene)
      await breath()
      if (own !== turn || !open) return
      if (stage.lost) throw new Error('The graphics card was taken away in the middle of it')
      const canvas = taken(SMALL)
      Object.assign(dialog.querySelector('canvas'), { width: canvas.width, height: canvas.height }).getContext('2d').drawImage(canvas, 0, 0)
      ;[shown, wrong] = [{ shape: canvas.width / canvas.height }, null]
    } catch (error) {
      if (own !== turn || !open) return
      wrong = error.message
    }
    draw()
  }

  const choose = (what, value) => {
    if (want[what] === value) return
    want[what] = value
    liked = { light: want.light, words: want.words, size: want.size }
    if (what === 'size') draw()
    else begin()
  }
  const flip = (one) => choose('views', want.views.includes(one) ? want.views.filter((other) => other !== one) : [...want.views, one])

  // out takes the large one and has it go somewhere, and then the dialog is done.
  const out = (work) => () =>
    studio.attempt(async () => {
      if (library !== studio.library) throw new Error('Another project is open now')
      works = true
      draw()
      try {
        await breath()
        const blob = await toBlob(taken({ width: Number(want.size) }), 'image/png')
        await work(name(), new Uint8Array(await blob.arrayBuffer()))
        dialog.close()
      } finally {
        works = false
        if (open) draw()
      }
    })

  function draw() {
    const [none, full] = [!want.views.length, want.views.length >= MOST]
    const idle = Boolean(shown) && !wrong && !none && !works
    render(
      html`<header><h2>A sheet of several views</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
        <div class="fd-scroll inside">
          <figure style=${`--shape: ${shown?.shape ?? 2.4}`} aria-busy=${!shown || works}>
            <canvas role="img" aria-label=${`${doc.name} from ${want.views.length === 1 ? 'one side' : `${want.views.length} sides`}, as the file shows it`} ?hidden=${Boolean(wrong)}></canvas>
            ${wrong ? html`<fd-empty heading="No picture came of it" description=${`${wrong}.`}><button type="button" class="fd-key" @click=${begin}>Try again</button></fd-empty>` : nothing}
            ${works || (!shown && !wrong) ? html`<fd-progress label=${works ? 'Taking it in its full size' : 'Taking the pictures'}></fd-progress>` : nothing}
          </figure>
          <div class="views" role="group" aria-label="Views, in the order they are chosen">${views.map(({ value, title }) => html`<button type="button" aria-pressed=${want.views.includes(value)} ?disabled=${works || (!want.views.includes(value) && full) || (want.views.length === 1 && want.views[0] === value)} @click=${() => flip(value)}>${title}</button>`)}</div>
          <div class="wishes">
            ${row('Title', html`<input class="words" type="text" spellcheck="false" autocomplete="off" maxlength="80" aria-label="Title" placeholder="None" ?disabled=${!want.words} .value=${live(want.title)} @change=${(event) => choose('title', event.target.value)} />`)}
            ${row('Light', choice({ label: 'Light', value: want.light, options: [{ value: '', title: Object.keys(scene.world ?? {}).length ? 'As the model has it' : 'Dark studio' }, ...Object.entries(SKIES).filter(([id]) => id !== 'none').map(([value, { label: title }]) => ({ value, title }))], set: (value) => choose('light', value) }))}
            ${row('Words', html`<fd-switch bare label="Frame and words" .value=${live(want.words)} @change=${({ detail }) => choose('words', detail.value)}></fd-switch>`)}
            ${row('Size', html`<fd-segmented label="Size" .options=${SIZES} .value=${live(want.size)} @change=${({ detail }) => choose('size', detail.value)}></fd-segmented>`)}
          </div>
        </div>
        <footer>
          <button type="button" class="fd-key" ?disabled=${!idle || studio.readOnly} data-tip=${studio.readOnly ? nothing : `As ${doc.folder}/${name()}`} @click=${out((file, data) => intoProject(studio, [`${doc.folder}/${file}`], data))}>Into the project</button>
          <button type="button" class="fd-key" data-variant="primary" ?disabled=${!idle} @click=${out((file, data) => give(studio, { name: file, data }))}>Download</button>
        </footer>`,
      dialog,
    )
  }

  dialog.addEventListener('close', () => {
    open = false
    stage.rest(false)
    dialog.remove()
    stage.focus()
  })
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  document.body.append(dialog)
  stage.rest(true)
  begin()
  dialog.showModal()
  dialog.focus() // and not its first key, which closes it
  return dialog
}
