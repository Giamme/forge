// token.js: all of one token, beside its row: what it is for, whether it is outdated, its parts where it is a text style, where the
// board uses it, and another one in its place.
import { html, live, nothing, render, typing } from '../~kit/html.js'
import { copiesOf } from '../doc/components.js'
import { textStyles } from '../doc/lettering.js'
import { keyOf, SCHEME, whenOf } from '../doc/modes.js'
import { calledMode } from '../doc/switching.js'
import { replaceToken, resolve, setAbout, valueIn } from '../doc/tokens.js'
import { placesOf } from '../doc/uses.js'
import { edit, pickCopies } from './copies.js'
import { styleParts } from './styles.js'

// isTheirs says that a token is of the design system, whichever board shows it.
const isTheirs = (board, token) => board.isSystem || token.system || !!token.over
const times = (n) => (n === 1 ? 'once' : `${n} times`)
const MOST = 60 // places listed

export class TokenSheet {
  constructor(studio, { mode, menu }) {
    this.studio = studio
    this.modeOf = mode
    this.menu = menu
    this.name = null
    this.to = ''
  }

  get popover() {
    return document.getElementById('token')
  }

  open(anchor, name) {
    this.name = name
    this.to = ''
    this.kept = null
    this.draw()
    const { popover } = this
    popover.open(anchor, { side: 'right', gap: 12 })
    // Beside the whole pane: the value of the token stays in sight.
    const edge = anchor.closest?.('.fd-pane')?.getBoundingClientRect().right ?? 0
    popover.style.left = `${Math.max(parseFloat(popover.style.left), Math.min(edge + 8, innerWidth - popover.offsetWidth - 6))}px`
  }

  // draw shows it as the board has it by now; one that went closes it.
  draw() {
    const { studio, popover, name } = this
    if (!name) return
    const token = studio.tokens.list.find((one) => one.name === name)
    if (!token || !popover) {
      this.name = null
      popover?.close()
      return
    }
    const { readOnly, tokens } = studio
    const say = (change, title) => studio.attempt(() => studio.act(title, (draft) => setAbout(draft, name, { about: token.about, outdated: token.outdated, instead: token.instead, ...change })))
    const kin = tokens.list.filter((one) => one !== token && one.kind === token.kind && !one.of)
    const style = token.kind === 'type' && textStyles(tokens).find((one) => one.name === name)
    render(
      html`<header><b>${name.slice(2)}</b>${token.system ? html`<span class="fd-caption">Design system</span>` : nothing}<button type="button" class="fd-tool" aria-label=${`More about ${name}`} @click=${(event) => this.menu(event.currentTarget, token)}><fd-icon name="ellipsis" size="15"></fd-icon></button></header>
        ${style ? html`<p class="speaks" style=${speaks(tokens, style, studio.look)}>${style.title}</p>${styleParts(studio, style, keyOf(this.modeOf(token)))}` : nothing}
        <fd-field label="What it is for"><textarea rows="2" maxlength="300" ?readonly=${readOnly} .value=${typing(token.about ?? '', `about ${name}`)} @change=${({ target }) => say({ about: target.value.trim() || null }, `Say what ${name.slice(2)} is for`)}></textarea></fd-field>
        <fd-switch label="Outdated" ?checked=${live(!!token.outdated)} ?disabled=${readOnly} @change=${({ detail }) => say(detail.value ? { outdated: true } : { outdated: null, instead: null }, detail.value ? `${name.slice(2)} is outdated` : `${name.slice(2)} is not outdated`)}></fd-switch>
        ${token.outdated && kin.length ? html`<fd-select label="Use instead" ?disabled=${readOnly} .options=${[{ value: '', title: 'Use instead…' }, ...kin.map((one) => ({ value: one.name, title: one.name.slice(2) }))]} .value=${live(token.instead ?? '')} @change=${({ detail }) => say({ outdated: true, instead: detail.value || null }, `Instead of ${name.slice(2)}`)}></fd-select>` : nothing}
        ${this.modes(token)}
        ${this.uses(token)}
        ${this.another(token, kin)}`,
      popover,
    )
  }

