// facts.js: the pane at the right while one picture is open: the words that made it and what else is known of it, and the
// file that it becomes in the project; for a picture of the project, what it weighs and how it gets lighter; and for one
// that a run changed, how it was and how it is.
import { html, nothing, render } from '../~kit/html.js'
import { fileName } from '../library/names.js'
import { folderOf, kindOf, nameOf, WRITTEN } from '../pictures/project.js'
import { shapeOf } from '../pictures/shapes.js'
import { SAYS, standsOf, table } from './changed.js'
import { back, keep, lighten } from './files.js'
import { Making } from './making.js'
import { canLighten } from './wall.js'
import { bytes, dayOf, lasts, pixels, timeOf } from './words.js'

const OTHER = '\u0000' // the entry that asks for another folder

export class Facts {
  constructor(studio, el, on) {
    Object.assign(this, { studio, el, on })
    this.key = null // of the picture that it is about
    this.name = '' // of the file that it becomes
  }

  draw() {
    const { studio } = this
    const item = studio.item(studio.one)
    if (this.key !== (item?.key ?? null) || (item?.width && !studio.making)) this.about(item)
    if (studio.making) studio.making.items = [item] // as it is known now
    render(!item ? nothing : item.change ? this.ofChange(item) : item.file ? this.ofFile(item) : this.ofDrawing(item), this.el)
  }

  // about begins with another picture: the file that would be made of it is worked out from here on.
  about(item) {
    const { studio } = this
    studio.making?.close()
    this.key = item?.key ?? null
    studio.making = null
    if (!item) return
    const changed = () => studio.making?.items[0].key === this.key && studio.draw()
    if (item.drawing && studio.files) {
      this.name = fileName(item.drawing.words)
      studio.making = new Making(studio, [item], { changed })
    } else if (item.width && canLighten(item)) {
      studio.making = new Making(studio, [item], { how: { width: item.width > 1600 ? 1600 : null, quality: 0.8 }, changed })
      studio.making.goal = 'lighter'
    }
  }

  tool(icon, title, run, { on = null, off = this.studio.locked } = {}) {
    return html`<button type="button" class="fd-tool" aria-label=${title} data-tip=${title} aria-pressed=${on === null ? nothing : String(on)} ?disabled=${off} @click=${run}><fd-icon name=${icon} size="16"></fd-icon></button>`
  }

  // ---- a picture that was drawn here

  ofDrawing(item) {
    const { studio } = this
    const { drawing, picture } = item
    const shape = shapeOf(drawing)
    const known = [
      ['Look', drawing.look],
      ['Size', `${pixels(drawing)}${shape ? `, ${shape.title.toLowerCase()}` : ''}`],
      ['Seed', html`<button type="button" class="link" data-tip="Draw with this seed again: where the words change little, the picture does" @click=${() => studio.use(item, { same: true })}>${picture.seed}</button>`],
      ['Drawn by', drawing.model],
      ['Made', `${dayOf(drawing.at)}, ${timeOf(drawing.at)}`],
      ['Took', drawing.took ? lasts(drawing.took) : null],
      ['For', drawing.by && drawing.by !== 'You' ? drawing.by : null],
    ].filter(([, value]) => value)
    return html`<div class="fd-pane-head"><h2>Picture</h2>
        ${this.tool('star', picture.star ? 'Take the star away' : 'Star it', () => studio.star([item]), { on: !!picture.star })}
        ${this.tool('copy', 'Copy the picture', () => this.on.copy(item), { off: false })}
        ${this.tool('download', 'Save it on this computer', () => this.on.save(item), { off: false })}
        ${this.tool('trash', 'Delete it', () => studio.remove([item]))}
      </div>
      <div class="fd-scroll">
        <section class="fd-section words">
          <p class="said">${drawing.words}</p>
          <div class="pair"><button type="button" class="fd-key" ?disabled=${studio.locked} @click=${() => this.on.use(item)}>Change the words</button><button type="button" class="fd-key" ?disabled=${studio.locked || !studio.engine} @click=${() => studio.attempt(() => studio.again(item))}><fd-icon name="rotate-cw" size="14"></fd-icon>Again</button></div>
        </section>
        <section class="fd-section"><dl>${known.map(([name, value]) => html`<dt>${name}</dt><dd>${value}</dd>`)}</dl></section>
        ${studio.files ? this.keeps(item) : nothing}
      </div>`
  }

  keeps(item) {
    const { studio, name } = this
    const { files, making, project } = studio
    const there = (item.picture.kept ?? []).filter((one) => one.project === project.id && files.has(one.path))
    const folders = [...new Set([files.goes, ...files.folders.map(({ path }) => path)])]
    return html`<section class="fd-section">
      <h3>Keep in ${project.name}</h3>
      <form class="keep" @submit=${(event) => (event.preventDefault(), this.keep(item))}>
        <div class="props">
          <span>Folder</span><fd-select label="Folder" .options=${[...folders.map((value) => ({ value, title: value || 'The project’s own' })), { value: OTHER, title: 'Another folder…' }]} .value=${files.goes} @change=${({ detail }) => this.folder(detail.value)}></fd-select>
          <span>Name</span><input class="fd-input" data-size="small" aria-label="Name" .value=${name} spellcheck="false" autocomplete="off" @input=${({ target }) => (this.name = target.value)}>
        </div>
        ${making?.fields({ part: true })}
        ${making?.says()}
        <button type="submit" class="fd-key" data-variant="primary" ?disabled=${studio.locked || this.busy}>${this.busy ? 'Writes…' : 'Keep it'}</button>
      </form>
      ${there.length ? html`<ul class="kept">${there.map(({ path }) => this.place(path, item))}</ul>` : nothing}
    </section>`
  }

