// tokens.js: the board's design tokens, to change where they are said: every frame that uses one follows. Those of the design
// system stand among them. A value is for always, or for the mode that the canvas is switched to (switches.js). Colours that are
// written out stand below them, to be named.
import { html, live, nothing, render, repeat, typing } from '../~kit/html.js'
import { latin } from '../~kit/names.js'
import { SYSTEM } from '../doc/board.js'
import { textStyles } from '../doc/lettering.js'
import { tokensFile } from '../doc/links.js'
import { keyOf, SCHEME } from '../doc/modes.js'
import { originOf } from '../doc/project.js'
import { calledMode } from '../doc/switching.js'
import { addTokens, asRoot, dropOwn, dropToken, isSaidIn, moveToken, nameColor, rawColors, renameToken, resolve, setToken, unsetToken, usesOf, valueIn } from '../doc/tokens.js'
import { bringTokens, followTokens, giveTokens } from './bring.js'
import { named as filesOf } from './look.js'
import { askMode, modeRow } from './switches.js'
import { speaks, TokenSheet } from './token.js'

const KINDS = [
  { id: 'color', title: 'Colours', name: '--accent-2', value: '#7a5af0' },
  { id: 'type', title: 'Text styles', name: '--type-title', value: '650 28px/1.2 ui-sans-serif, system-ui, sans-serif' },
  { id: 'gradient', title: 'Gradients and pictures', name: '--gradient', value: 'linear-gradient(180deg, #ffffff, #e8e8ec)' },
  { id: 'font', title: 'Typefaces', name: '--font-display', value: 'ui-serif, Georgia, serif' },
  { id: 'size', title: 'Text sizes', name: '--text-2xl', value: '40px' },
  { id: 'weight', title: 'Weights', name: '--weight-bold', value: '700' },
  { id: 'line', title: 'Line heights', name: '--line-tight', value: '1.2' },
  { id: 'tracking', title: 'Letter spacing' },
  { id: 'space', title: 'Spacing', name: '--space-12', value: '48px' },
  { id: 'radius', title: 'Corners', name: '--radius-large', value: '16px' },
  { id: 'border', title: 'Lines' },
  { id: 'shadow', title: 'Shadows', name: '--shadow-2', value: '0 8px 24px rgba(0, 0, 0, 0.16)' },
  { id: 'length', title: 'Lengths' },
  { id: 'number', title: 'Numbers' },
  { id: 'time', title: 'Times' },
  { id: 'ease', title: 'Easings' },
  { id: 'case', title: 'Capitals' },
  { id: 'other', title: 'Others' },
]
// What a board without tokens starts with.
const FIRST = [
  ['--surface', '#ffffff', '#16181c'],
  ['--surface-raised', '#f6f6f7', '#1f2228'],
  ['--border', '#e2e2e5', '#33373f'],
  ['--text', '#1b1b1f', '#eceef2'],
  ['--text-quiet', '#5d5d66', '#a3a8b3'],
  ['--accent', '#2f5fd0', '#8fb0ff'],
  ['--accent-text', '#ffffff', '#0d1a38'],
  ['--space-2', '8px'],
  ['--space-4', '16px'],
  ['--space-6', '24px'],
  ['--radius', '8px'],
]
const FIRSTS = /^(color|type|space|radius|size)$/ // the kinds that show, for a first one, where there is none yet
const MANY = 10 // tokens of a kind from which they stand in groups
const PULLED = 4 // px from which a press on a name is a drag
const plain = (value) => /^-?[\d.]+(px|rem|em|%|ms|s)?$/.exec(value)
const count = (n) => (n === 1 ? 'once' : `${n} times`)

// groupsOf puts the tokens of a kind in groups, by the first part of their names that not all of them share: --color-blue-500 and
// --color-blue-600 are blue. The ones that stand alone come first: [{id, list}], id being null for those.
export function groupsOf(list) {
  if (list.length < MANY) return [{ id: null, list }]
  const cut = (name) => name.slice(2).split('-')
  const names = list.map(({ name }) => cut(name))
  let at = 0
  while (names.every((parts) => parts.length > at + 1 && parts[at] === names[0][at])) at++
  const all = Map.groupBy(list, ({ name }) => cut(name)[at] ?? '')
  const loose = [...all].filter(([, some]) => some.length < 2).flatMap(([, some]) => some)
  const groups = [...all].filter(([, some]) => some.length > 1).map(([id, some]) => ({ id, list: some }))
  return groups.length < 2 ? [{ id: null, list }] : [...(loose.length ? [{ id: null, list: loose }] : []), ...groups]
}

