// left.js: the pane at the left: what Imagine made, what a run changed, and the pictures of the project by folder.
import { html, nothing, render } from '../~kit/html.js'

export class Left {
  // went is told when somebody went to a place.
  constructor(studio, el, went) {
    Object.assign(this, { studio, el, went })
    this.shows = 12 // folders, until all are asked for
  }

  draw() {
    const { studio } = this
    render(studio.loaded ? this.pane() : nothing, this.el)
  }

  pane() {
    const { studio } = this
    const { library, files, project } = studio
    const { pictures } = library
    const starred = pictures.filter(({ picture }) => picture.star).length
    const kept = project ? pictures.filter(({ picture }) => picture.kept?.some((one) => one.project === project.id)).length : 0
    return html`<nav class="shelf" aria-label="Made here">
        ${this.entry({ place: 'made', icon: 'image', title: 'Made here', count: pictures.length })}
        ${this.entry({ place: 'starred', icon: 'star', title: 'Starred', count: starred })}
        ${project ? this.entry({ place: 'kept', icon: 'folder-check', title: `Kept in ${project.name}`, count: kept }) : nothing}
      </nav>
      ${files ? this.project(files) : nothing}`
  }

  project(files) {
    const { studio } = this
    const { folders } = files
    const heavy = studio.heavies.length
    const some = folders.length > this.shows + 2 ? folders.slice(0, this.shows) : folders
    return html`<div class="fd-pane-head"><h2 id="project-title">${studio.project.name}</h2></div>
      <nav class="shelf fd-scroll" aria-labelledby="project-title">
        ${studio.changed ? this.entry({ place: 'run', icon: 'route', title: 'Changed by a run', count: studio.changed.list?.length }) : nothing}
        ${this.entry({ place: 'files', icon: 'images', title: 'All pictures', count: files.files.length })}
        ${heavy ? this.entry({ place: 'files', heavy: true, icon: 'weight', title: 'Heavy', count: heavy }) : nothing}
        ${some.map(({ path, count }) => this.entry({ place: 'files', folder: path, icon: 'folder', title: path || 'The project’s own folder', count, path: true }))}
        ${some.length < folders.length ? html`<button type="button" class="entry" @click=${() => ((this.shows = Infinity), this.draw())}><fd-icon name="chevron-down" size="16"></fd-icon><b>${folders.length - some.length} more folders</b></button>` : nothing}
        ${files.files.length ? nothing : html`<p class="fd-caption">${files.late ? '' : 'It has no pictures yet. '}What you keep goes to <code>${files.goes}</code>.</p>`}
        ${files.missing ? html`<p class="fd-caption">${files.missing}</p>` : nothing}
      </nav>`
  }

  entry({ place, folder = null, heavy = false, icon, title, count, path = false }) {
    const { studio } = this
    const on = studio.place === place && studio.folder === folder && studio.heavy === heavy
    return html`<button type="button" class="entry" title=${path ? title : nothing} aria-current=${on ? 'page' : 'false'} @click=${() => (studio.go(place, { folder, heavy }), this.went())}>
      <fd-icon name=${icon} size="16"></fd-icon>${path ? pathWords(title) : html`<b>${title}</b>`}<small>${count || ''}</small>
    </button>`
  }
}

// pathWords shows a folder's own name whole, which tells it from the others: what is before it gives way first.
function pathWords(path) {
  const at = Math.max(0, path.lastIndexOf('/'))
  return html`<b data-path><i>${path.slice(0, at)}</i><span>${path.slice(at)}</span></b>`
}
