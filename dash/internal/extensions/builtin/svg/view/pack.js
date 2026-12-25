// pack.js: the icons of an app from one drawing, on the page that makes things: how they look at the left, the places
// that show them in the middle, and the files that makes, with the words that name them, at the right.
import { html, live, nothing, repeat } from '../~kit/html.js'
import { colorsOf, INK } from '../doc/colors.js'
import { betterOn } from '../doc/inks.js'
import { folderOf, nameOf } from '../doc/library.js'
import { viewOf } from '../doc/measure.js'
import { filesFor, foldersIn, goalOf, keyOf, notesOf, remember, remembered, TARGETS, wordsFor } from '../doc/pack.js'
import { placesOf } from '../doc/places.js'
import { Source, squared } from '../doc/tile.js'
import { places } from './places.js'
import { soon } from './soon.js'
import { YOU } from './studio.js'
import { contentOf } from './tile.js'
import { bytes, sizeWords } from './words.js'

const LIKELY = /(^|[/\-_ ])(logos?|mark|brand|branding|app-?icons?|icon|favicon|symbol)([/\-_ .]|$)/i
const TAB = [
  { value: 'bare', title: 'By itself' },
  { value: 'ground', title: 'On its ground' },
]
const PARTS = [
  { id: 'mark', title: 'Its mark alone' },
  { id: 'all', title: 'All of it' },
  { id: 'name', title: 'Its name alone' },
]

const SEEN = new WeakMap() // a part of a logo → {text, on}

export class AppIcons {
  constructor(studio) {
    this.studio = studio
    this.title = 'App icons'
    this.ring = { on: false, turn: () => ((this.ring.on = !this.ring.on), studio.draw()) }
    this.asked = 0 // how often there was to be another drawing: one that is read late does not take the place of a later one
    this.leave()
  }

  // leave forgets a project, when the page is for another.
  leave() {
    this.kept = [] // how the icons of each drawing were made last (pack.js)
    this.aside = new Map() // the path of a drawing → what a person said of it and did not have made yet
    this.clear()
  }

  clear() {
    this.asked++
    this.of = null // {drawing, path (null for one that is no file), name}
    this.source = null
    this.said = {} // what a person said of the plan
    this.on = new Set(['web', 'install'])
    this.to = {} // the folders that a person chose
    this.weighed = null // {key, contents: Map(path → what is in the file)}
    this.done = null // the key of the plan that the files in the project were made by
    this.when = null // when that was
    this.touched = false // whether a person has changed something since
  }

  // begin takes a drawing: {path}, or {drawing, path} as it is in the editor. With none it is the one that is marked in
  // the gallery; where none is, the page is as it was left, and asks at first. The page can be used while the drawing and
  // the list of what was made last are on their way: what a person takes and says by then stays.
  async begin(of = this.studio.entries[0]) {
    await Promise.all([this.load(), of && this.pick(of)])
    this.studio.draw()
  }

  // pick reads a drawing and takes it, unless another one was asked for by then. It says whether it did.
  async pick(of) {
    const { library } = this.studio
    const mine = ++this.asked
    const entry = library.entry(of.path)
    const drawing = of.drawing ?? (entry && (await library.drawing(entry)))
    if (!drawing || mine !== this.asked) return false
    this.take({ ...of, drawing })
    this.studio.draw()
    return true
  }

  // take has the page be about a drawing, as the person left it there, or else as its icons were made last: with anew
  // that whatever they said.
  take({ drawing, path, anew = false }) {
    if (!drawing.root || drawing.problem) throw new Error('This drawing does not read: its code comes first')
    this.rest()
    const left = anew ? null : this.aside.get(path)
    const before = left ?? this.kept.find((one) => one.path === path)
    const source = new Source(drawing, before?.said.part)
    if (source.empty) throw new Error('Nothing is drawn in it yet')
    this.clear()
    const entry = this.studio.library.entry(path)
    Object.assign(this, { of: { drawing, path: entry ? path : null, name: nameOf(path) }, source })
    if (before) this.made(before)
    this.touched = !!left
  }

  // rest keeps what a person said of the drawing and did not have made yet, for when they come back to it.
  rest() {
    const { of, said, on, to, done, when, touched } = this
    if (!of?.path) return
    if (touched) this.aside.set(of.path, { said, on: [...on], folders: to, key: done, when })
    else this.aside.delete(of.path)
  }

