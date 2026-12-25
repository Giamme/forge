// wall.js: the project's models: a line to say what the AI should build, starters, every model with its picture, and the
// other 3D files the project has.
import { html, live, nothing, render, repeat } from '../~kit/html.js'
import { baseOf, folderOf, stemOf, titleOf, wordsOf } from '../doc/library.js'
import { sized } from './files.js'

const IDEAS = ['A desk lamp that nods', 'A small robot that waves', 'A coffee cup with steam', 'A low-poly island with three palms', 'A chess knight in walnut', 'Our logo as a sign that turns']

export const NO_WEBGL = 'This browser has no WebGL. Turn its hardware acceleration on, or open forge in another one.'

const hasCtrl = (event) => event.ctrlKey || event.metaKey

// ago says how long since a time, in short words. A file's time is in milliseconds, as files.list gives it.
export function ago(time, now = Date.now()) {
  const gone = Math.max(0, now - time) / 1000
  const [n, word] = gone < 90 ? [0, ''] : gone < 5400 ? [gone / 60, 'min'] : gone < 129_600 ? [gone / 3600, 'h'] : gone < 3_888_000 ? [gone / 86_400, 'd'] : [gone / 2_592_000, 'mo']
  return n ? `${Math.round(n)} ${word} ago` : 'just now'
}

export class Wall {
  // on: { fresh(id), ask(words), open(model), file(entry), apart(path), menu(at, item), starters: [{ id, title, src }],
  // starter(id) }: apart opens one in a tab of its own, and the last is the scene of a starter.
  constructor(studio, el, thumbs, on) {
    this.studio = studio
    this.el = el
    this.thumbs = thumbs
    this.on = on
    this.words = ''
    this.stop = null // the model on which the keyboard comes in
    this.known = new Set() // the models that were marked when the wall was drawn last, or by the person's own hand
    this.lost = -1 // the place among the cards that the keyboard had, while it is on nothing since: none was left
    this.away = false // whether a model stood in its place when it was drawn last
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
    // Who presses somewhere, or goes to another page, takes it along.
    for (const type of ['pointerdown', 'blur']) addEventListener(type, () => (this.lost = -1), { capture: true })
  }

  draw() {
    const { studio } = this
    const { activeElement: active, body } = document
    const at = active === body ? this.lost : this.cards().indexOf(active)
    const shows = studio.place === 'wall' || !studio.doc
    const back = shows && this.away
    this.away = !shows
    render(shows ? this.page() : nothing, this.el)
    for (const card of this.el.querySelectorAll('[data-path]')) this.watch.observe(card)
    const { marked } = studio
    const { known } = this
    this.known = marked
    this.lost = -1
    // Who comes back from a model goes on at its card.
    if (back && document.hasFocus()) this.cards().find(({ dataset: { path } }) => marked.has(path))?.focus()
    if (at < 0) return
    // The keyboard stays among the cards. It goes beside one that is gone, and to one that was marked by something else
    // than a hand here: one with a new name, a copy, one that is back.
    const now = this.cards()
    const here = now.find((card) => card === document.activeElement)
    const led = marked.has(here?.dataset.path) ? null : now.find(({ dataset: { path } }) => marked.has(path) && !known.has(path))
    const to = led ?? (here ? null : now[Math.min(at, now.length - 1)])
    to?.focus()
    if (studio.place === 'wall' && document.activeElement === body) this.lost = at
  }

  cards() {
    return [...this.el.querySelectorAll('.cards [role="option"]')]
  }

