// token.js: all of one token, beside its row: what it is for, whether it is outdated, its parts where it is a text style, where it is
// used, and another one in its place. Where nothing beside it sets its value, as on the page of a design system, it does that
// too, in each mode.
import { html, live, nothing, render, typing } from '../~kit/html.js'
import { textStyles } from '../doc/lettering.js'
import { keyOf, SCHEME, whenOf } from '../doc/modes.js'
import { calledMode, looksIn, titled } from '../doc/switching.js'
import { isSaidIn, resolve, setAbout, valueIn } from '../doc/tokens.js'
import { anotherPart, placesFor, replaceEverywhere } from './places.js'
import { styleParts } from './styles.js'
import { menuOf } from './tokenwork.js'
import { modeOf, valueField } from './values.js'

export class TokenSheet {
  // sets says that its values are set here.
  constructor(studio, { sets = false } = {}) {
    this.studio = studio
    this.sets = sets
    this.places = placesFor(studio)
    this.name = null
    this.to = ''
    this.more = new Set() // the modes in which it says nothing, and that somebody asked for
  }

  // renamed is told that a token gets another name: its sheet stays open.
  renamed = (was, now) => {
    if (this.name === was) this.name = now
  }

  menu(at, token) {
    this.studio.bridge.menu(at, menuOf(this.studio, token, { renamed: this.renamed }))
  }

  get popover() {
    return document.getElementById('token')
  }

  open(anchor, name) {
    this.name = name
    this.to = ''
    this.more.clear()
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
    popover.toggleAttribute('data-sets', this.sets)
    const { readOnly, tokens } = studio
    const say = (change, title) => studio.attempt(() => studio.act(title, (draft) => setAbout(draft, name, { about: token.about, outdated: token.outdated, instead: token.instead, ...change })))
    const kin = tokens.list.filter((one) => one !== token && one.kind === token.kind && !one.of)
    render(
      html`<header><b>${name.slice(2)}</b>${token.system ? html`<span class="fd-caption">Design system</span>` : nothing}<button type="button" class="fd-tool" aria-label=${`More about ${name}`} @click=${(event) => this.menu(event.currentTarget, token)}><fd-icon name="ellipsis" size="15"></fd-icon></button></header>
        ${this.says(token)}
        <fd-field label="What it is for"><textarea rows="2" maxlength="300" ?readonly=${readOnly} .value=${typing(token.about ?? '', `about ${name}`)} @change=${({ target }) => say({ about: target.value.trim() || null }, `Say what ${name.slice(2)} is for`)}></textarea></fd-field>
        <fd-switch label="Outdated" ?checked=${live(!!token.outdated)} ?disabled=${readOnly} @change=${({ detail }) => say(detail.value ? { outdated: true } : { outdated: null, instead: null }, detail.value ? `${name.slice(2)} is outdated` : `${name.slice(2)} is not outdated`)}></fd-switch>
        ${token.outdated && kin.length ? html`<fd-select label="Use instead" ?disabled=${readOnly} .options=${[{ value: '', title: 'Use instead…' }, ...kin.map((one) => ({ value: one.name, title: one.name.slice(2) }))]} .value=${live(token.instead ?? '')} @change=${({ detail }) => say({ outdated: true, instead: detail.value || null }, `Instead of ${name.slice(2)}`)}></fd-select>` : nothing}
        ${this.sets ? nothing : this.modes(token)}
        ${this.uses(token, kin)}`,
      popover,
    )
  }

  // says is what it is: the parts of a text style below a line in it, or, where that is set here, its value in each mode.
  says(token) {
    const { studio } = this
    const { tokens } = studio
    const style = token.kind === 'type' && textStyles(tokens).find((one) => one.name === token.name)
    if (!style) return this.sets ? this.values(token) : nothing
    return html`<p class="speaks" style=${speaks(tokens, style, studio.look)}>${style.title}</p>${styleParts(studio, style, keyOf(modeOf(studio, token)))}`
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

  // values are the fields of what it is in each mode that says something of it. The other modes can be asked for.
  values(token) {
    const { studio, more } = this
    const looks = looksIn(studio.tokens)
    // A colour has a value for the dark or is to get one.
    const isOn = ({ key }) => key === 'base' || isSaidIn(token, key) || more.has(key) || (key === 'dark' && token.kind === 'color')
    const others = looks.filter((one) => !isOn(one))
    return html`<div class="each">${titled(looks.filter(isOn)).map(({ key, title, look }) => html`<div ?data-soft=${key !== 'base' && !isSaidIn(token, key)}><span>${title}</span>${valueField(studio, token, { mode: key, look, label: looks.length > 1 ? `${token.name}, ${title.toLowerCase()}` : token.name })}</div>`)}
      ${others.length ? html`<fd-select label="Another value for a mode" ?disabled=${studio.readOnly} .options=${[{ value: '', title: 'Another value for…' }, ...others.map(({ key, title }) => ({ value: key, title }))]} .value=${live('')} @change=${({ detail }) => (detail.value && more.add(detail.value), this.draw())}></fd-select>` : nothing}
    </div>`
  }

  uses(token, kin) {
    const { studio, places, to } = this
    const found = places.of('token', token)
    const chosen = kin.find((one) => one.name === (to || token.instead))
    return html`<section>${places.part('token', token, { found, show: (name) => this.open(this.popover.anchor ?? this.popover, name) })}</section>
      ${found.n && kin.length && !studio.readOnly ? html`<section>${anotherPart(studio, { kin: kin.map((one) => ({ value: one.name, title: one.name.slice(2) })), chosen: chosen?.name, choose: (name) => ((this.to = name), this.draw()), replace: () => replaceEverywhere(studio, token, chosen) })}</section>` : nothing}`
  }
}

// speaks is a text style as the page of Design can show it: with what its tokens stand for.
export const speaks = (tokens, style, look, size = '') =>
  [`font: ${resolve(tokens, valueIn(style.token, look), look)}`, style.tracking && `letter-spacing: ${resolve(tokens, style.tracking, look)}`, style.case && `text-transform: ${resolve(tokens, style.case, look)}`, size && `font-size: ${size}`].filter(Boolean).join('; ')
