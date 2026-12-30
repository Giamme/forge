// code.js: the lines behind what the map says, under it: a file as it was or is, or what changed in it, with the lines
// one came for in view. A letter that does not show, or turns the words around it, stands in them by its number.
import { guard, html, nothing, render } from '../~kit/html.js'
import { oddIn } from '../read/hidden.js'
import { languageOf, LANGUAGES } from '../read/languages.js'
import { baseOf, dirOf } from '../read/resolve.js'
import { holds, piecesOf } from './diff.js'
import { codeOf } from './flows.js'
import { inkOf } from './ink.js'

const BLOCK = 200 // lines drawn as one piece: those out of sight cost nothing
const MOST = 20_000

// inBlocks writes lines in pieces of some length, draw one of them.
function inBlocks(lines, digits, draw) {
  const blocks = []
  for (let from = 0; from < lines.length; from += BLOCK) blocks.push(from)
  return blocks.map((from) => {
    const some = lines.slice(from, from + BLOCK)
    return html`<pre style=${`--digits: ${digits}; contain-intrinsic-size: auto ${some.length * 18}px`}>${some.map((line, i) => draw(line, from + i))}</pre>`
  })
}
const inked = (line) => line.map(([words, what]) => (what ? html`<em data-ink=${what}>${seen(words)}</em>` : seen(words)))
// seen is a piece of a line with what of it is not what it looks like.
function seen(words) {
  const out = []
  let at = 0
  for (const { from, to, name, about, alike } of oddIn(words)) {
    out.push(words.slice(at, from), alike ? html`<u class="odd" title=${about}>${name}</u>` : html`<abbr class="odd" title=${about}>${name}</abbr>`)
    at = to
  }
  return at ? [...out, words.slice(at)] : words
}
// The mark that begins many a file says only how its letters are written.
const START = /^\ufeff/
// oddOf says what hides in some lines, before one reads them: { words, line }, line being the first with such a letter.
function oddOf(rows) {
  const odd = rows.flatMap(({ n, words }) => oddIn(words).map((one) => ({ ...one, n })))
  if (!odd.length) return null
  const names = (some) => {
    const all = [...new Set(some.map(({ name }) => name))]
    return `${all.slice(0, 3).join(', ')}${all.length > 3 ? ` and ${all.length - 3} more` : ''}`
  }
  const [hidden, alike] = [odd.filter((one) => !one.alike), odd.filter((one) => one.alike)]
  return { line: odd[0].n, words: [hidden.length && `Hidden letters stand here by their numbers: ${names(hidden)}.`, alike.length && `Underlined ones only look like ours: ${names(alike)}.`].filter(Boolean).join(' ') }
}

// rowsOf are the lines of a file, or of what changed in it, by their numbers: [{ n, words, gone }].
const rowsOf = ({ view, text, pieces }) =>
  view === 'diff'
    ? pieces.flatMap(({ lines }) => lines.map(({ was, n, ink }) => ({ n, words: ink.map(([words]) => words).join(''), gone: was === 'gone' })))
    : text.split('\n').map((words, i) => ({ n: i + 1, words, gone: false }))
// oddAt is what hides in what is open, of what stays or is new.
const oddAt = (at) => (at.text === null ? null : oddOf(rowsOf(at).filter(({ gone }) => !gone)))
// lineNow is where the line one came for is after the file was written again: the nearest one that says the same.
function lineNow(then, now) {
  const { line, view, side } = then
  const gone = view === 'diff' && side === 'before'
  const old = rowsOf(then).find((row) => row.n === line && row.gone === gone)
  const same = old && rowsOf(now).filter((row) => row.gone === gone && row.words === old.words)
  return same?.length ? same.reduce((best, row) => (Math.abs(row.n - line) < Math.abs(best.n - line) ? row : best)).n : line
}

// unmappedAt is a file that changed and has no place on the map, by its path.
const unmappedAt = (atlas, path) => atlas.unmapped.find((one) => one.path === path)