  // made has everything be as it was when they were made.
  made({ said, on, folders, key, when }) {
    Object.assign(this, { said, on: new Set(on), to: folders, done: key, when, touched: false })
  }

  // load is told that some were made: here, in another window, or by an AI. What shows is what was made then, unless a
  // person has a hand in it.
  async load() {
    const { project, bridge } = this.studio
    const kept = await remembered(bridge)
    if (project !== this.studio.project) return
    this.kept = kept
    const last = this.of && this.kept.find((one) => one.path === this.of.path)
    if (!last || last.when === this.when || this.touched) return
    this.made(last)
    this.source = new Source(this.of.drawing, last.said.part)
  }

  // follow takes the drawing as its file has it now.
  follow() {
    const { of, studio } = this
    const entry = of?.path && studio.library.entry(of.path)
    if (!entry) return
    const { drawing } = studio.library.one(entry)
    if (!drawing) studio.library.drawing(entry).then(() => studio.draw(), () => {})
    else if (drawing.text !== of.drawing.text && !drawing.problem) Object.assign(this, { of: { ...of, drawing }, source: new Source(drawing, this.said.part) })
  }

  // ---- what they are

  get plan() {
    return this.source.plan(this.said)
  }

  get paths() {
    const { library } = this.studio
    return [...library.entries, ...library.pictures].map((entry) => entry.path)
  }

  get folders() {
    return { ...foldersIn(this.paths), ...this.to }
  }

  get files() {
    return filesFor(TARGETS.map(({ id }) => id).filter((id) => this.on.has(id)), this.folders, this.paths, this.source)
  }

  // key is another one when the files would be others.
  get key() {
    return keyOf(this.source, this.plan, this.files)
  }

  // contents are what is in the files: [{path, content}].
  async contents() {
    const { key, files, source, plan } = this
    if (this.weighed?.key !== key) this.weighed = { key, contents: new Map() }
    const { contents } = this.weighed
    const out = []
    for (const file of files) {
      if (!contents.has(file.path)) contents.set(file.path, await contentOf(file, source, plan))
      out.push({ path: file.path, content: contents.get(file.path) })
    }
    return out
  }

  // weigh makes the files once nobody has a hand on a control, so that the page can say how large they are.
  weigh = soon(async () => {
    const { studio } = this
    if (!this.source || studio.place !== 'make' || studio.gesture) return
    const { key } = this
    if (this.weighed?.key === key && this.weighed.contents.size === this.files.length) return
    await this.contents().catch(() => {}) // the page says what does not read
    if (this.source && this.key !== key) this.weigh()
    studio.draw()
  }, 500)

  set(fields) {
    this.said = { ...this.said, ...fields }
    if ('part' in fields) this.source = new Source(this.of.drawing, fields.part)
    this.touch()
  }
  touch() {
    this.touched = true
    this.studio.draw()
  }

  // reset forgets what a person said of how they look.
  reset = () => {
    this.said = {}
    this.set({ part: undefined })
    this.said = {}
  }

  // ---- what becomes of them

  put = () =>
    this.studio.attempt(async () => {
      const { studio, of, said, to, key, files } = this
      const on = [...this.on]
      studio.must()
      const contents = await this.contents()
      await studio.act((at) => studio.acts.put(at, contents, { title: `Make the app’s icons of ${of.name}`, by: YOU }))
      if (of.path) this.kept = await remember(studio.bridge, { path: of.path, said, on, folders: to, key })
      // By now a person may be at another drawing, or have said something else of this one.
      if (this.of?.path === of.path && this.of.name === of.name) {
        Object.assign(this, { done: key, touched: this.key !== key })
        if (of.path) this.when = this.kept[0].when
      } else this.aside.delete(of.path)
      const folders = [...new Set(files.map(({ path }) => folderOf(path)))]
      studio.say(`${files.length} files made`, folders.length > 1 ? `In ${folders.length} folders. What names them is at the right.` : `In ${folders[0] || 'the project’s own folder'}. What names them is at the right.`)
      studio.draw()
    })

  // words name the files where they are used.
  get words() {
    const { files, folders, plan } = this
    return wordsFor(files, folders, { ground: plan.ground, name: this.app })
  }
  get app() {
    return this.studio.project?.name ?? 'App'
  }

  wire = () => this.studio.attempt(() => this.studio.bridge.ui.startRun({ goal: goalOf(this.files, this.words, this.of.path ?? this.of.name) }))