  page() {
    const { studio } = this
    const { project, loaded, readOnly } = studio
    if (!project || project.missing) return nothing
    if (studio.tab) return studio.tab.page(!!studio.coming)
    if (!loaded) return html`<div class="wall"><div class="cards waiting" aria-label="Reading the project's models">${[1, 2, 3, 4].map(() => html`<i></i>`)}</div></div>`
    const { library } = studio
    const wanted = studio.find.toLowerCase().trim()
    const fits = (one) => !wanted || `${one.name} ${wordsOf(one.name)} ${one.path}`.toLowerCase().includes(wanted)
    const models = library.models.filter(fits)
    const files = library.others.filter(fits)
    const many = library.models.length + library.others.length
    const stop = [this.stop, ...studio.marked].find((path) => models.some((one) => one.path === path)) ?? models[0]?.path
    return html`<div class="wall" @mousedown=${(event) => event.button === 1 && event.preventDefault()} @auxclick=${(event) => event.button === 1 && this.apart(event)} @keydown=${(event) => event.key === 'Enter' && hasCtrl(event) && this.apart(event)} @pointerdown=${(event) => event.button === 0 && !event.target.closest('.card, button, input, textarea, fd-search') && studio.marked.size && studio.mark([])} @contextmenu=${(event) => this.menu(event)}>
      ${readOnly ? nothing : this.begin(!library.models.length)}
      ${many
        ? html`<header class="wall-head"><h2>Models</h2><small>${library.models.length || ''}</small><span class="fd-spacer"></span>${many > 6 || studio.find ? html`<fd-search placeholder="Find a model" .value=${live(studio.find)} @input=${({ detail }) => ((studio.find = detail.value), studio.draw())}></fd-search>` : nothing}</header>
            ${studio.stage.problem ? html`<p class="quiet">There are no pictures of them here. ${NO_WEBGL}</p>` : nothing}
            ${models.length ? html`<div class="cards" role="listbox" aria-multiselectable="true" aria-label="Models" tabindex="-1" @focusin=${(event) => this.stand(event.target.dataset.path)}>${repeat(models, (one) => one.path, (one) => this.model(one, one.path === stop))}</div>` : html`<p class="quiet">${studio.find ? `No model is called “${studio.find}”.` : 'None yet: the ones you make stand here.'}</p>`}
            ${files.length ? html`<header class="wall-head"><h2>3D files in the project</h2><small>${files.length}</small></header><div class="cards small" role="group" aria-label="3D files">${repeat(files.slice(0, 200), (one) => one.path, (one) => this.file(one))}</div>` : nothing}`
        : nothing}
      ${library.missing ? html`<p class="quiet">${library.missing}</p>` : nothing}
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
        <textarea class="fd-words" rows="1" aria-label="Say what to build" placeholder=${first ? 'A desk lamp that nods' : 'Say what to build'} .value=${live(this.words)} @input=${(event) => {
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
        ${this.on.starters.map(({ id, title, src }) => html`<button type="button" class="starter" data-starter=${id} @click=${() => this.on.fresh(id)}><i>${src ? html`<img src=${src} alt="" draggable="false" />` : studio.stage.problem ? html`<fd-icon name="box" size="20"></fd-icon>` : nothing}</i><span>${title}</span></button>`)}
        <button type="button" class="starter" @click=${() => this.on.fresh('file')}><i><fd-icon name="folder-input" size="20"></fd-icon></i><span>A file</span></button>
      </div>
    </section>`
  }

  // ---- a model, and a file

  look(one) {
    const got = this.seen.has(one.path) ? this.thumbs.of(one) : null
    return html`<span class="shot">${got?.wrong ? html`<i class="wrong-look" data-tip=${got.wrong}><fd-icon name="warning" size="18"></fd-icon></i>` : got?.src ? html`<img src=${got.src} alt="" draggable="false" />` : got?.none ? html`<i class="wrong-look"><fd-icon name="box" size="20"></fd-icon></i>` : html`<i class="waits"></i>`}${got?.left ? html`<span class="left" data-tip=${`Not all of it reads. ${got.left}`}><fd-icon name="warning" size="14"></fd-icon></span>` : nothing}${got?.clips ? html`<span class="moves" data-tip="It moves"><fd-icon name="play" size="10"></fd-icon></span>` : nothing}</span>`
  }

