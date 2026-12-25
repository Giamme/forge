// tokens.js: the board's design tokens, to change where they are said: every frame that uses one follows.
// Colours that are written out stand below them, to be named.
import { html, live, nothing, render, repeat, typing } from '../~kit/html.js'
import { latin } from '../~kit/names.js'
import { tokensFile } from '../doc/links.js'
import { dropToken, nameColor, rawColors, renameToken, resolve, setToken, usesOf } from '../doc/tokens.js'

const KINDS = [
  { id: 'color', title: 'Colours', name: '--accent-2', value: '#7a5af0' },
  { id: 'gradient', title: 'Gradients and pictures', name: '--gradient', value: 'linear-gradient(180deg, #ffffff, #e8e8ec)' },
  { id: 'font', title: 'Typefaces', name: '--font-display', value: 'ui-serif, Georgia, serif' },
  { id: 'size', title: 'Text sizes', name: '--text-2xl', value: '40px' },
  { id: 'weight', title: 'Weights', name: '--weight-bold', value: '700' },
  { id: 'line', title: 'Line heights', name: '--line-tight', value: '1.2' },
  { id: 'space', title: 'Spacing', name: '--space-12', value: '48px' },
  { id: 'radius', title: 'Corners', name: '--radius-large', value: '16px' },
  { id: 'shadow', title: 'Shadows', name: '--shadow-2', value: '0 8px 24px rgba(0, 0, 0, 0.16)' },
  { id: 'length', title: 'Lengths' },
  { id: 'number', title: 'Numbers' },
  { id: 'time', title: 'Times' },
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
const plain = (value) => /^-?[\d.]+(px|rem|em|%)?$/.exec(value)

export class Tokens {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.find = ''
  }

  draw() {
    const { studio } = this
    const { tokens, scheme, readOnly, board } = studio
    const says = (token) => !this.find || token.name.includes(this.find.toLowerCase())
    const uses = usesOf(board)
    const raw = this.find ? [] : rawColors(board)
    if (!tokens.path && !raw.length) {
      render(html`<fd-empty heading="No tokens yet" description="Colours, sizes and spacing with a name: say each once, and every frame that uses it follows."><button type="button" class="fd-key" ?disabled=${readOnly} @click=${() => studio.attempt(() => this.begin())}>Start with a set</button></fd-empty>`, this.el)
      return
    }
    render(
      html`<div class="find">
          <fd-search placeholder="Find a token" @input=${({ detail }) => ((this.find = detail.value), studio.draw())}></fd-search>
          <fd-segmented label="Which values" .options=${[{ value: 'light', title: 'Light values', icon: 'sun' }, { value: 'dark', title: 'Dark values', icon: 'moon' }]} .value=${live(scheme)} @change=${({ detail }) => ((studio.scheme = detail.value), studio.draw())}></fd-segmented>
        </div>
        <div class="fd-scroll">
          ${KINDS.map((kind) => {
            const list = tokens.list.filter((token) => token.kind === kind.id && says(token))
            if (!list.length && (this.find || !kind.value || !/^(color|space|radius|size)$/.test(kind.id))) return nothing
            return html`<section class="fd-section">
              <h3>${kind.title}<span class="fd-spacer"></span>${kind.value ? html`<button type="button" class="fd-tool" aria-label=${`New: ${kind.title}`} data-tip="New token" ?disabled=${readOnly} @click=${() => studio.attempt(() => this.add(kind))}><fd-icon name="plus" size="15"></fd-icon></button>` : nothing}</h3>
              ${repeat(list, (token) => token.name, (token) => this.row(token, uses.get(token.name) ?? 0))}
            </section>`
          })}
          ${raw.length
            ? html`<section class="fd-section">
                <h3>Colours without a name</h3>
                <div class="raw">${raw.slice(0, 40).map((one) => html`<button type="button" class="swatch" style="--of: ${one.color}" ?disabled=${readOnly} aria-label=${`${one.color}, ${one.n} times: give it a name`} data-tip=${`${one.color}, ${one.n === 1 ? 'once' : `${one.n} times`}${one.token ? `: it is ${one.token.slice(2)}` : ''}`} @click=${() => studio.attempt(() => this.name(one))}></button>`)}</div>
                <p class="fd-caption">Written out where they are used. Press one to name it: the token takes its place everywhere.</p>
              </section>`
            : nothing}
        </div>`,
      this.el,
    )
  }

  row(token, uses) {
    const { studio } = this
    const { readOnly, scheme, tokens } = studio
    const dark = scheme === 'dark'
    const value = (dark && token.dark) || token.value
    const set = (to, live = false) => studio.adjust(`Set ${token.name.slice(2)}`, (draft) => setToken(draft, tokens.path, token.name, to, dark && (token.dark || token.kind === 'color') ? 'dark' : 'base'), { live, join: `token ${token.name} ${scheme}` })
    const number = plain(value)
    const control =
      token.kind === 'color'
        ? html`<fd-color label=${token.name} ?disabled=${readOnly} .resolve=${(v) => resolve(tokens, v, scheme)} .swatches=${tokens.list.filter((t) => t.kind === 'color' && t !== token).map((t) => ({ value: `var(${t.name})`, title: t.name.slice(2), shows: resolve(tokens, `var(${t.name})`, scheme) }))} .value=${live(value)} @input=${({ detail }) => set(detail.value, true)} @change=${({ detail }) => detail.value && set(detail.value)}></fd-color>`
        : number
          ? html`<fd-number tip=${token.name} label=" " unit=${number[1] ?? ''} step=${number[1] === 'px' || token.kind === 'weight' ? (token.kind === 'weight' ? 100 : 1) : 0.05} ?disabled=${readOnly} .value=${live(parseFloat(value))} @input=${({ detail }) => set(`${detail.value}${number[1] ?? ''}`, true)} @change=${({ detail }) => set(`${detail.value}${number[1] ?? ''}`)}></fd-number>`
          : html`<input class="plain" aria-label=${token.name} ?readonly=${readOnly} .value=${typing(value, `${token.name} ${scheme}`)} @change=${(event) => event.target.value.trim() && set(event.target.value.trim())} />`
    return html`<div class="token-row" ?data-soft=${dark && !token.dark && token.kind === 'color'} @contextmenu=${(event) => (event.preventDefault(), event.stopPropagation(), this.menu(event, token, uses))}>
      ${sample(token, value)}
      <span class="what" data-tip=${`${token.name}: used ${uses === 1 ? 'once' : `${uses} times`}`}>${token.name.slice(2)}</span>
      ${control}
      <button type="button" class="fd-tool" aria-label=${`More about ${token.name}`} @click=${(event) => this.menu(event.currentTarget, token, uses)}><fd-icon name="ellipsis-vertical" size="14"></fd-icon></button>
    </div>`
  }

  menu(at, token, uses) {
    const { studio } = this
    const { readOnly, bridge, tokens } = studio
    const act = (title, work) => () => studio.attempt(() => studio.act(title, work))
    bridge.menu(at, [
      { title: 'Rename', icon: 'pencil', disabled: readOnly, run: () => studio.attempt(() => this.rename(token)) },
      { title: 'Copy its name', icon: 'copy', run: () => studio.canvas.oncopy(`var(${token.name})`) },
      token.dark && { title: 'Same in the dark', icon: 'contrast', disabled: readOnly, run: act(`${token.name.slice(2)} the same in the dark`, (draft) => setToken(draft, tokens.path, token.name, token.value, 'dark')) },
      null,
      { title: uses ? `Delete, and write its value in ${uses === 1 ? 'its place' : `${uses} places`}` : 'Delete', icon: 'trash', danger: true, disabled: readOnly, run: act(`Delete ${token.name.slice(2)}`, (draft) => dropToken(draft, tokens.path, token.name)) },
    ])
  }

  async rename(token) {
    const { value } = await this.studio.bridge.ui.prompt({ title: `Rename ${token.name.slice(2)}`, text: 'Wherever the board uses it, it gets the new name.', label: 'Its name', value: token.name, confirm: 'Rename' })
    if (value === null || !value.trim() || value.trim() === token.name) return
    const to = named(value)
    this.studio.act(`Rename ${token.name.slice(2)} to ${to.slice(2)}`, (draft) => renameToken(draft, this.studio.tokens.path, token.name, to))
  }

  async add(kind) {
    const { studio } = this
    const { value } = await studio.bridge.ui.prompt({ title: 'New token', text: 'Name what it is for, not what it looks like.', label: 'Its name', placeholder: kind.name, confirm: 'Add it' })
    if (value === null) return
    const name = named(value.trim() || kind.name)
    if (studio.tokens.list.some((token) => token.name === name)) throw new Error(`There is a token ${name} already`)
    studio.act(`New token ${name.slice(2)}`, (draft) => setToken(draft, tokensFile(draft), name, kind.value))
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
      const lines = (at) => FIRST.filter((token) => token[at]).map((token) => `  ${token[0]}: ${token[at]};`).join('\n')
      draft.write(tokensFile(draft), `/* The board's design tokens: every frame links this file, so a change here changes every screen. */\n:root {\n${lines(1)}\n}\n\n@media (prefers-color-scheme: dark) {\n  :root {\n${lines(2).replace(/^/gm, '  ')}\n  }\n}\n`)
    })
  }
}

