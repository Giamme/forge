// parts.js: the project as a list: what the map shows, for those who would rather read it or use the keyboard, and the
// place to look for something.
import { html, nothing, render } from '../~kit/html.js'
import { labelOf } from '../map/names.js'
import { search } from '../map/find.js'
import { pictureOf } from './pictures.js'
import { number, plural } from './words.js'

export class Parts {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.opened = new Set()
    this.told = null
  }

  // fresh is for another project: all is closed.
  fresh() {
    this.opened = new Set()
    this.told = null
    this.studio.find = ''
  }

  draw() {
    const { studio } = this
    const { atlas, picked, find } = studio
    if (!atlas) return render(nothing, this.el)
    const now = picked.join('\n')
    const moved = this.told !== now
    if (moved) {
      this.told = now
      for (const id of picked) this.reveal(id)
    }
    render(
      html`<div class="find"><fd-search placeholder="Find a part or a name" data-keys="/" .value=${find} @input=${({ detail }) => this.look(detail.value)} @change=${() => this.first()} @keydown=${(event) => this.down(event)}></fd-search></div>
        ${find.trim()
          ? this.found()
          : html`<fd-tree
              label="Parts of the project"
              .rows=${this.rows()}
              .selected=${picked}
              .hovered=${studio.over}
              @select=${({ detail }) => studio.pick([detail.id], { add: detail.add, show: true })}
              @toggle=${({ detail }) => this.toggle(detail)}
              @hover=${({ detail }) => studio.point(detail.id)}
              @open=${({ detail }) => studio.go(detail.id)}
              @menu=${({ detail }) => studio.menu({ part: detail.id }, detail)}
            ></fd-tree>`}`,
      this.el,
    )
    if (moved && picked.length && !find) this.tree?.show(picked.at(-1))
    return undefined
  }
  get tree() {
    return this.el.querySelector('fd-tree')
  }
  // mark shows in the list which part the pointer is on, on the map.
  mark(id) {
    this.studio.over = id
    const { tree } = this
    if (tree) tree.hovered = id
  }

  rows() {
    const { atlas, history, film } = this.studio
    const compare = film.on ? null : this.studio.compare
    const out = []
    const add = (id, depth) => {
      const part = atlas.get(id)
      const open = part.parts.length ? this.opened.has(id) : part.kind === 'file' ? false : undefined
      out.push({ id, depth, title: labelOf(atlas, id), icon: pictureOf(atlas, id), note: noteOf(part, { compare, history }), tone: compare ? part.was || 'same' : film.on && /new|gone/.test(part.was) ? part.was : undefined, open })
      if (open) part.parts.forEach((child) => add(child, depth + 1))
    }
    atlas.root.parts.forEach((id) => add(id, 0))
    return out
  }

  toggle({ id, all }) {
    const { studio } = this
    const { atlas } = studio
    const file = atlas.get(id).kind === 'file'
    const open = file && !atlas.opens(id) ? true : !this.opened.has(id)
    if (file && open && !atlas.opens(id)) studio.attempt(() => studio.enter([id], { by: id }))
    for (const one of [id, ...(all ? atlas.within(id) : [])]) if (open) this.opened.add(one)
    else this.opened.delete(one)
    this.studio.draw()
  }
  reveal(id) {
    for (const over of this.studio.atlas.chain(id).slice(1, -1)) this.opened.add(over)
  }

  // ---- finding

  look(find) {
    this.studio.find = find
    this.studio.draw()
  }
  focus() {
    this.el.querySelector('fd-search input')?.select()
  }
  // hits are the keys of what is found. The last letters may not be drawn yet, and a quick hand would come to a key that
  // is gone the next moment.
  get hits() {
    if (this.studio.asked) this.studio.now()
    return [...this.el.querySelectorAll('.hit')]
  }
  first() {
    this.hits[0]?.click()
  }
  // down goes from the field into the list, and through it.
  down(event) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step) return
    const keys = this.hits
    if (!keys.length) return
    event.preventDefault()
    const at = keys.indexOf(document.activeElement) + step
    if (at < 0) this.focus()
    else keys[Math.min(at, keys.length - 1)].focus()
  }

  found() {
    const { studio } = this
    const { atlas } = studio
    const { parts, names, more } = search(atlas, studio.find)
    if (!parts.length && !names.length) return html`<fd-empty heading="Nothing is called that" description=${studio.view.tests ? '' : 'Tests are left out: the map can show them too.'}></fd-empty>`
    return html`<div class="fd-scroll hits" @keydown=${(event) => this.down(event)}>
      ${parts.length ? html`<h3>Parts</h3>` : nothing}
      ${parts.map(
        (one) => html`<button type="button" class="hit" ?data-on=${studio.picked.includes(one.id)} title=${one.id} @click=${() => studio.pick([one.id], { show: true })} @pointerenter=${() => studio.point(one.id)} @pointerleave=${() => studio.point(null)}>
          <fd-icon name=${pictureOf(atlas, one.id)} size="14"></fd-icon><span>${one.title}</span><small>${one.note}</small>
        </button>`,
      )}
      ${names.length ? html`<h3>In the files</h3>` : nothing}
      ${names.map(
        (one) => html`<button type="button" class="hit" title=${`${one.path}:${one.line}`} @click=${() => studio.attempt(() => studio.into(one.path, { line: one.line }))} @pointerenter=${() => studio.point(one.path)} @pointerleave=${() => studio.point(null)}>
          <fd-icon name=${one.icon} size="14"></fd-icon><span>${one.title}</span><small data-whole>${one.path.split('/').pop()}:${one.line}</small>
        </button>`,
      )}
      ${more ? html`<p class="fd-caption">These fit best. More letters find the rest.</p>` : nothing}
    </div>`
  }
}

// noteOf is the small word at the end of a row: what changed in a part, or how large it is.
function noteOf(part, { compare }) {
  if (compare) {
    if (part.was === 'new' || part.was === 'gone') return part.was
    if (!part.changed) return ''
    return part.kind === 'folder' ? number(part.changed) : part.moved ? 'moved' : 'changed'
  }
  if (part.outside) return part.parts.length ? number(part.parts.length) : ''
  return part.kind === 'folder' ? number(part.files) : ''
}
export const sizeOf = (part) => `${plural(part.files, 'file')}, ${plural(part.lines, 'line')}`