export class Code {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.at = null
    this.next = null // what is shown next, once its lines are there
  }

  // open shows a file at a line. call: it is the line that leads to a step of a flow, not what it leads to.
  async open(what) {
    const { studio } = this
    const { atlas } = studio
    const { file } = this.placed(what.path)
    Object.assign(this, { at: this.begin(what), next: null })
    studio.now()
    // It lies over the foot of the map: what one looks at goes up.
    studio.sight(studio.subject.length ? studio.subject : [atlas.at(file?.after?.path ?? what.path)].filter(Boolean))
    await this.read()
  }
  // begin is what one is to read, before its lines are there. In a comparison that is what changed in the file, when this
  // is what one came for.
  begin({ path, line = 0, side, call = false }) {
    const { compare } = this.studio
    const { file, changed } = this.placed(path)
    const view = !compare ? 'after' : changed ? 'diff' : file && !file.after ? 'before' : file && !file.before ? 'after' : (side ?? 'after')
    return { path, line, side: side ?? 'after', call, view, changed, text: null, of: compare }
  }
  // along has the code that is open go along with a flow: at each step one reads what happens there. The lines of the step
  // before stay until those are there.
  async along() {
    const { studio, at } = this
    const { openStep: step } = studio
    const place = at && step && codeOf(studio.atlas, step, at)
    if (!place) return
    const now = this.next ?? at
    if (place.path === now.path && (place.line ?? 0) === now.line) return
    this.next = this.begin({ ...place, call: at.call })
    await this.read({ at: this.next })
  }
  // placed is what the map knows of a file: { file, changed }.
  placed(path) {
    const { compare, atlas } = this.studio
    const file = atlas.files.get(path) ?? [...atlas.files.values()].find((one) => one.before?.path === path)
    // Of one that came or went all lines are news: it is shown as it is.
    const apart = file || !compare ? null : unmappedAt(atlas, path)
    return { file, changed: !!compare && (apart ? apart.was === 'changed' : !!file?.before && !!file.after && atlas.get(file.after.path)?.was === 'changed') }
  }
  close() {
    Object.assign(this, { at: null, next: null })
    this.studio.now()
    this.studio.sight([])
    this.studio.map.el.focus({ preventScroll: true })
  }
  async set(view) {
    Object.assign(this.at, { view, line: view === 'diff' ? 0 : this.at.line, text: null, problem: null, same: null })
    this.studio.draw()
    await this.read()
  }

  // shown is what there is to read: the map shows other states once the project was read again.
  get shown() {
    const { compare, state } = this.studio
    return [compare?.before, compare?.after ?? state]
  }
  // read gets the lines. Where there were some already, anew, those stay until then, and so does the place one is at.
  async read({ anew = false, at = this.at } = {}) {
    const { studio } = this
    const { compare, desk, atlas } = studio
    const mine = (at.reading = {})
    // Until they are there one may have opened something else, or closed it.
    const wanted = () => (at === this.at || at === this.next) && at.reading === mine
    at.shown = this.shown
    const { file, changed } = this.placed(at.path)
    const got = { changed, view: anew && at.view === 'diff' && !changed ? 'after' : at.view, text: null, problem: null, same: null }
    try {
      if (got.view === 'diff') {
        const [now, then] = file ? [file.after.path, file.before.path] : [at.path, unmappedAt(atlas, at.path)?.from ?? at.path]
        const text = await desk.diffOf(compare, now, then)
        const pieces = piecesOf(at.path, text)
        if (/^Binary files .* differ$/m.test(text)) got.problem = 'It changed, but there is no text in it to show.'
        else if (!pieces.length) got.same = now === then ? 'Only its permissions changed.' : `It was ${then}.`
        // The line one came for may stand where nothing changed.
        else if (!anew && at.line && !holds(pieces, at.line, at.side)) {
          if (!wanted()) return undefined
          at.view = at.side === 'before' ? 'before' : 'after'
          return this.read({ at })
        } else Object.assign(got, { text, pieces })
      } else {
        const state = got.view === 'before' ? compare.before : (compare?.after ?? studio.state)
        const path = got.view === 'before' ? (file?.before?.path ?? unmappedAt(atlas, at.path)?.from ?? at.path) : (file?.after?.path ?? at.path)
        got.text = (await desk.textOf(state, path))?.replace(START, '') ?? null
        if (got.text === null) got.problem = 'This file is not in that version, or is too large to show.'
        else if (got.text.includes('\0')) [got.text, got.problem] = [null, 'There is no text in this file to show.']
      }
    } catch (error) {
      got.problem = error.message
    }
    if (!wanted()) return undefined
    const line = anew && at.line && at.view === got.view && got.text !== null && at.text !== null ? lineNow(at, got) : at.line
    Object.assign(at, got, { line, odd: oddAt(got) })
    if (at === this.next) Object.assign(this, { at, next: null })
    studio.draw()
    if (!anew) requestAnimationFrame(() => this.el.querySelector('[data-here]')?.scrollIntoView({ block: 'center' }))
    return undefined
  }

  draw() {
    const { studio } = this
    // It was opened to show something of what the map showed then.
    if (this.at && this.at.of !== studio.compare) Object.assign(this, { at: null, next: null })
    const { at } = this
    if (at?.shown && this.shown.some((state, i) => state !== at.shown[i])) studio.attempt(() => this.read({ anew: at.text !== null || !!at.problem || !!at.same }))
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
        ${at.odd && !at.problem ? html`<p class="odds"><fd-icon name="warning" size="13"></fd-icon><span>${at.odd.words}</span><button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => this.lead(at.odd.line)}>Show the first</button></p>` : nothing}
        ${at.problem ? html`<fd-empty heading="The file can’t be shown" description=${at.problem}></fd-empty>` : at.same ? html`<fd-empty heading="The same lines as before" description=${at.same}></fd-empty>` : at.text === null ? html`<p class="fd-caption pad">Reading …</p>` : this.lines(at)}`,
      this.el,
    )
    return undefined
  }

  // lead goes to a line of what is open.
  lead(line) {
    Object.assign(this.at, { line, side: 'after' })
    this.draw()
    this.el.querySelector('[data-here]')?.scrollIntoView({ block: 'center' })
  }

  // lines writes the file with its numbers, and marks the lines of what is picked.
  lines(at) {
    const diff = at.view === 'diff'
    const marks = this.marked(at)
    const ran = this.ran(at)
    return html`<div class="fd-scroll code" tabindex="0" role="region" aria-label=${diff ? `What changed in ${at.path}` : at.path}>${guard([at.text, at.line, diff, [...marks].join(), ran], () => (diff ? this.changed(at, marks, ran) : this.written(at, marks, ran)))}</div>`
  }
  // changed writes the pieces of the file that changed, one under the other.
  changed({ pieces, line: here, side }, marks, ran) {
    const digits = String(Math.max(...pieces.flatMap(({ lines }) => lines.map(({ n }) => n)))).length
    return pieces.map(({ words, lines }, i) => html`
      ${i || lines[0].n > 1 ? html`<p class="gap" style=${`--digits: ${digits}`}>${words || nothing}</p>` : nothing}
      ${inBlocks(lines, digits, ({ was, n, ink }) => html`<span class="l" data-was=${was || nothing} data-ran=${was === 'gone' ? nothing : ranOf(ran, n)} ?data-here=${n === here && (was === 'gone') === (side === 'before')} ?data-mark=${was !== 'gone' && marks.has(n)}><i>${n}</i><b>${{ new: '+', gone: '−' }[was] ?? ''}</b>${inked(ink)}\n</span>`)}`)
  }
  written({ path, text, line: here }, marks, ran) {
    const language = languageOf(path)
    const lines = inkOf(text, { id: language, ...LANGUAGES[language] })
    if (!lines[lines.length - 1].length) lines.pop()
    const shown = lines.slice(0, MOST)
    return html`${inBlocks(shown, String(shown.length).length, (line, i) => html`<span class="l" data-ran=${ranOf(ran, i + 1)} ?data-here=${i + 1 === here} ?data-mark=${marks.has(i + 1)}><i>${i + 1}</i>${inked(line)}\n</span>`)}
      ${lines.length > MOST ? html`<p class="fd-caption pad">The rest of the file, ${lines.length - MOST} lines, is left out here.</p>` : nothing}`
  }
  // ran is which lines of the open file the tests ran, null where that is not known of this version of it.
  ran({ path, view }) {
    return view === 'before' ? null : (this.studio.ran?.files.get(path)?.lines ?? null)
  }
  marked({ path, view }) {
    const { studio } = this
    const one = studio.openChange ?? studio.openFinding
    const links = studio.openRoad?.links ?? []
    const side = view === 'before' ? 'before' : 'after'
    return new Set([...(one?.at ?? []).filter((at) => at.path === path && (at.side ?? side) === side).map((at) => at.line), ...links.flatMap((link) => link[side]).filter((use) => use.from === path).map((use) => use.line)])
  }
}

// ranOf marks a line the tests ran, and one they did not; one with nothing to run has no mark.
const ranOf = (ran, line) => (ran?.has(line) ? (ran.get(line) ? 'yes' : 'no') : nothing)