export class Tokens {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.find = ''
    this.isOnly = false // whether only the tokens show that the mode changes
    this.shut = new Set() // the groups that are closed, by their kind and name
    this.origin = null // where the board has tokens from in the project (doc/project.js), and of which moment that is known
    this.of = null
    this.sheet = new TokenSheet(studio, { mode: (token) => this.modeOf(token), menu: (at, token) => this.menu(at, token, this.uses?.get(token.name) ?? 0) })
    // A file of tokens may be let go of here.
    el.addEventListener('dragover', (event) => {
      if (studio.readOnly || !event.dataTransfer?.types.includes('Files')) return
      event.preventDefault()
      event.dataTransfer.dropEffect = 'copy'
      el.toggleAttribute('data-carries', true)
    })
    const left = () => el.toggleAttribute('data-carries', false)
    el.addEventListener('dragleave', (event) => !el.contains(event.relatedTarget) && left())
    el.addEventListener('drop', (event) => {
      const files = [...(event.dataTransfer?.files ?? [])]
      left()
      if (studio.readOnly || !files.length) return
      event.preventDefault()
      event.stopPropagation()
      studio.attempt(() => bringTokens(studio, files))
    })
  }

  // modeOf is the mode that a token's value is changed in: the one that the canvas is switched to. The dark is one for a
  // colour, and for what has another value there already. Of modes of two groups the one is meant that it says already.
  modeOf(token) {
    const { modes, scheme, tokens } = this.studio
    const on = Object.entries(modes).filter(([group, name]) => tokens.groups.find(({ id }) => id === group)?.names.some((one) => one.name === name))
    const own = on.find(([group, name]) => isSaidIn(token, { [group]: name })) ?? on.at(-1)
    const isDark = scheme === 'dark' && (token.kind === 'color' || token.dark !== null)
    if (!own) return isDark ? { [SCHEME]: 'dark' } : {}
    const when = { [own[0]]: own[1] }
    return scheme === 'dark' && isSaidIn(token, { ...when, [SCHEME]: 'dark' }) ? { ...when, [SCHEME]: 'dark' } : when
  }

  // shows says that a token is one of those looked for, and one that the mode changes where only those are to show.
  shows(token, words, isOn) {
    if (this.isOnly && isOn && !this.looks(token).own) return false
    return !words || [token.name, token.value, token.shows, token.about, token.outdated, token.outdated && 'outdated'].some((one) => String(one || '').toLowerCase().includes(words))
  }

  draw() {
    const { studio } = this
    const { tokens, scheme, board } = studio
    const words = this.find.toLowerCase()
    const isOn = Object.keys(studio.modes).length > 0 || scheme === 'dark'
    const isAll = !this.find && !(this.isOnly && isOn)
    this.uses = usesOf(board)
    const raw = isAll ? rawColors(board) : []
    this.sheet.draw()
    if (!tokens.list.length && !raw.length) {
      render(this.none(), this.el)
      return
    }
    const isPart = (token) => !!token.of && tokens.list.some(({ name }) => name === token.of)
    const shown = KINDS.flatMap((kind) => {
      const list = tokens.list.filter((token) => token.kind === kind.id && !isPart(token) && this.shows(token, words, isOn))
      return list.length || (isAll && FIRSTS.test(kind.id)) ? [{ ...kind, list }] : []
    })
    render(
      html`<div class="find">
          <fd-search placeholder="Find a token" @input=${({ detail }) => ((this.find = detail.value), studio.draw())}></fd-search>
          <fd-segmented label="Which values" .options=${[{ value: 'light', title: 'Light values', icon: 'sun' }, { value: 'dark', title: 'Dark values', icon: 'moon' }]} .value=${live(scheme)} @change=${({ detail }) => ((studio.scheme = detail.value), studio.draw())}></fd-segmented>
          <button type="button" class="fd-tool" aria-label="Bring in, copy and more" data-tip="Bring in, copy and more" @click=${(event) => this.more(event.currentTarget, isOn)}><fd-icon name="ellipsis" size="15"></fd-icon></button>
        </div>
        ${this.switches(isOn)}
        <div class="fd-scroll">
          ${this.told()}
          ${shown.map((kind) => this.kind(kind, this.uses))}
          ${!shown.length ? html`<fd-empty heading=${this.find ? 'No token says that' : 'It changes nothing yet'} description=${this.find ? 'The names, the values and what they are for were looked through.' : 'Set a value: it is of this mode then.'}></fd-empty>` : nothing}
          ${raw.length ? this.raw(raw) : nothing}
        </div>`,
      this.el,
    )
  }

  // none is the pane of a board without tokens.
  none() {
    const { studio } = this
    const key = (title, work, variant = nothing) => html`<button type="button" class="fd-key" data-variant=${variant} ?disabled=${studio.readOnly} @click=${() => studio.attempt(work)}>${title}</button>`
    return html`<fd-empty heading="No tokens yet" description="Colours, sizes and spacing with a name: say each once, and every frame that uses it follows.">${key('Start with a set', () => this.begin())}${key('Bring in tokens', () => bringTokens(studio), 'ghost')}</fd-empty>`
  }

  // switches are the modes that the canvas can be shown in, and what is set while it is in one.
  switches(isOn) {
    const { studio } = this
    const { groups } = studio.tokens
    const now = Object.values(studio.modes)
    if (!groups.length) return nothing
    return html`<div class="modes">
      ${groups.map((group) => modeRow(studio, group))}
      ${now.length ? html`<p class="fd-caption">What you set now is of ${now.map(calledMode).join(' or ')}.</p>` : nothing}
      ${this.isOnly && isOn ? html`<button type="button" class="more" @click=${() => ((this.isOnly = false), studio.draw())}>Only what it changes: show all</button>` : nothing}
    </div>`
  }

  // follow reads where the board has its tokens from, for as long as that is not known: null for nowhere in the project.
  follow() {
    const { studio } = this
    const { board, own } = studio
    const { at, list: steps } = board.steps
    const key = [board.name, steps[at - 1]?.id, steps.length, studio.brought].join(' ')
    if (this.of === key) return
    this.of = key
    const all = [board.name, ...(board.system ? [SYSTEM] : [])].map((name) => originOf(own, name))
    Promise.all(all).then((list) => {
      if (this.of !== key) return
      const now = list.find(Boolean) ?? null
      const isOther = JSON.stringify(now?.files) !== JSON.stringify(this.origin?.files)
      this.origin = now
      if (isOther) studio.draw()
    }, () => {})
  }

  // told is what there is to know of where the tokens stand, and where they are from.
  told() {
    const { studio, origin } = this
    this.follow()
    const { list, sheets } = studio.tokens
    const isTheme = list.some((token) => token.isTheme && !token.system)
    const say = () => studio.act('Say the tokens for every page', (draft) => sheets.filter(({ system }) => !system).forEach(({ path }) => asRoot(draft, path)))
    return html`${list.some((token) => token.system) ? html`<div class="said"><p class="fd-caption">From the design system: a change here is one for every board. The menu of a token gives it another value on this board.</p></div>` : nothing}
      ${isTheme ? html`<div class="said"><p class="fd-caption">Some stand in an @theme, which only Tailwind reads: a page by itself does not have them.</p><button type="button" class="fd-key" data-size="small" ?disabled=${studio.readOnly} @click=${() => studio.attempt(say)}>Write them as :root</button></div>` : nothing}
      ${origin ? html`<div class="said"><p class="fd-caption">From this project: ${filesOf(origin.files)}.</p><button type="button" class="fd-key" data-size="small" ?disabled=${studio.readOnly} @click=${() => studio.attempt(() => followTokens(studio))}>Look again</button></div>` : nothing}`
  }

  // raw are the colours that are written out.
  raw(list) {
    const { studio } = this
    return html`<section class="fd-section">
      <h3>Colours without a name</h3>
      <div class="raw">${list.slice(0, 40).map((one) => html`<button type="button" class="swatch" style="--of: ${one.color}" ?disabled=${studio.readOnly} aria-label=${`${one.color}, ${one.n} times: give it a name`} data-tip=${`${one.color}, ${count(one.n)}${one.token ? `: it is ${one.token.slice(2)}` : ''}`} @click=${() => studio.attempt(() => this.name(one))}></button>`)}</div>
      <p class="fd-caption">Written out where they are used. Press one to name it: the token takes its place everywhere.</p>
    </section>`
  }

  // kind is a section of the pane: the tokens of a kind, in groups where they are many.
  kind({ list, ...kind }, uses) {
    const { studio } = this
    const row = (token) => this.row(token, uses.get(token.name) ?? 0)
    const styles = kind.id === 'type' ? textStyles(studio.tokens) : []
    const rows = (some) => repeat(some, (token) => token.name, (token) => (styles.some(({ name }) => name === token.name) ? this.style(token, styles.find(({ name }) => name === token.name), uses.get(token.name) ?? 0) : row(token)))
    return html`<section class="fd-section">
      <h3>${kind.title}<span class="fd-spacer"></span>${kind.value ? html`<button type="button" class="fd-tool" aria-label=${`New: ${kind.title}`} data-tip="New token" ?disabled=${studio.readOnly} @click=${() => studio.attempt(() => this.add(kind))}><fd-icon name="plus" size="15"></fd-icon></button>` : nothing}</h3>
      ${kind.id === 'type' && !list.length ? html`<p class="fd-caption">Pick a text on the canvas and make a style of it in the right pane, or start one here.</p>` : nothing}
      ${(this.find ? [{ id: null, list }] : groupsOf(list)).map(({ id, list: some }) => {
        if (id === null) return rows(some)
        const key = `${kind.id} ${id}`
        const isShut = this.shut.has(key)
        const turn = () => {
          if (!this.shut.delete(key)) this.shut.add(key)
          studio.draw()
        }
        return html`<button type="button" class="group" aria-expanded=${!isShut} @click=${turn}><fd-icon name=${isShut ? 'chevron-right' : 'chevron-down'} size="13"></fd-icon>${id}<small>${some.length}</small></button>${isShut ? nothing : rows(some)}`
      })}
    </section>`
  }

  // what is the name of a token, with what it is for: a press shows all of it, a pull puts it elsewhere.
  what(token, body = nothing) {
    const about = token.outdated ? (token.instead ? `Outdated: use ${token.instead.slice(2)}` : token.outdated === true ? 'Outdated' : `Outdated: ${token.outdated}`) : [token.over && 'Only here', token.about].filter(Boolean).join(': ')
    return html`<button type="button" class="what" ?data-outdated=${!!token.outdated} data-tip=${`${token.name}${token.system ? ', of the design system' : token.over ? `, on this board only: the design system says ${token.over.value}` : ''}`} aria-haspopup="dialog" @pointerdown=${(event) => this.pull(event, token)} @keydown=${(event) => this.keys(event, token)} @click=${(event) => !this.pulled && this.sheet.open(event.currentTarget, token.name)}>
      ${body === nothing ? html`<span>${token.name.slice(2)}</span>` : body}${about ? html`<small>${about}</small>` : nothing}
    </button>`
  }

  // tail is how often it is used, and the key for all else.
  tail(token, uses) {
    return html`<button type="button" class="uses" aria-label=${`${token.name}: used ${count(uses)}`} data-tip=${uses ? `Used ${count(uses)}: see where` : 'Not used'} @click=${(event) => this.sheet.open(event.currentTarget, token.name)}>${uses}</button>
      <button type="button" class="fd-tool" aria-label=${`More about ${token.name}`} @click=${(event) => this.menu(event.currentTarget, token, uses)}><fd-icon name="ellipsis-vertical" size="14"></fd-icon></button>`
  }

  // looks are what a row says of itself: whose it is, and whether the mode that shows changes it.
  looks(token) {
    const mode = keyOf(this.modeOf(token))
    const isOn = this.studio.scheme === 'dark' || Object.keys(this.studio.modes).length > 0
    return { mode, soft: isOn && !(mode !== 'base' && isSaidIn(token, mode)) && (token.kind === 'color' || Object.keys(this.studio.modes).length > 0), own: isOn && mode !== 'base' && isSaidIn(token, mode) }
  }

  row(token, uses) {
    const { studio } = this
    const { readOnly, tokens, look } = studio
    const { mode, soft, own } = this.looks(token)
    const value = valueIn(token, look)
    const set = (to, live = false) => studio.adjust(`Set ${token.name.slice(2)}`, (draft) => setToken(draft, null, token.name, to, mode), { live, join: `token ${token.name} ${mode}` })
    const number = plain(value)
    const swatches = () => tokens.list.filter((t) => t.kind === 'color' && t !== token).map((t) => ({ value: t.use, title: t.name.slice(2), shows: resolve(tokens, t.use, look) }))
    const control =
      token.kind === 'color'
        ? html`<fd-color label=${token.name} ?disabled=${readOnly} .resolve=${(v) => resolve(tokens, v, look)} .swatches=${swatches()} .value=${live(token.fn && !/^var\(/.test(value) ? `${token.fn}(${value})` : value)} @input=${({ detail }) => detail.value && set(detail.value, true)} @change=${({ detail }) => detail.value && set(detail.value)}></fd-color>`
        : number
          ? html`<fd-number tip=${token.name} label=" " unit=${number[1] ?? ''} step=${/^(px|ms)$/.test(number[1]) || token.kind === 'weight' ? { weight: 100, time: 10 }[token.kind] ?? 1 : 0.05} ?disabled=${readOnly} .value=${live(parseFloat(value))} @input=${({ detail }) => set(`${detail.value}${number[1] ?? ''}`, true)} @change=${({ detail }) => set(`${detail.value}${number[1] ?? ''}`)}></fd-number>`
          : html`<input class="plain" aria-label=${token.name} ?readonly=${readOnly} .value=${typing(value, `${token.name} ${mode}`)} @change=${(event) => event.target.value.trim() && set(event.target.value.trim())} />`
    return html`<div class="token-row" data-token=${token.name} ?data-soft=${soft} ?data-own=${own} ?data-system=${token.system} @contextmenu=${(event) => (event.preventDefault(), event.stopPropagation(), this.menu(event, token, uses))}>
      ${sample(token, resolve(tokens, value, look))}${this.what(token)}${this.tail(token, uses)}${control}
    </div>`
  }

  // style is the row of a text style: its name set in it.
  style(token, style, uses) {
    const { studio } = this
    const { tokens, look } = studio
    const { soft, own } = this.looks(token)
    const size = resolve(tokens, style.size, look)
    return html`<div class="token-row style" data-token=${token.name} ?data-soft=${soft} ?data-own=${own} ?data-system=${token.system} @contextmenu=${(event) => (event.preventDefault(), event.stopPropagation(), this.menu(event, token, uses))}>
      ${this.what(token, html`<span class="speaks" style=${speaks(tokens, style, look, `clamp(12px, ${size}, 24px)`)}>${style.title}</span>`)}${this.tail(token, uses)}<small class="set">${size}${style.line ? ` / ${resolve(tokens, style.line, look)}` : ''}</small>
    </div>`
  }

  // ---- where they stand

  // pull carries a token to another place among those of its kind: a line says where it goes.
  pull(down, token) {
    this.pulled = false
    if (down.button !== 0 || this.studio.readOnly || this.find) return
    const { currentTarget: key } = down
    let to = null
    const mark = (next) => {
      if (to?.row === next?.row && to?.where === next?.where) return
      to?.row.removeAttribute('data-drop')
      to = next
      to?.row.setAttribute('data-drop', to.where)
    }
    const move = (event) => {
      if (!this.pulled) {
        if (Math.abs(event.clientY - down.clientY) < PULLED) return
        this.pulled = true
        key.setPointerCapture(event.pointerId)
        key.closest('.token-row').toggleAttribute('data-pulled', true)
      }
      const row = document.elementsFromPoint(event.clientX, event.clientY).map((el) => el.closest?.('.token-row')).find(Boolean)
      const other = row && this.studio.tokens.list.find(({ name }) => name === row.dataset.token)
      if (!other || other === token || other.kind !== token.kind || other.sheet !== token.sheet) return mark(null)
      const box = row.getBoundingClientRect()
      mark({ row, name: other.name, where: event.clientY < box.top + box.height / 2 ? 'before' : 'after' })
    }
    const end = (event) => {
      for (const [name, heard] of Object.entries(heards)) key.removeEventListener(name, heard)
      key.closest('.token-row')?.removeAttribute('data-pulled')
      const spot = to
      mark(null)
      if (event.type === 'pointerup' && this.pulled && spot) this.move(token, spot.name, spot.where)
    }
    const heards = { pointermove: move, pointerup: end, pointercancel: end }
    for (const [name, heard] of Object.entries(heards)) key.addEventListener(name, heard)
  }

  move(token, name, where) {
    return this.studio.attempt(() => this.studio.act(`Move ${token.name.slice(2)}`, (draft) => moveToken(draft, token.name, name, where), { join: `move ${token.name}` }))
  }

  // keys move the focus from name to name, and with Alt the token itself.
  keys(event, token) {
    const by = { ArrowUp: -1, ArrowDown: 1 }[event.key]
    if (!by || event.ctrlKey || event.metaKey) return
    const rows = [...this.el.querySelectorAll('.token-row')]
    const next = rows[rows.findIndex((row) => row.dataset.token === token.name) + by]
    event.preventDefault()
    event.stopPropagation()
    if (!event.altKey) {
      next?.querySelector('.what').focus()
      return
    }
    const other = this.studio.tokens.list.find(({ name }) => name === next?.dataset.token)
    if (!other || other.kind !== token.kind || other.sheet !== token.sheet || this.studio.readOnly) return
    Promise.resolve(this.move(token, other.name, by < 0 ? 'before' : 'after')).then(() => {
      this.studio.now()
      this.el.querySelector(`[data-token="${token.name}"] .what`)?.focus()
    })
  }

  // ---- what can be done with them

  // more is what goes for all of them.
  more(at, isOn) {
    const { studio } = this
    const { readOnly, bridge, tokens } = studio
    bridge.menu(at, [
      { title: 'Bring in tokens', icon: 'download', disabled: readOnly, run: () => studio.attempt(() => bringTokens(studio)) },
      { title: 'Copy or save as', icon: 'share-2', disabled: !tokens.list.length, run: () => studio.attempt(() => giveTokens(studio)) },
      null,
      { title: 'New mode', icon: 'layers-2', disabled: readOnly || !tokens.list.length, run: () => studio.attempt(() => askMode(studio)) },
      { title: 'Only what the mode changes', icon: 'list-filter', checked: this.isOnly, disabled: !isOn, run: () => ((this.isOnly = !this.isOnly), studio.draw()) },
    ])
  }

  menu(at, token, uses) {
    const { studio } = this
    const { readOnly, bridge, tokens } = studio
    const { name } = token
    const act = (title, work) => () => studio.attempt(() => studio.act(title, work))
    const mode = this.modeOf(token)
    const key = keyOf(mode)
    const called = Object.values(mode).map(calledMode).join(', ').toLowerCase()
    bridge.menu(at, [
      { title: 'Rename', icon: 'pencil', disabled: readOnly, run: () => studio.attempt(() => this.rename(token)) },
      { title: 'Copy its name', icon: 'copy', run: () => studio.canvas.oncopy(token.use) },
      token.dark !== null && { title: 'Same in the dark', icon: 'contrast', disabled: readOnly, run: act(`${name.slice(2)} the same in the dark`, (draft) => unsetToken(draft, name, 'dark')) },
      key !== 'base' && key !== 'dark' && isSaidIn(token, key) && { title: `As it is without ${called}`, icon: 'undo-2', disabled: readOnly, run: act(`${name.slice(2)} as it is without ${called}`, (draft) => unsetToken(draft, name, key)) },
      token.system && { title: 'Another value on this board', icon: 'pen-tool', disabled: readOnly, run: act(`${name.slice(2)} of this board`, (draft) => setToken(draft, null, name, token.value, 'base', { own: true, exact: true })) },
      token.over && { title: 'As the design system has it', icon: 'undo-2', disabled: readOnly, run: act(`${name.slice(2)} as the design system has it`, (draft) => dropOwn(draft, name)) },
      null,
      !token.over && { title: `Delete${token.system ? ' for every board' : ''}${uses ? `, and write its value in ${uses === 1 ? 'its place' : `${uses} places`}` : ''}`, icon: 'trash', danger: true, disabled: readOnly, run: act(`Delete ${name.slice(2)}`, (draft) => dropToken(draft, tokens.path, name)) },
    ].filter((one) => one !== false))
  }

  async rename(token) {
    const { value } = await this.studio.bridge.ui.prompt({ title: `Rename ${token.name.slice(2)}`, text: `Wherever ${token.system ? 'a board' : 'the board'} uses it, it gets the new name.`, label: 'Its name', value: token.name, confirm: 'Rename' })
    if (value === null || !value.trim() || value.trim() === token.name) return
    const to = named(value)
    if (this.sheet.name === token.name) this.sheet.name = to
    this.studio.act(`Rename ${token.name.slice(2)} to ${to.slice(2)}`, (draft) => renameToken(draft, this.studio.tokens.path, token.name, to))
  }

  async add(kind) {
    const { studio } = this
    const { value } = await studio.bridge.ui.prompt({ title: kind.id === 'type' ? 'New text style' : 'New token', text: 'Name what it is for, not what it looks like.', label: 'Its name', placeholder: kind.name, confirm: 'Add it' })
    if (value === null) return
    const name = named(value.trim() || kind.name)
    const called = kind.id === 'type' && !/^--(type|text)-/.test(name) ? `--type-${name.slice(2)}` : name
    if (studio.tokens.list.some((token) => token.name === called)) throw new Error(`There is a token ${called} already`)
    const font = kind.id === 'type' && studio.tokens.list.find((token) => token.kind === 'font')
    studio.act(`New token ${called.slice(2)}`, (draft) => setToken(draft, tokensFile(draft), called, font ? `650 28px/1.2 ${font.use}` : kind.value))
  }

  // name makes a colour that is written out a token of the board.
  async name({ color, n, token }) {
    const { studio } = this
    if (token) return studio.act(`Use ${token.slice(2)}`, (draft) => nameColor(draft, color, token))
    const { value } = await studio.bridge.ui.prompt({ title: `Name ${color}`, text: `It is written out ${n === 1 ? 'once' : `${n} times`}. The token takes its place there.`, label: 'What it is for', placeholder: '--accent', confirm: 'Name it' })
    if (value === null || !value.trim()) return undefined
    const name = named(value)
    if (studio.tokens.list.some((t) => t.name === name)) throw new Error(`There is a token ${name} already`)
    return studio.act(`Name ${color} ${name.slice(2)}`, (draft) => {
      nameColor(draft, color, name)
      tokensFile(draft)
    })
  }

  // begin gives a board its first tokens, and links them from its pages.
  begin() {
    this.studio.act('Start with a set of tokens', (draft) => {
      const file = tokensFile(draft)
      const text = draft.text(file)
      if (text?.trim()) {
        addTokens(draft, file, FIRST.map(([name, value]) => [name, value]))
        addTokens(draft, file, FIRST.filter((token) => token[2]).map(([name, , dark]) => [name, dark]), 'dark')
        return
      }
      const lines = (at) => FIRST.filter((token) => token[at]).map((token) => `  ${token[0]}: ${token[at]};`).join('\n')
      draft.write(file, `/* The board's design tokens: every frame links this file, so a change here changes every screen. */\n:root {\n${lines(1)}\n}\n\n@media (prefers-color-scheme: dark) {\n  :root {\n${lines(2).replace(/^/gm, '  ')}\n  }\n}\n`)
    })
  }
}

