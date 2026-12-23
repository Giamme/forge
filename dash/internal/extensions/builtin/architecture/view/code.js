// code.js: the lines behind what the map says, under it: a file as it was or is, or what changed in it, with the lines
// one came for in view.
import { guard, html, nothing, render } from '../~kit/html.js'
import { languageOf, LANGUAGES } from '../read/languages.js'
import { baseOf, dirOf } from '../read/resolve.js'
import { inkOf } from './ink.js'

const BLOCK = 200 // lines drawn as one piece: those out of sight cost nothing
const MOST = 20_000

export class Code {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.at = null
  }

  // open shows a file at a line. In a comparison it shows what changed in it, when that is what one came for.
  async open({ path, line = 0, side }) {
    const { studio } = this
    const { compare, atlas } = studio
    const file = atlas.files.get(path) ?? [...atlas.files.values()].find((one) => one.before?.path === path)
    // Of one that came or went all lines are news: it is shown as it is.
    const changed = !!compare && !!file?.before && !!file.after && atlas.get(file.after.path)?.was === 'changed'
    const view = !compare ? 'after' : changed ? 'diff' : file && !file.after ? 'before' : file && !file.before ? 'after' : (side ?? 'after')
    this.at = { path, line, side: side ?? 'after', view, changed, text: null, of: compare }
    studio.now()
    // It lies over the foot of the map: what one looks at goes up.
    studio.sight(studio.subject.length ? studio.subject : [atlas.at(file?.after?.path ?? path)].filter(Boolean))
    await this.read()
  }
  close() {
    this.at = null
    this.studio.now()
    this.studio.sight([])
    this.studio.map.el.focus({ preventScroll: true })
  }
  async set(view) {
    Object.assign(this.at, { view, text: null })
    this.studio.draw()
    await this.read()
  }

  async read() {
    const { studio, at } = this
    const { compare, desk, atlas } = studio
    try {
      const file = atlas.files.get(at.path) ?? [...atlas.files.values()].find((one) => one.before?.path === at.path)
      if (at.view === 'diff') {
        at.text = (await desk.git.diff(compare.one, compare.now ? null : compare.two, file.after.path, file.before.path)).trim() || 'Nothing in it changed.'
      } else {
        const state = at.view === 'before' ? compare.before : (compare?.after ?? studio.state)
        const path = at.view === 'before' ? (file?.before?.path ?? at.path) : (file?.after?.path ?? at.path)
        const blob = state.all.get(path)?.blob
        at.text = blob ? await desk.git.blob(blob) : ((await desk.git.now([path])).get(path) ?? null)
        if (at.text === null) at.problem = 'This file is not in that version, or is too large to show.'
      }
    } catch (error) {
      at.problem = error.message
    }
    if (this.at !== at) return
    studio.draw()
    requestAnimationFrame(() => this.el.querySelector('[data-here]')?.scrollIntoView({ block: 'center' }))
  }

  draw() {
    const { studio } = this
    // It was opened to show something of what the map showed then.
    if (this.at && this.at.of !== studio.compare) this.at = null
    const { at } = this
    this.el.hidden = !at
    if (!at) return render(nothing, this.el)
    const { compare } = studio
    render(
      html`<header>
          <fd-icon name="file-code" size="14"></fd-icon>
          <b title=${at.path}>${baseOf(at.path)}${at.line && at.view !== 'diff' ? html`<i>:${at.line}</i>` : nothing}</b><small>${dirOf(at.path)}</small>
          <span class="fd-spacer"></span>
          ${compare ? html`<fd-segmented label="What to show of the file" .options=${[...(at.changed ? [{ value: 'diff', title: 'Changes' }] : []), { value: 'before', title: 'Before' }, { value: 'after', title: 'After' }]} .value=${at.view} @change=${({ detail }) => this.set(detail.value)}></fd-segmented>` : nothing}
          <button type="button" class="fd-tool" aria-label="Copy where it is" data-tip="Copy where it is" @click=${() => studio.copy(`${at.path}${at.line ? `:${at.line}` : ''}`)}><fd-icon name="copy" size="14"></fd-icon></button>
          <button type="button" class="fd-tool" aria-label="Close the code" data-tip="Close" data-keys="Escape" @click=${() => this.close()}><fd-icon name="x" size="15"></fd-icon></button>
        </header>
        ${at.problem ? html`<fd-empty heading="The file can’t be shown" description=${at.problem}></fd-empty>` : at.text === null ? html`<p class="fd-caption pad">Reading …</p>` : at.view === 'diff' ? html`<div class="fd-scroll"><fd-diff .text=${at.text} aria-label=${`What changed in ${at.path}`}></fd-diff></div>` : this.lines(at)}`,
      this.el,
    )
    return undefined
  }

  // lines writes the file with its numbers, and marks the lines of what is picked.
  lines(at) {
    const marks = this.marked(at)
    return html`<div class="fd-scroll code" tabindex="0" role="region" aria-label=${at.path}>${guard([at.text, at.line, [...marks].join()], () => this.written(at, marks))}</div>`
  }
  written({ path, text, line: here }, marks) {
    const language = languageOf(path)
    const lines = inkOf(text, { id: language, ...LANGUAGES[language] })
    if (!lines[lines.length - 1].length) lines.pop()
    const shown = lines.slice(0, MOST)
    const blocks = []
    for (let i = 0; i < shown.length; i += BLOCK) blocks.push(i)
    return html`${blocks.map((from) => html`<pre style=${`--digits: ${String(shown.length).length}; contain-intrinsic-size: auto ${Math.min(BLOCK, shown.length - from) * 18}px`}>${shown.slice(from, from + BLOCK).map((line, i) => {
      const n = from + i + 1
      return html`<span class="l" ?data-here=${n === here} ?data-mark=${marks.has(n)}><i>${n}</i>${line.map(([words, what]) => (what ? html`<em data-ink=${what}>${words}</em>` : words))}\n</span>`
    })}</pre>`)}
      ${lines.length > MOST ? html`<p class="fd-caption pad">The rest of the file, ${lines.length - MOST} lines, is left out here.</p>` : nothing}`
  }
  marked({ path, view }) {
    const { studio } = this
    const one = studio.openChange ?? studio.openFinding
    const links = studio.openRoad?.links ?? []
    const side = view === 'before' ? 'before' : 'after'
    return new Set([...(one?.at ?? []).filter((at) => at.path === path && (at.side ?? side) === side).map((at) => at.line), ...links.flatMap((link) => link[side]).filter((use) => use.from === path).map((use) => use.line)])
  }
}
