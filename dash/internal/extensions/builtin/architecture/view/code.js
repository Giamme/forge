// code.js: the lines behind what the map says, under it: a file as it was or is, or what changed in it, with the lines
// one came for in view.
import { html, nothing, render } from '../~kit/html.js'
import { bare } from '../read/bare.js'
import { languageOf, LANGUAGES } from '../read/languages.js'
import { baseOf, dirOf } from '../read/resolve.js'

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
    this.at = { path, line, side: side ?? 'after', view, changed, text: null }
    studio.draw()
    await this.read()
  }
  close() {
    this.at = null
    this.studio.draw()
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
    const { at, studio } = this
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

  // lines writes the file with its numbers; comments step back, and the lines of what is picked are marked.
  lines(at) {
    const language = languageOf(at.path)
    const quiet = language ? bare(at.text, LANGUAGES[language].comments) : at.text
    const [text, plain] = [at.text.split('\n'), quiet.split('\n')]
    if (text.at(-1) === '') text.pop()
    const shown = text.slice(0, MOST)
    const marks = this.marked(at)
    const blocks = []
    for (let i = 0; i < shown.length; i += BLOCK) blocks.push(i)
    const wide = String(shown.length).length
    return html`<div class="fd-scroll code" tabindex="0" role="region" aria-label=${at.path} style=${`--digits: ${wide}`}>
      ${blocks.map((from) => html`<pre style=${`contain-intrinsic-size: auto ${Math.min(BLOCK, shown.length - from) * 18}px`}>${shown.slice(from, from + BLOCK).map((line, i) => {
        const n = from + i + 1
        return html`<span class="l" ?data-here=${n === at.line} ?data-mark=${marks.has(n)}><i>${n}</i>${ink(line, plain[from + i] ?? line)}\n</span>`
      })}</pre>`)}
      ${text.length > MOST ? html`<p class="fd-caption pad">The rest of the file, ${text.length - MOST} lines, is left out here.</p>` : nothing}
    </div>`
  }
  marked({ path, view }) {
    const { studio } = this
    const one = studio.openChange ?? studio.openFinding
    const links = studio.openRoad?.links ?? []
    const side = view === 'before' ? 'before' : 'after'
    return new Set([...(one?.at ?? []).filter((at) => at.path === path && (at.side ?? side) === side).map((at) => at.line), ...links.flatMap((link) => link[side]).filter((use) => use.from === path).map((use) => use.line)])
  }
}

// ink sets off the comments of a line: the letters that are blank in its bare form.
function ink(line, plain) {
  if (line === plain) return line
  const out = []
  let from = 0
  let quiet = false
  for (let i = 0; i <= line.length; i++) {
    const now = i < line.length && plain[i] !== line[i] ? true : i < line.length && line[i] === ' ' ? quiet : false
    if (i === line.length || now !== quiet) {
      if (i > from) out.push(quiet ? html`<em>${line.slice(from, i)}</em>` : line.slice(from, i))
      from = i
      quiet = now
    }
  }
  return out
}
