// filming.js: the dialog that makes a picture of the open model that moves. It begins at once with what is most likely
// wanted, shows every picture as it is taken, and plays the file before it goes anywhere. Another choice begins anew.
import { html, live, nothing, render } from '../~kit/html.js'
import { slugOf } from '../doc/library.js'
import { row } from './fields.js'
import { filmed, momentsOf, secondsOf } from './film.js'
import { give, intoProject, sized } from './files.js'

const LONG = { small: 320, medium: 480, large: 800 } // pixels of the longer side
const SIZES = [{ value: 'small', title: 'Small' }, { value: 'medium', title: 'Medium' }, { value: 'large', title: 'Large' }] // prettier-ignore
const BEHIND = [{ value: 'view', title: 'As it is' }, { value: 'clear', title: 'Nothing' }]
const ROUND = 'round' // a clip is said as clip:<its name>
const KINDS = {
  gif: { mime: 'image/gif', about: 'A .gif: every page, chat and mail plays it.' },
  png: { mime: 'image/png', about: 'A .png that moves, with soft edges on any page. Some chats show only its first picture.' },
}

let liked = { size: 'medium', behind: 'view' } // as it was chosen last

export function openFilming(studio) {
  const { stage, doc, scene, library } = studio // what changes meanwhile is not in it
  const clips = Object.keys(scene.clips)
  const from = stage.through ?? { ...stage.goal }
  const { shape } = stage
  const want = { ...liked, what: clips.length ? `clip:${studio.clip ?? clips[0]}` : ROUND }
  let job = null // { done, count, made, wrong }: the file in the making, and then { kind, data, url }, or why there is none

  const dialog = document.createElement('dialog')
  dialog.className = 'filming'
  dialog.setAttribute('aria-label', 'A picture that moves')
  dialog.tabIndex = -1
  const clip = () => (want.what === ROUND ? null : want.what.slice(5))
  const size = () => {
    const width = Math.round(LONG[want.size] * Math.min(1, shape))
    return { width, height: Math.round(width / shape) }
  }
  const kind = () => (want.behind === 'clear' ? 'png' : 'gif')
  const name = () => `${doc.name}-${(clip() && slugOf(clip())) || ROUND}.${kind()}`

  const drop = () => job?.made && URL.revokeObjectURL(job.made.url)
  async function begin() {
    drop()
    const own = (job = { done: 0, count: 0, made: null, wrong: null })
    draw()
    try {
      await Promise.all([studio.builder.ready(scene), studio.pictures.ready(scene)])
      await studio.coats.ready(scene)
      const made = await filmed({ painter: stage.painter, builder: studio.builder, pictures: studio.pictures }, scene, {
        ...size(),
        clip: clip(),
        from,
        clear: want.behind === 'clear',
        mode: studio.mode,
        drawn(picture, done, count) {
          if (own !== job) return false
          if (stage.lost) throw new Error('The graphics card was taken away in the middle of it')
          Object.assign(own, { done, count })
          draw()
          const canvas = dialog.querySelector('canvas')
          Object.assign(canvas, { width: picture.width, height: picture.height })
          canvas.getContext('2d').putImageData(picture, 0, 0)
          return true
        },
      })
      if (own !== job) return
      own.made = { ...made, url: URL.createObjectURL(new Blob([made.data], { type: KINDS[made.kind].mime })) }
    } catch (error) {
      if (own !== job) return
      own.wrong = error.message
    }
    draw()
  }

  const choose = (what, value) => {
    if (want[what] === value) return
    want[what] = value
    liked = { size: want.size, behind: want.behind }
    begin()
  }
  // out has the file go somewhere, and then the dialog is done.
  const out = (work) => () =>
    studio.attempt(async () => {
      if (library !== studio.library) throw new Error('Another project is open now')
      await work(name(), job.made.data)
      dialog.close()
    })

  function draw() {
    const { made, wrong, done, count } = job
    const { width, height } = size()
    const said = clip()
    render(
      html`<header><h2>A picture that moves</h2><button type="button" class="fd-tool" aria-label="Close" @click=${() => dialog.close()}><fd-icon name="x" size="16"></fd-icon></button></header>
        <div class="halves">
          <figure class=${want.behind === 'clear' ? 'fd-checker' : nothing} style=${`--shape: ${width / height}`} aria-busy=${!made && !wrong}>
            ${wrong ? html`<fd-empty heading="No file came of it" description=${`${wrong}.`}><button type="button" class="fd-key" @click=${begin}>Try again</button></fd-empty>` : made ? html`<img src=${made.url} alt=${said ? `${said}, as the file plays it` : 'Once round the model, as the file plays it'} />` : html`<canvas></canvas>`}
            ${made || wrong ? nothing : html`<fd-progress value=${count ? done / count : nothing} label="Taking the pictures"></fd-progress>`}
          </figure>
          <div class="wishes">
            ${row('Shows', html`<fd-select label="What it shows" .options=${[...clips.map((one) => ({ value: `clip:${one}`, title: one })), { value: ROUND, title: 'Once round it' }]} .value=${live(want.what)} @change=${({ detail }) => choose('what', detail.value)}></fd-select>`)}
            ${row('Size', html`<fd-segmented label="Size" .options=${SIZES} .value=${live(want.size)} @change=${({ detail }) => choose('size', detail.value)}></fd-segmented>`)}
            ${row('Behind it', html`<fd-segmented label="Behind it" .options=${BEHIND} .value=${live(want.behind)} @change=${({ detail }) => choose('behind', detail.value)}></fd-segmented>`)}
            <p class="quiet">${KINDS[kind()].about}</p>
            <dl class="facts"><dt>Pixels</dt><dd>${width} × ${height}</dd><dt>Plays</dt><dd>${secondsOf(momentsOf(said && scene.clips[said])).toLocaleString('en', { maximumFractionDigits: 1 })} s</dd><dt>File</dt><dd><span role="status">${made ? sized(made.data.length) : wrong ? 'None' : count ? `Picture ${done} of ${count}` : 'Beginning'}</span></dd></dl>
          </div>
        </div>
        <footer>
          <button type="button" class="fd-key" ?disabled=${!made || studio.readOnly} data-tip=${studio.readOnly ? nothing : `As ${doc.folder}/${name()}`} @click=${out((file, data) => intoProject(studio, [`${doc.folder}/${file}`], data))}>Into the project</button>
          <button type="button" class="fd-key" data-variant="primary" ?disabled=${!made} @click=${out((file, data) => give(studio, { name: file, data }))}>Download</button>
        </footer>`,
      dialog,
    )
  }

  dialog.addEventListener('close', () => {
    drop()
    job = null
    stage.rest(false)
    dialog.remove()
    stage.focus()
  })
  dialog.addEventListener('click', (event) => event.target === dialog && dialog.close())
  dialog.addEventListener('keydown', (event) => event.key === 'Enter' && event.target === dialog && dialog.querySelector('footer [data-variant=primary]').click())
  document.body.append(dialog)
  stage.rest(true)
  begin()
  dialog.showModal()
  dialog.focus() // and not its first key, which closes it
  return dialog
}