const named = (text) => `--${latin(text).trim().replace(/^-+/, '').replace(/[^A-Za-z0-9_]+/g, '-').replace(/^-+|-+$/g, '')}`

// sample shows a token that is no colour as what it is for.
function sample({ kind }, value) {
  if (kind === 'radius') return html`<i class="sample" style="border-radius: min(${value}, 11px) 0 0 0" data-kind="corner"></i>`
  if (kind === 'space') return html`<i class="sample" data-kind="space"><b style="width: min(${value}, 22px)"></b></i>`
  if (kind === 'shadow') return html`<i class="sample" data-kind="shadow" style="box-shadow: ${value}"></i>`
  if (kind === 'border') return html`<i class="sample" data-kind="line" style="border-top: ${value}"></i>`
  if (kind === 'gradient' && !/url\(/i.test(value)) return html`<i class="sample" data-kind="paint" style="background: ${value}"></i>`
  if (kind === 'font') return html`<i class="sample" data-kind="words" style="font-family: ${value}">Ag</i>`
  if (kind === 'weight') return html`<i class="sample" data-kind="words" style="font-weight: ${value}">Ag</i>`
  // Each is larger than the one before it, and the largest has room as well.
  if (kind === 'size') return html`<i class="sample" data-kind="words" style="font-size: clamp(8px, min(${value} * 0.6, 8px + ${value} * 0.15), 18px)">Ag</i>`
  return nothing
}