  // elsewhere asks for another folder for what a target needs.
  elsewhere = (target) =>
    this.studio.attempt(async () => {
      const { value } = await this.studio.bridge.ui.prompt({ title: TARGETS.find((one) => one.id === target).title, label: 'The folder, from the project’s own', value: this.folders[target], confirm: 'Take it' })
      if (value === null) return
      const folder = value.trim().replace(/^\.?\/+|\/+$/g, '')
      // What people install is found where the page is, unless that was put elsewhere itself.
      this.to = { ...this.to, [target]: folder, ...(target === 'web' && this.to.install === undefined && { install: folder }) }
      this.touch()
    })

  press(keys) {
    if (keys !== 'Ctrl Enter' || !this.of) return false
    if (!this.studio.locked) this.put()
    return true
  }

  // ---- how they look

  left() {
    this.follow()
    const { of, source } = this
    if (!of) return html`<p class="fd-caption about">One drawing becomes every icon that a web page or an app asks for: a browser’s tab, a phone’s home screen, the stores.</p>`
    const { plan, said, studio } = this
    const { drawing } = of
    const dial = (name, title, tip, most, least = 0) => {
      const say = ({ detail }) => this.set({ [name]: detail.value / 100 })
      return html`<div class="dial" data-tip=${tip}><span aria-hidden="true">${title}</span><fd-slider label=${`${title}: ${tip.toLowerCase()}`} min=${least} max=${most} step="1" .value=${live(Math.round(plan[name] * 100))} @input=${say} @change=${say}></fd-slider></div>`
    }
    const color = (name, title, tip, more = {}) => html`<div class="dial" data-tip=${tip}><span aria-hidden="true">${title}</span><fd-color label=${`${title}: ${tip.toLowerCase()}`} ?clearable=${more.clearable} placeholder=${more.placeholder ?? nothing} .swatches=${this.swatches} .value=${live(more.value ?? plan[name])} @input=${({ detail }) => detail.value && this.set({ [name]: detail.value })} @change=${({ detail }) => this.set({ [name]: detail.value ?? null })}></fd-color></div>`
    const bare = plan.tab === 'bare' || source.bleeds
    return html`<div class="from">
        <span class="ground" data-checker data-ground=${studio.ground}><svg-look .what=${{ text: drawing.text, scheme: studio.ground }}></svg-look></span>
        <div><b title=${of.path ?? of.name}>${of.name}</b><small>${sizeWords(viewOf(drawing))}${of.path ? `, in ${folderOf(of.path) || 'the project’s own folder'}` : ''}</small></div>
        <button type="button" class="fd-tool" aria-label="Take another drawing" data-tip="Take another drawing" @click=${() => (this.rest(), this.clear(), studio.mark([]))}><fd-icon name="replace" size="15"></fd-icon></button>
      </div>
      <section class="fd-section">
        <h3>How they look<span class="fd-spacer"></span>${Object.keys(said).length ? html`<button type="button" class="more" @click=${this.reset}>Reset</button>` : nothing}</h3>
        <div class="rows-of">
          ${source.parts
            ? html`<div class="dial"><span aria-hidden="true">Part</span><div class="tries-of thirds" role="group" aria-label="What of it">
                ${PARTS.map(({ id, title }) => {
                  const what = this.seen(id)
                  return html`<button type="button" class="ground" data-ground=${what.scheme} aria-current=${source.part === id} aria-label=${title} data-tip=${title} @click=${() => this.set({ part: id })}><svg-look .what=${what}></svg-look></button>`
                })}
              </div></div>`
            : nothing}
          ${color('ground', 'Ground', 'What lies under the drawing')}
          ${source.takesInk ? color('ink', 'Drawing', 'What has the colour of the text is this one on it') : nothing}
          ${dial('room', 'Space', 'How much is left free around it. Less than none cuts it.', 40, -40)}
          ${dial('round', 'Corners', 'How round they are where nobody else cuts them', 50)}
          ${source.own ? html`<fd-switch label="Its own ground fills them" ?checked=${live(plan.lifts)} @change=${({ detail }) => this.set({ lifts: detail.value, ground: undefined })}></fd-switch>` : nothing}
        </div>
      </section>
      ${this.on.has('web')
        ? html`<section class="fd-section">
            <h3>In a browser’s tab</h3>
            <div class="rows-of">
              ${source.bleeds && plan.lifts ? nothing : html`<fd-segmented class="whole-row" label="How it is in a tab" .options=${TAB} .value=${live(plan.tab)} @change=${({ detail }) => this.set({ tab: detail.value })}></fd-segmented>`}
              ${bare && (source.takesInk || (source.flat && source.dyes)) ? color('tint', 'Colour', 'What it has with no ground under it', { clearable: true, placeholder: 'As the tab: dark or light' }) : nothing}
              ${bare && source.fades ? html`<fd-switch label="Turn it light in a dark tab" ?checked=${live(plan.adapts)} @change=${({ detail }) => this.set({ adapts: detail.value })}></fd-switch>` : nothing}
              ${source.thin ? html`<fd-switch label="Thicker lines there" ?checked=${live(plan.thick)} @change=${({ detail }) => this.set({ thick: detail.value })}></fd-switch>` : nothing}
            </div>
          </section>`
        : nothing}
      <section class="fd-section">
        <h3>What they are for</h3>
        <div class="fors">
          ${TARGETS.map(
            ({ id, title, about }) => html`<div>
              <fd-switch label=${title} ?checked=${live(this.on.has(id))} @change=${({ detail }) => (this.on[detail.value ? 'add' : 'delete'](id), this.touch())}></fd-switch>
              <p class="fd-caption">${about}</p>
            </div>`,
          )}
        </div>
      </section>`
  }

