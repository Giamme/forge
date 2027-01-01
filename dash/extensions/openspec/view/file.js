// file.js: a file of the change that is open, as it is on the disk, beside the page (with-page.js). While somebody changes it by
// hand, it shows what each letter makes of it: lines that come, lines that go, and the words that are others.
import { html, nothing } from '../~kit/html.js'
import { rowsIn } from '../read/rows.js'
import { differences } from '../read/words.js'
import { icon, tool, wait } from './bits.js'
import { nothingIn, WithPage } from './with-page.js'

const ABOVE = 2 // lines that show over what somebody looks at

export class FileBeside extends WithPage {
  constructor({ forge, draw }) {
    super({ forge, topic: 'file', draw })
    this.rows = []
    this.holds = null // brings the line into sight again that somebody is to see
    addEventListener('resize', () => this.holds?.())
    for (const by of ['wheel', 'pointerdown', 'keydown']) addEventListener(by, () => (this.holds = null), { capture: true, passive: true })
  }

  hears(data) {
    const was = this.told
    this.told = data
    const isOther = data.path !== was?.path || data.change?.name !== was?.change?.name
    const before = isOther ? null : this.rows
    this.rows = typeof data.text === 'string' ? rowsIn(data.text, data.was) : []
    this.draw(() => this.follow(data, was, before))
  }
  // follow keeps in sight what somebody writes: the lines of the requirement once they begin, and then the line in which they are.
  follow({ own }, was, before) {
    const file = document.getElementById('file')
    if (!file) return
    if (!before) {
      file.scrollTop = 0
      this.holds = null
    }
    if (own && (!before || !was?.own)) return this.show(this.rows.findIndex(({ n }) => n === own[0]) - ABOVE, 'start')
    const at = before ? this.rows.findIndex(({ text, was: old }, i) => text !== before[i]?.text || old !== before[i]?.was) : -1
    if (at >= 0) this.show(at, 'nearest')
  }
  // show brings a line into sight. It stays there until somebody moves in the file: the panel gets another width as it opens,
  // and the lines break elsewhere then.
  show(i, block) {
    this.holds = () => document.getElementById('file')?.children[Math.max(0, i)]?.scrollIntoView({ block })
    this.holds()
  }

  menu({ currentTarget }) {
    const { path, paths } = this.told
    this.forge.menu(currentTarget, paths.map((one) => ({ title: one, checked: one === path, run: () => this.tell('pick', { path: one }) })))
  }
  copy = (text, title) => this.forge.ui.copy({ text }).then(() => this.forge.ui.toast({ title, lamp: 'green' })).catch((error) => this.fail(error.message, 'It was not copied'))

  // ---- drawn

  shows() {
    const { told, rows } = this
    if (told === null) return html`<div class="nothing">${wait([70, 90, 50])}</div>`
    if (!told) return this.noPage('The files of a change show here, beside the OpenSpec page.')
    if (!told.change) return nothingIn('A change is a folder of plain files. Open one to see them here as they are.')
    const { path, paths, text, own, was, change } = told
    if (!path) return nothingIn('Nothing is written in its folder yet.')
    return html`<h1 class="aloud">A file of ${change.title}</h1>
      <header class="bar">
        ${paths.length > 1 ? html`<button type="button" class="path" aria-haspopup="menu" data-tip="Another file of the change" @click=${(event) => this.menu(event)}><span>${path}</span>${icon('chevrons-up-down', 12)}</button>` : html`<span class="path"><span>${path}</span></span>`}
        ${text ? tool('copy', 'Copy all of it', () => this.copy(text, 'Copied'), { size: 14 }) : nothing}
      </header>
      ${text === null ? nothingIn('It is too long to show here.') : html`<div id="file" class="file" tabindex="0" role="region" aria-label=${path} data-held=${was !== undefined || nothing}>${rows.map((row) => line(row, own))}</div>`}
      <footer><p>${says(told)}</p></footer>`
  }
}

// says is what one should know of it.
function says({ text, was }) {
  if (was !== undefined && !text) return 'Saving takes this file away: nothing is left in it.'
  if (was === '') return 'This is how the file will be. It is there once you save.'
  if (was !== undefined) return 'This is how the file will be. Nothing of it is written before you save.'
  return 'This is the file itself. Your editor, your agents and OpenSpec read the same.'
}

// line is a row of it (read/rows.js). own are the first and the last line of the requirement that somebody changes: the others
// step back.
function line({ text, was, n, head }, own) {
  const is = text === null ? 'went' : was === null ? 'came' : was !== undefined && was !== text ? 'other' : null
  const isAside = own && !is && (n < own[0] || n > own[1])
  const words = is === 'went' ? html`<del>${was}</del>` : is === 'came' ? html`<ins>${text}</ins>` : is === 'other' ? differences(was, text).map(({ same, gone, come }) => (same !== undefined ? same : html`${gone ? html`<del>${gone}</del>` : nothing}${come ? html`<ins>${come}</ins>` : nothing}`)) : text
  return html`<div class="l" data-is=${is ?? nothing} data-head=${head || nothing} data-aside=${isAside || nothing} data-empty=${!(text ?? was).trim() || nothing}>${words}</div>`
}
