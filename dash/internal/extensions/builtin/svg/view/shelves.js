// shelves.js: the pane beside the gallery: all drawings, the results, the project's pictures, the folders that hold
// drawings, and what can draw.
import { html, nothing, render } from '../~kit/html.js'
import { moveTo } from './files.js'
import { CARRIED } from './gallery.js'

export class Shelves {
  // on: {files(list, folder), engine(id), pack(), menu(at, folder)}
  constructor(studio, el, on) {
    this.studio = studio
    this.el = el
    this.on = on
  }

  draw() {
    render(this.studio.loaded ? this.page() : nothing, this.el)
  }

  page() {
    const { studio } = this
    const { library, takes, shelf } = studio
    const folders = library.folders.toSorted((a, b) => (a.path < b.path ? -1 : 1))
    const fresh = takes.list.filter((take) => !studio.fileOf(take)).length
    return html`<div class="fd-pane-head"><h2>Drawings</h2></div>
      <div class="fd-scroll">
        <nav class="shelf" aria-label="What to see">
          ${this.line({ kind: 'all' }, 'layout-grid', 'All drawings', library.entries.length)}
          ${this.line({ kind: 'takes' }, 'sparkles', 'Results', fresh, { quiet: !takes.list.length })}
          ${library.pictures.length ? this.line({ kind: 'pictures' }, 'images', 'Pictures', library.pictures.length) : nothing}
        </nav>
        <section class="fd-section">
          <h3>Folders</h3>
          <nav class="shelf" aria-label="Folders">
            ${folders.map(({ path, n }) => this.line({ kind: 'folder', path }, shelf.kind === 'folder' && shelf.path === path ? 'folder-open' : 'folder', path, n))}
            ${folders.length ? nothing : html`<p class="fd-caption">New drawings go to ${studio.home || 'the project’s own folder'}.</p>`}
          </nav>
        </section>
        <section class="fd-section">
          <h3>Made of them</h3>
          <div class="shelf"><button type="button" class="entry" @click=${this.on.pack}><fd-icon name="app-window" size="14"></fd-icon><span>App icons<small>For a tab, a phone, the stores</small></span></button></div>
        </section>
        <section class="fd-section">
          <h3>Drawn by</h3>
          <div class="shelf">${this.engines()}</div>
        </section>
      </div>`
  }

  line(to, icon, title, n, { quiet = false } = {}) {
    const { studio } = this
    const { shelf } = studio
    const here = studio.place === 'gallery' && shelf.kind === to.kind && shelf.path === to.path
    const folder = to.kind === 'folder'
    const [above, name] = folder && title.includes('/') ? [title.slice(0, title.lastIndexOf('/')), title.slice(title.lastIndexOf('/') + 1)] : ['', title || 'The project’s own folder']
    const over = (event) => {
      if (!folder || studio.readOnly || !(event.dataTransfer.types.includes(CARRIED) || event.dataTransfer.types.includes('Files'))) return
      event.preventDefault()
      event.dataTransfer.dropEffect = event.dataTransfer.types.includes(CARRIED) ? 'move' : 'copy'
      event.currentTarget.dataset.into = ''
    }
    const out = (event) => delete event.currentTarget.dataset.into
    const drop = (event) => {
      event.preventDefault()
      event.stopPropagation()
      out(event)
      const carried = event.dataTransfer.getData(CARRIED)
      if (carried) studio.attempt(() => moveTo(studio, JSON.parse(carried), to.path))
      else this.on.files([...event.dataTransfer.files], to.path)
    }
    return html`<button
      type="button"
      class="entry"
      aria-current=${here}
      data-quiet=${quiet || nothing}
      title=${folder ? title || nothing : nothing}
      @click=${() => {
        studio.shelf = to
        studio.filter = null
        studio.find = ''
        studio.mark([])
        studio.go('gallery')
      }}
      @contextmenu=${(event) => folder && (event.preventDefault(), this.on.menu(event, to.path))}
      @dragover=${over}
      @dragleave=${out}
      @drop=${drop}
    >
      <fd-icon name=${icon} size="14"></fd-icon><span>${name}${above ? html`<small>${above}</small>` : nothing}</span><small class="n">${n || ''}</small>
    </button>`
  }

  engines() {
    const { studio } = this
    return studio.engines.list().map(
      ({ id, title, icon, state, lamp, busy }) => html`<button type="button" class="entry" aria-current=${studio.place === 'engines' && studio.engine === id} @click=${() => this.on.engine(id)}>
        <fd-icon name=${icon} size="14"></fd-icon><span>${title}<small>${state}</small></span>${busy === undefined ? html`<fd-lamp state=${lamp} decorative></fd-lamp>` : html`<fd-progress value=${busy} label=${state}></fd-progress>`}
      </button>`,
    )
  }
}