  // seen is a part of it as large as it goes, and the ground that it shows on.
  seen(id) {
    const part = this.source.parts[id]
    if (!SEEN.has(part)) SEEN.set(part, { text: squared(part).text, on: betterOn(part) })
    const { text, on } = SEEN.get(part)
    return { text, scheme: on ?? this.studio.ground }
  }

  // swatches are colours that go with it: its own, white and black.
  get swatches() {
    const { source } = this
    if (this.offered?.of === source) return this.offered.list
    const own = colorsOf(source.whole).map(({ key }) => key)
    const list = [...new Set([...own, '#ffffff', INK.light])].filter((key) => key !== 'currentcolor').slice(0, 12).map((value) => ({ value }))
    this.offered = { of: source, list }
    return list
  }

  // ---- the places that show them

  middle() {
    if (!this.of) return this.asks()
    const { of, source, plan, studio } = this
    return html`<header class="bar">
        <div class="what"><h1>${of.name}</h1><small>${this.on.size ? 'as people will see it' : ''}</small></div>
        <span class="fd-spacer"></span>
      </header>
      ${this.on.size
        ? places(placesOf(source, plan, this.on), { name: this.app, ring: this.ring })
        : html`<fd-empty heading="Icons for what?" description="Say at the left where they are to show."></fd-empty>`}
      ${studio.locked ? nothing : this.weigh()}`
  }

  // asks is the page that asks which drawing.
  asks() {
    const { studio } = this
    const { library } = studio
    const at = ({ path }) => (LIKELY.test(path) ? 0 : 1)
    const list = library.entries.toSorted((a, b) => at(a) - at(b)).slice(0, 60)
    const take = (entry) => studio.attempt(async () => (await this.pick(entry)) && studio.mark([entry.path]))
    return html`<div class="picking"><div>
      <div class="ask"><h1>Icons of which drawing?</h1><p>A logo or a mark, as simple as it goes: in a tab it is 16 pixels wide.</p></div>
      ${list.length
        ? html`<div class="thumbs">${repeat(list, (entry) => entry.path, (entry) => html`<button type="button" data-tip=${entry.path} aria-label=${entry.path} @click=${() => take(entry)}><span class="ground" data-checker data-ground=${studio.ground}><svg-look .what=${{ library, entry, scheme: studio.ground }}></svg-look></span><small>${entry.name}</small></button>`)}</div>
            ${library.entries.length > list.length ? html`<button type="button" class="more" @click=${() => studio.go('gallery')}>All ${library.entries.length}</button>` : nothing}`
        : html`<div class="ways"><button type="button" class="fd-key" data-variant="primary" @click=${() => studio.make('words', 'A logo for this project, as simple as it goes')}><fd-icon name="sparkles" size="14"></fd-icon>Have one drawn</button><button type="button" class="fd-key" @click=${() => studio.make('icons')}><fd-icon name="shapes" size="14"></fd-icon>Take an icon</button></div>`}
    </div></div>`
  }

