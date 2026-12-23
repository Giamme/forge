// wall.js: the project's models: a line to say what the AI should build, starters, every model with its picture, and the
// other 3D files the project has.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { wordsOf } from '../doc/library.js'
import { sized } from './files.js'

const IDEAS = ['A desk lamp that nods', 'A small robot that waves', 'A coffee cup with steam', 'A low-poly island with three palms', 'A chess knight in walnut', 'Our logo as a sign that turns']

// ago says how long since a time, in short words.
export function ago(seconds, now = Date.now() / 1000) {
  const gone = Math.max(0, now - seconds)
  const [n, word] = gone < 90 ? [0, ''] : gone < 5400 ? [gone / 60, 'min'] : gone < 129_600 ? [gone / 3600, 'h'] : gone < 3_888_000 ? [gone / 86_400, 'd'] : [gone / 2_592_000, 'mo']
  return n ? `${Math.round(n)} ${word} ago` : 'just now'
}

export class Wall {
  // on: { fresh(id), ask(words), open(model), file(entry), menu(at, item), starters: [{ id, title, src }] }
  constructor(studio, el, thumbs, on) {
    this.studio = studio
    this.el = el
    this.thumbs = thumbs
    this.on = on
    this.words = ''
    // Only what is near the window gets its picture.
    this.seen = new Set()
    this.watch = new IntersectionObserver((entries) => {
      let more = false
      for (const { target, isIntersecting } of entries) {
        if (!isIntersecting || this.seen.has(target.dataset.path)) continue
        this.seen.add(target.dataset.path)
        more = true
      }
      if (more) studio.draw()
    }, { root: el, rootMargin: '300px' })
  }

  draw() {
    const { studio } = this
    render(studio.place === 'wall' || !studio.doc ? this.page() : nothing, this.el)
    for (const card of this.el.querySelectorAll('[data-path]')) this.watch.observe(card)
  }

  page() {
    const { studio } = this
    const { project, loaded, readOnly } = studio
    if (project === undefined) return nothing
    if (!project) return html`<fd-empty heading="Pick a project" description="Its models show here."></fd-empty>`
    if (project.missing) return html`<fd-empty heading="Its folder is not there" description=${`${project.root} cannot be found. Mend its folder in Projects.`}></fd-empty>`
    if (!loaded) return html`<div class="wall"><div class="cards waiting" aria-label="Reading the project's models">${[1, 2, 3, 4].map(() => html`<i></i>`)}</div></div>`
    const { library } = studio
    const wanted = studio.find.toLowerCase().trim()
    const fits = (one) => !wanted || `${one.name} ${wordsOf(one.name)} ${one.path}`.toLowerCase().includes(wanted)
    const models = library.models.filter(fits)
    const files = library.others.filter(fits)
    const many = library.models.length + library.others.length
    return html`<div class="wall" @pointerdown=${(event) => event.button === 0 && !event.target.closest('button, input, textarea, fd-search') && studio.marked.size && studio.mark([])} @contextmenu=${(event) => this.menu(event)}>
      ${readOnly ? nothing : this.begin(!library.models.length)}
      ${many
        ? html`<header class="wall-head"><h2>Models</h2><small>${library.models.length || ''}</small><span class="fd-spacer"></span>${many > 6 || studio.find ? html`<fd-search placeholder="Find a model" .value=${live(studio.find)} @input=${({ detail }) => ((studio.find = detail.value), studio.draw())}></fd-search>` : nothing}</header>
            ${models.length ? html`<div class="cards" role="listbox" aria-multiselectable="true" aria-label="Models" tabindex="-1">${repeat(models, (one) => one.path, (one) => this.model(one))}</div>` : html`<p class="quiet">${studio.find ? `No model is called “${studio.find}”.` : 'None yet: the ones you make stand here.'}</p>`}
            ${files.length ? html`<header class="wall-head"><h2>3D files in the project</h2><small>${files.length}</small></header><div class="cards small" role="group" aria-label="3D files">${repeat(files.slice(0, 200), (one) => one.path, (one) => this.file(one))}</div>` : nothing}`
        : nothing}
    </div>`
  }