const named = (text) => `--${latin(text).trim().replace(/^-+/, '').replace(/[^A-Za-z0-9_]+/g, '-').replace(/^-+|-+$/g, '')}`

// sample shows a token that is no colour as what it is for.
function sample({ kind }, value) {
  if (kind === 'radius') return html`<i class="sample" style="border-radius: min(${value}, 11px) 0 0 0" data-kind="corner"></i>`
  if (kind === 'space') return html`<i class="sample" data-kind="space"><b style="width: min(${value}, 22px)"></b></i>`
  if (kind === 'shadow') return html`<i class="sample" data-kind="shadow" style="box-shadow: ${value}"></i>`
  if (kind === 'gradient' && !/url\(/i.test(value)) return html`<i class="sample" data-kind="paint" style="background: ${value}"></i>`
  if (kind === 'font') return html`<i class="sample" data-kind="words" style="font-family: ${value}">Ag</i>`
  if (kind === 'weight') return html`<i class="sample" data-kind="words" style="font-weight: ${value}">Ag</i>`
  // Each is larger than the one before it, and the largest has room as well.
  if (kind === 'size') return html`<i class="sample" data-kind="words" style="font-size: clamp(8px, min(${value} * 0.6, 8px + ${value} * 0.15), 18px)">Ag</i>`
  return nothing
}