  // ---- the files

  right() {
    if (!this.of) return null
    const { studio, source, plan, files, key, folders } = this
    if (!files.length) return html`<div class="fd-pane-head"><h2>No files</h2></div><div class="fd-scroll"><p class="fd-caption about">They show here once you say what they are for.</p></div>`
    const there = new Set(this.paths)
    const old = files.filter(({ path }) => there.has(path)).length
    const same = this.done === key && old === files.length
    const sizes = this.weighed?.key === key ? this.weighed.contents : null
    return html`<div class="fd-pane-head"><h2>${files.length} files</h2></div>
      <div class="fd-scroll">
        <div class="keys"><button type="button" class="fd-key" data-variant=${same ? nothing : 'primary'} data-tip="Make them, each where it belongs" data-keys="Ctrl Enter" ?disabled=${studio.locked} @click=${this.put}><fd-icon name="folder-input" size="14"></fd-icon>${same ? 'Make them again' : 'Put them into the project'}</button></div>
        ${same ? html`<p class="fine"><fd-lamp state="green" decorative></fd-lamp>They are in the project as they show here</p>` : old ? html`<p class="fine"><fd-lamp state="off" decorative></fd-lamp>${old === files.length ? 'They take' : old === 1 ? 'One takes' : `${old} take`} the place of what is there. You can undo it.</p>` : nothing}
        ${notesOf(source, plan, this.on.has('web') ? source.tab(plan).text : null).map((words) => html`<p class="fine"><fd-lamp state="hollow-amber" decorative></fd-lamp>${words}</p>`)}
        ${TARGETS.filter(({ id }) => this.on.has(id)).map(({ id, title }) => this.group(title, folders[id], files.filter(({ target }) => target === id), { there: same ? new Set() : there, sizes, move: () => this.elsewhere(id) }))}
        ${this.words.map((one) => this.word(one))}
        <section class="fd-section"><h3>What is left</h3><p class="fd-caption">These texts go into files that this page does not write. Copy them, or have a run put them where they belong.</p>
          <div class="keys"><button type="button" class="fd-key" ?disabled=${!same || studio.locked} data-tip=${same ? 'You see the goal before anything starts' : 'Put them into the project first'} @click=${this.wire}><fd-icon name="play" size="13"></fd-icon>Have a run do it</button></div></section>
      </div>`
  }

  group(title, folder, files, { there, sizes, move }) {
    const inside = (path) => (folder && folderOf(path).startsWith(`${folder}/`) ? folderOf(path).slice(folder.length + 1) : folderOf(path))
    return html`<section class="fd-section">
      <h3>${title}</h3>
      <p class="fd-line into"><fd-icon name="folder" size="13"></fd-icon><span class="fd-grow" title=${folder}>${folder || 'The project’s own folder'}</span><button type="button" class="more" ?disabled=${this.studio.locked} @click=${move}>Change</button></p>
      <ul class="made">${files.map(({ path, px, sizes: many, about }, i) => {
        const place = folderOf(path) === folder || (i && folderOf(path) === folderOf(files[i - 1].path)) ? null : inside(path)
        const content = sizes?.get(path)
        const size = content === undefined ? null : typeof content === 'string' ? new Blob([content]).size : content.byteLength
        return html`${place ? html`<li class="place-in"><span>${place}</span></li>` : nothing}<li title=${`${path}: ${about}`}><span>${path.slice(path.lastIndexOf('/') + 1)}</span><small>${[many ? many.join(', ') : px, size === null ? null : bytes(size)].filter(Boolean).join(' · ')}</small>${there.has(path) ? html`<fd-icon name="replace" size="12" data-tip="Takes the place of one that is there"></fd-icon>` : nothing}</li>`
      })}</ul>
    </section>`
  }

  word({ title, path, about, text }) {
    const { studio } = this
    return html`<section class="fd-section">
      <h3 title=${path ?? nothing}>${title}<span class="fd-spacer"></span><button type="button" class="more" @click=${() => studio.attempt(async () => (await studio.bridge.ui.copy({ text }), studio.say('Copied')))}>Copy</button></h3>
      <pre class="text" tabindex="0" aria-label=${title}>${text.trimEnd()}</pre>
      <p class="fd-caption">${path ? html`${path}. ` : nothing}${about}</p>
    </section>`
  }
}