  // begin is what makes a new one: words for the AI, or a starter.
  begin(first) {
    const { studio } = this
    const send = () => {
      const words = this.words.trim()
      if (!words) return this.el.querySelector('.ask textarea')?.focus()
      this.words = ''
      studio.draw()
      return this.on.ask(words)
    }
    return html`<section class="begin" ?data-first=${first}>
      ${first ? html`<h1>What should it be?</h1>` : nothing}
      <div class="ask">
        <textarea rows="1" aria-label="Say what to build" placeholder=${first ? 'A desk lamp that nods' : 'Say what to build'} .value=${live(this.words)} @input=${(event) => {
          this.words = event.target.value
          studio.draw()
        }} @keydown=${(event) => {
          if (event.key !== 'Enter' || event.shiftKey || event.isComposing) return
          event.preventDefault()
          send()
        }}></textarea>
        <button type="button" class="fd-key" data-variant=${this.words.trim() ? 'primary' : nothing} ?disabled=${!this.words.trim()} @click=${send}><fd-icon name="sparkles" size="14"></fd-icon>Build it</button>
      </div>
      ${first && !this.words ? html`<div class="ideas">${IDEAS.slice(1, 5).map((idea) => html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => ((this.words = idea), studio.draw(), this.el.querySelector('.ask textarea').focus())}>${idea}</button>`)}</div>` : nothing}
      <div class="starters" role="group" aria-label="Start from">
        <button type="button" class="starter" @click=${() => this.on.fresh('empty')}><i><fd-icon name="plus" size="20"></fd-icon></i><span>Empty</span></button>
        ${this.on.starters.map(({ id, title, src }) => html`<button type="button" class="starter" @click=${() => this.on.fresh(id)}><i>${src ? html`<img src=${src} alt="" draggable="false" />` : nothing}</i><span>${title}</span></button>`)}
        <button type="button" class="starter" @click=${() => this.on.fresh('file')}><i><fd-icon name="folder-input" size="20"></fd-icon></i><span>A file</span></button>
      </div>
    </section>`
  }

  // ---- a model, and a file

  look(one) {
    const got = this.seen.has(one.path) ? this.thumbs.of(one) : null
    return html`<span class="shot">${got?.src ? html`<img src=${got.src} alt="" draggable="false" />` : got?.wrong ? html`<i class="wrong-look" data-tip=${got.wrong}><fd-icon name="warning" size="18"></fd-icon></i>` : html`<i class="waits"></i>`}${got?.left ? html`<span class="left" data-tip=${`Not all of it reads. ${got.left}`}><fd-icon name="warning" size="14"></fd-icon></span>` : nothing}${got?.clips ? html`<span class="moves" data-tip="It moves"><fd-icon name="play" size="10"></fd-icon></span>` : nothing}</span>`
  }

  model(one) {
    const { studio } = this
    const { theirs } = studio
    const got = this.seen.has(one.path) ? this.thumbs.of(one) : null
    const says = [got?.wrong ? 'does not read' : '', got?.left ? 'not all of it reads' : '', got?.count ? `${got.count} ${got.count === 1 ? 'object' : 'objects'}` : '', ago(one.modified)].filter(Boolean).join(', ')
    return html`<div class="card" id=${`card-${one.name}`} role="option" tabindex="0" data-path=${one.path} aria-selected=${studio.marked.has(one.path)} ?data-theirs=${theirs?.told?.path === one.path} aria-label=${`${wordsOf(one.name)}, ${says}`} @click=${(event) => this.press(event, one)} @dblclick=${() => this.on.open(one)} @keydown=${(event) => this.key(event, one)}>
      ${this.look(one)}<b>${wordsOf(one.name)}</b><small>${says}</small>
    </div>`
  }

  file(one) {
    return html`<button type="button" class="card" data-path=${one.path} title=${one.path} @click=${() => this.on.file(one)}>${this.look(one)}<b>${one.name}</b><small>${sized(one.size)}</small></button>`
  }

  // ---- a person's hand

  press(event, one) {
    const { studio } = this
    const { marked } = studio
    if (event.ctrlKey || event.metaKey || event.shiftKey) studio.mark(marked.has(one.path) ? [...marked].filter((path) => path !== one.path) : [...marked, one.path])
    // A second press on the one that is marked opens it, as a double click does: nobody has to know which.
    else if (marked.size === 1 && marked.has(one.path) && event.detail === 1) this.on.open(one)
    else studio.mark([one.path])
  }

  key(event, one) {
    const cards = [...this.el.querySelectorAll('.cards [role="option"]')]
    const at = cards.indexOf(event.currentTarget)
    const per = cards.filter((card) => card.offsetTop === cards[0].offsetTop).length
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, ArrowUp: at - per, ArrowDown: at + per, Home: 0, End: cards.length - 1 }[event.key]
    if (event.key === 'Enter') this.on.open(one)
    else if (event.key === ' ') this.studio.mark(event.ctrlKey ? [...this.studio.marked, one.path] : [one.path])
    else if (to !== undefined && cards[to]) {
      cards[to].focus()
      this.studio.mark(event.shiftKey ? [...this.studio.marked, cards[to].dataset.path] : [cards[to].dataset.path])
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  menu(event) {
    if (event.target.closest('textarea, input')) return
    event.preventDefault()
    const { studio } = this
    const path = event.target.closest('[data-path]')?.dataset.path
    const model = path && studio.library.model(path)
    if (model && !studio.marked.has(path)) studio.mark([path])
    this.on.menu(event, model ?? (path ? studio.library.file(path) : null))
  }
}
