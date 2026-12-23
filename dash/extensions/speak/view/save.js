// save.js: a sound for the project of what was written: where it goes, as what, and with captions or not.
import { html, nothing, render } from '../~kit/html.js'
import { fileName, folderOf, FOLDER } from '../doc/library.js'
import { people } from '../doc/cast.js'
import { canOgg } from '../sound/ogg.js'
import { bare, kindOf, placesOf } from '../sound/record.js'
import { bytes, clock, many } from './words.js'

const KINDS = [
  { value: 'ogg', title: 'Ogg', tip: 'Small, for the web and for videos' },
  { value: 'wav', title: 'WAV', tip: 'Large, to edit it further' },
]
const CAPTIONS = [
  { value: '', title: 'None' },
  { value: 'vtt', title: '.vtt' },
  { value: 'srt', title: '.srt' },
]
const RATE = { ogg: 6000, wav: 48_000 } // bytes a second, about

export class Save {
  constructor(studio) {
    this.studio = studio
    this.el = Object.assign(document.createElement('fd-popover'), { className: 'pop save-pop', role: 'dialog', ariaLabel: 'Save as a sound' })
    this.el.addEventListener('close', () => (this.what = null))
    document.body.append(this.el)
    canOgg().then((can) => (this.ogg = can))
  }

  // open asks how to save some lines: those of the open script, one of them, or what is written on the first page.
  open(anchor, { lines, title, file = null }) {
    const { sounds = [] } = this.studio.library ?? {}
    const home = this.studio.library?.folders[0] ?? FOLDER
    this.what = {
      lines,
      title,
      file,
      path: file?.to ? bare(file.to) : `${home ? `${home}/` : ''}${fileName(title)}`,
      kind: file?.to ? kindOf(file.to) : this.ogg ? 'ogg' : 'wav',
      each: !!file?.each,
      captions: file?.captions ?? '',
    }
    this.sounds = new Set(sounds.map(({ path }) => path))
    this.draw()
    this.el.open(anchor, { side: 'top', align: 'end' })
    this.el.querySelector('input').focus()
  }

  get path() {
    const { path, kind } = this.what
    return `${path.trim().replace(/\.(ogg|wav)$/i, '').replace(/^[./]+/, '')}.${kind}`
  }

  draw() {
    const { what, studio } = this
    if (!what) return
    const { path } = this
    const long = what.lines.reduce((sum, one, i) => sum + (studio.sounds.of(one)?.seconds || one.text.length / 14) + (i < what.lines.length - 1 ? one.pause : 0), 0)
    const several = what.lines.length > 1
    const places = what.each && several ? placesOf(what.lines, path) : [path]
    const set = (name) => ({ detail }) => {
      what[name] = detail.value
      this.draw()
    }
    render(
      html`<form @submit=${this.save}>
        <fd-field label="File"><input .value=${what.path} spellcheck="false" autocomplete="off" @input=${({ target }) => ((what.path = target.value), this.draw())}></fd-field>
        <div class="row"><span>Kind</span><fd-segmented label="Kind" .options=${this.ogg ? KINDS : KINDS.slice(1)} .value=${what.kind} @change=${set('kind')}></fd-segmented></div>
        ${several ? html`<div class="row"><span>Make</span><fd-segmented label="Make" .options=${[{ value: '', title: 'One file' }, { value: 'each', title: 'One for each line' }]} .value=${what.each ? 'each' : ''} @change=${({ detail }) => ((what.each = detail.value === 'each'), this.draw())}></fd-segmented></div>` : nothing}
        <div class="row"><span>Captions</span><fd-segmented label="Captions" .options=${CAPTIONS} .value=${what.captions} @change=${set('captions')}></fd-segmented></div>
        <p class="fd-caption">${places.length > 1 ? `${many(places.length, 'file')} in ${bare(path)}/` : `${folderOf(path) ? path : `${path}, in the project’s own folder`}`}, ${clock(long)}, about ${bytes(long * RATE[what.kind])}</p>
        <button type="submit" class="fd-key" data-variant="primary" ?disabled=${!bare(path).split('/').at(-1)}>Save</button>
      </form>`,
      this.el,
    )
  }

  save = (event) => {
    event.preventDefault()
    const { studio, what, path } = this
    this.el.close()
    studio.attempt(async () => {
      const each = what.each && what.lines.length > 1
      const places = each ? placesOf(what.lines, path) : [path]
      const there = places.filter((one) => this.sounds.has(one))
      // One that this script made before is made anew without a word.
      if (there.length && what.file?.to !== path) {
        const { confirmed } = await studio.bridge.ui.confirm({ title: there.length > 1 ? `Write over ${many(there.length, 'sound')}?` : `Write over ${there[0]}?`, text: 'What is there now is gone then.', confirm: 'Write over', danger: true })
        if (!confirmed) return
      }
      const file = { to: path, ...(each && { each: true }), ...(what.captions && { captions: what.captions }) }
      if (what.file && studio.doc && JSON.stringify(what.file) !== JSON.stringify(file)) studio.edit('Say where the sound goes', (script) => void (script.file = file))
      await studio.save(what.lines, { path, each, captions: what.captions || null, title: what.title, voices: studio.doc ? people(studio.doc.script).join(', ') : what.lines[0].who })
    })
  }
}