  // moving says which model that moves has its picture where an element of the page is: { at, key, read }, or null. at is
  // what holds the picture, key is another once the model has changed, and read answers its scene.
  moving(el) {
    const card = el?.closest('.card, .starter')
    if (!card) return null
    const { starter, path } = card.dataset
    if (starter) return { at: card.querySelector('i'), key: starter, read: () => this.on.starter(starter) }
    const one = this.studio.library?.model(path)
    if (!one || !this.thumbs.of(one)?.clips) return null
    return { at: card.querySelector('.shot'), key: `${path} ${one.modified}`, read: () => this.studio.library.scene(one) }
  }

  model(one, stop) {
    const { studio } = this
    const { theirs } = studio
    const got = this.seen.has(one.path) ? this.thumbs.of(one) : null
    const says = [got?.wrong ? 'does not read' : '', got?.left ? 'not all of it reads' : '', got?.count ? `${got.count} ${got.count === 1 ? 'object' : 'objects'}` : '', ago(one.modified)].filter(Boolean).join(', ')
    return html`<div class="card" id=${`card-${one.name}`} role="option" tabindex=${stop ? 0 : -1} data-path=${one.path} aria-selected=${studio.marked.has(one.path)} ?data-theirs=${theirs?.told?.path === one.path} @click=${(event) => this.press(event, one)} @dblclick=${() => this.on.open(one)} @keydown=${(event) => this.key(event, one)}>
      ${this.look(one)}<b>${wordsOf(one.name)}</b> <small>${says}</small>
    </div>`
  }

  file(one) {
    const comes = this.studio.coming === one.path
    const wrong = this.seen.has(one.path) && this.thumbs.of(one)?.wrong
    // A name that says nothing, as many downloads have, stands with that of its folder, and so does one that others have.
    const isClear = titleOf(one.path) === wordsOf(stemOf(one.path)) && !this.studio.library.others.some((other) => other !== one && other.name === one.name)
    const called = isClear || !one.path.includes('/') ? one.name : `${baseOf(folderOf(one.path))}/${one.name}`
    return html`<button type="button" class="card" data-path=${one.path} title=${one.path} aria-busy=${comes ? 'true' : nothing} @click=${(event) => (hasCtrl(event) ? this.apart(event) : this.on.file(one))}>${this.look(one)}<b>${called}</b> <small>${comes ? 'Opens in a moment' : wrong ? 'does not read' : sized(one.size)}</small></button>`
  }

  // ---- a person's hand

  // stand is where the keyboard is, and comes back to: the arrows go on from there.
  stand(path) {
    if (!path || path === this.stop) return
    this.stop = path
    this.draw()
  }

  mark(paths) {
    this.known = new Set(paths)
    this.studio.mark(paths)
  }

  press(event, one) {
    const { marked } = this.studio
    if (hasCtrl(event) || event.shiftKey) this.mark(marked.has(one.path) ? [...marked].filter((path) => path !== one.path) : [...marked, one.path])
    // A second press on the one that is marked opens it, as a double click does: nobody has to know which.
    else if (marked.size === 1 && marked.has(one.path) && event.detail === 1) this.on.open(one)
    else this.mark([one.path])
  }

  key(event, one) {
    const cards = this.cards()
    const at = cards.indexOf(event.currentTarget)
    const per = cards.filter((card) => card.offsetTop === cards[0].offsetTop).length
    const to = { ArrowLeft: at - 1, ArrowRight: at + 1, ArrowUp: at - per, ArrowDown: at + per, Home: 0, End: cards.length - 1 }[event.key]
    if (event.key === 'Enter' && !hasCtrl(event)) this.on.open(one)
    else if (event.key === ' ') this.mark(event.ctrlKey ? [...this.studio.marked, one.path] : [one.path])
    else if (to !== undefined && cards[to]) {
      cards[to].focus()
      this.mark(event.shiftKey ? [...this.studio.marked, cards[to].dataset.path] : [cards[to].dataset.path])
    } else return
    event.preventDefault()
    event.stopPropagation()
  }

  // apart gives what a press was on a tab of its own: the middle button and Ctrl Enter do, as on a link.
  apart(event) {
    const path = event.target.closest('[data-path]')?.dataset.path
    if (!path) return
    event.preventDefault()
    this.on.apart(path)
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