  // place is a file that the picture became, with what goes into a page of the project.
  place(path, item) {
    const { studio } = this
    return html`<li><fd-icon name="folder-check" size="14"></fd-icon><button type="button" class="link" title=${path} @click=${() => studio.open(path)}><b>${nameOf(path)}</b></button>
      <button type="button" class="fd-tool" aria-label=${`More for ${nameOf(path)}`} data-tip="Copy, or have a run put it in a page" @click=${(event) => this.on.placed(event, path, item)}><fd-icon name="ellipsis" size="16"></fd-icon></button></li>`
  }

  folder(value) {
    const { studio } = this
    studio.attempt(async () => {
      if (value !== OTHER) await studio.files.puts(value)
      else {
        const { value: said } = await studio.bridge.ui.prompt({ title: 'Another folder for pictures', label: 'Folder', value: studio.files.goes, confirm: 'Use it' })
        if (said?.trim()) await studio.files.puts(said.trim().replace(/^[./]+|\/+$/g, ''))
      }
      studio.draw()
    })
  }

  keep(item) {
    const { studio } = this
    return this.work(() => keep(studio, studio.making, { names: [this.name.trim() || fileName(item.drawing.words)] }))
  }

  // ---- a picture of the project

  ofFile(item) {
    const { studio } = this
    const { file } = item
    const { making } = studio
    const { before, after, there } = making?.sum ?? {}
    return html`<div class="fd-pane-head"><h2 title=${file.path}>${file.name}</h2>
        ${this.tool('pencil', 'Rename', () => this.rename(file))}
        ${this.tool('copy', 'Copy the picture', () => this.on.copy(item), { off: false })}
        ${this.tool('trash', 'Delete it', () => studio.remove([item]))}
      </div>
      <div class="fd-scroll">
        <section class="fd-section words"><dl>
          <dt>Folder</dt><dd class="path" title=${folderOf(file.path)}>${folderOf(file.path) || 'The project’s own'}</dd>
          <dt>Size</dt><dd>${pixels(file)}</dd>
          <dt>Weight</dt><dd>${bytes(file.size)}</dd>
          <dt>Changed</dt><dd>${dayOf(file.modified)}, ${timeOf(file.modified)}</dd>
        </dl>
        <button type="button" class="fd-key" @click=${(event) => this.on.placed(event, file.path, item)}>Use it in a page<fd-icon name="chevron-down" size="14"></fd-icon></button></section>
        ${making
          ? html`<section class="fd-section">
              <h3>Make it lighter</h3>
              ${making.fields()}
              ${making.says({ instead: true })}
              <div class="pair"><button type="button" class="fd-key" ?disabled=${studio.locked || this.busy || !there} @click=${() => this.lighter(false)}>Write it beside</button><button type="button" class="fd-key" data-variant="primary" ?disabled=${studio.locked || this.busy || !there || after >= before} @click=${() => this.lighter(true)}>Replace</button></div>
            </section>`
          : nothing}
      </div>`
  }

  // ---- a picture that a run changed

  ofChange(item) {
    const { studio } = this
    const { change: one } = item
    return html`<div class="fd-pane-head"><h2 title=${one.path}>${item.title}</h2>
        ${this.tool('copy', 'Copy the picture', () => this.on.copy(item), { off: !item.src })}
      </div>
      <div class="fd-scroll">
        <section class="fd-section words">${table(studio.changed, one)}</section>
        <section class="fd-section words">${this.does(one)}</section>
      </div>`
  }

  // does is what a person can do with it here, by how the project's own file stands to the run's.
  does(one) {
    const { studio } = this
    const stands = standsOf(studio, one)
    const { path, how } = one
    const same = stands === 'after' && how !== 'gone'
    const open = html`<button type="button" class="fd-key" data-variant=${same ? 'primary' : nothing} @click=${() => studio.open(path)}>${same ? 'Open' : 'Open yours'}</button>`
    const again = (title) => (WRITTEN.includes(kindOf(one.was)) ? html`<button type="button" class="fd-key" ?disabled=${studio.locked || this.busy || !one.before?.small} @click=${() => this.work(() => back(studio, one))}>${title}</button>` : nothing)
    const says = (words) => html`<p class="fd-caption">${words}</p>`
    if (how === 'gone') return stands === 'none' ? again('Bring it back') : html`<div class="pair">${open}</div>${says(SAYS.gone)}`
    if (stands === 'none') return says(SAYS.none)
    return html`<div class="pair">${open}${stands === 'after' && how === 'changed' && one.was === path ? again('Put the old one back') : nothing}</div>${stands === 'after' ? nothing : says(SAYS[stands])}`
  }

  rename(file) {
    const { studio } = this
    studio.attempt(async () => {
      studio.must()
      const { value } = await studio.bridge.ui.prompt({ title: `Rename ${file.name}`, label: 'Name', value: file.name, confirm: 'Rename' })
      const name = value?.trim()
      if (!name || name === file.name) return
      const to = `${file.folder ? `${file.folder}/` : ''}${name.includes('.') ? name : `${name}.${file.kind}`}`
      await studio.files.rename(file.path, to, { by: 'You' })
      await studio.reload(false)
      studio.open(to)
    })
  }

  lighter(replace) {
    const { studio } = this
    return this.work(async () => {
      const [path] = await lighten(studio, studio.making, { replace })
      studio.open(path)
    })
  }

  async work(run) {
    this.busy = true
    this.studio.draw()
    await this.studio.attempt(async () => {
      this.studio.must()
      await run()
    })
    this.busy = false
    this.studio.draw()
  }
}