  // modes are the values that it has otherwise: a press shows the canvas in one.
  modes(token) {
    const { studio } = this
    const others = [...(token.dark === null ? [] : [[{ [SCHEME]: 'dark' }, token.dark]]), ...Object.entries(token.modes).map(([key, value]) => [whenOf(key), value])]
    if (!others.length) return nothing
    const show = (when) => {
      if (when[SCHEME]) studio.scheme = when[SCHEME]
      for (const [group, mode] of Object.entries(when)) if (group !== SCHEME) studio.setLook(group, mode)
      studio.draw()
    }
    return html`<section><h3>Otherwise</h3>${others.map(([when, value]) => html`<button type="button" class="row" data-tip="Show the canvas so" @click=${() => show(when)}><span>${Object.values(when).map(calledMode).join(', ')}</span><small>${value}</small></button>`)}</section>`
  }

  uses(token) {
    const { studio } = this
    const { board, canvas } = studio
    // It is asked again only for another board: to look through all files takes a while.
    if (this.kept?.turns !== board.turns || this.kept.name !== token.name) this.kept = { turns: board.turns, name: token.name, places: placesOf(board, token.name) }
    const { places } = this.kept
    const row = (icon, title, n, go) => html`<button type="button" class="row" @click=${() => studio.attempt(go)}><fd-icon name=${icon} size="13"></fd-icon><span>${title}</span>${n > 1 ? html`<small>${n}</small>` : nothing}</button>`
    const picks = (id, keys, selectors) => {
      const view = canvas.viewOf(id)
      const found = [...new Set([...keys, ...selectors.flatMap((selector) => quietly(() => view?.find(selector)) ?? [])])]
      studio.pick(found.length ? found.map((key) => ({ frame: id, key })) : [{ frame: id }], { show: true })
    }
    // The elements of a rule that several frames have are picked where the first of them is.
    const ofRule = ({ selector }) => {
      const frame = board.frames.find(({ id }) => quietly(() => canvas.viewOf(id)?.find(selector))?.length)
      if (!frame) throw new Error(`Nothing on the canvas is ${selector}`)
      picks(frame.id, [], [selector])
    }
    const rows = [
      ...places.frames.map((one) => row('frame', one.title, one.n, () => one.id && picks(one.id, one.keys, one.selectors))),
      ...places.components.map((one) => row('component', one.name, one.n, () => (copiesOf(board, one.name).some(({ file }) => board.frames.some((frame) => frame.file === file)) ? pickCopies(studio, one.name) : edit(studio, one.name)))),
      ...places.rules.map((one) => row('braces', one.selector, one.n, () => ofRule(one))),
      ...places.tokens.map((name) => row('diamond', name.slice(2), 1, () => this.open(this.popover.anchor ?? this.popover, name))),
    ]
    return html`<section><h3>${places.n ? `Used ${times(places.n)}` : 'Not used'}</h3>${rows.length ? html`<div class="places">${rows.slice(0, MOST)}</div>` : nothing}${rows.length > MOST ? html`<p class="fd-caption">And in ${rows.length - MOST} more places.</p>` : nothing}</section>`
  }

  another(token, kin) {
    const { studio, to } = this
    const n = this.kept.places.n
    if (!n || !kin.length || studio.readOnly) return nothing
    const chosen = kin.find((one) => one.name === (to || token.instead))
    const replace = () => studio.attempt(async () => {
      const { board } = studio
      const title = `${chosen.name.slice(2)} in the place of ${token.name.slice(2)}`
      await studio.act(title, (draft) => replaceToken(draft, token.name, chosen.name))
      // Of the design system both are on the other boards too.
      if (isTheirs(board, token) && isTheirs(board, chosen)) board.goesOn(({ replaceOnOthers }) => replaceOnOthers(board.bridge, board.name, token.name, chosen.name, title))
    })
    return html`<section class="another">
      <fd-select label="Another in its place" .options=${[{ value: '', title: 'Another in its place…' }, ...kin.map((one) => ({ value: one.name, title: one.name.slice(2) }))]} .value=${live(chosen?.name ?? '')} @change=${({ detail }) => ((this.to = detail.value), this.draw())}></fd-select>
      <button type="button" class="fd-key" data-size="small" ?disabled=${!chosen} @click=${replace}>Replace it everywhere</button>
    </section>`
  }
}

// speaks is a text style as the page of Design can show it: with what its tokens stand for.
export const speaks = (tokens, style, look, size = '') =>
  [`font: ${resolve(tokens, valueIn(style.token, look), look)}`, style.tracking && `letter-spacing: ${resolve(tokens, style.tracking, look)}`, style.case && `text-transform: ${resolve(tokens, style.case, look)}`, size && `font-size: ${size}`].filter(Boolean).join('; ')

function quietly(work) {
  try {
    return work()
  } catch {
    return null // a selector that this browser does not know
  }
}
