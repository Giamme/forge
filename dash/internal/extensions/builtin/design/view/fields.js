// fields.js: the controls of a style: each reads what the elements picked have, shows it live while it moves
// and writes it once. A value may be one of the board's tokens; the file keeps the token, not what it comes to.
import { html, live, nothing, render } from '../~kit/html.js'
import { rulesOf, said, unsaid } from '../doc/style.js'
import { paints, resolve } from '../doc/tokens.js'

// A token may hold only the numbers of a colour: hsl(var(--accent)) is the token --accent then.
const ALIAS = /^(?:(?:rgb|hsl|hwb|lab|lch|oklab|oklch)a?\(\s*var\(\s*(--[\w-]+)\s*\)\s*\)|var\(\s*(--[\w-]+)\s*\))$/
export function aliasOf(value) {
  const found = ALIAS.exec(value ?? '')
  return found?.[1] ?? found?.[2] ?? null
}
const round = (n, digits = 2) => Number(n.toFixed(digits))

// inUnit writes a length in the unit the file has there: rem stays rem, the rest is pixels.
export const inUnit = (to, was) => (/^-?[\d.]+rem$/.test(was ?? '') ? `${round(to / 16, 4)}rem` : to === 0 ? '0' : `${round(to)}px`)

// UNITS are the units a length may be typed in beside pixels.
export const UNITS = '% rem em vw vh ch'
export const OTHER = /^-?[\d.]+(%|rem|em|vw|vh|ch)$/

// HANDED are the styles that an element has from the box it is in, unless it says otherwise.
const HANDED = /^(color|font-(family|size|weight|style)|line-height|letter-spacing|text-(align|transform))$/

export class Fields {
  constructor(studio) {
    this.studio = studio
  }

  // start is called before the controls are drawn: they read what is picked from here on.
  start(items) {
    this.items = items.map((item) => ({ ...item, rules: this.studio.hold(item).rules, shows: (name) => item.view.shows(item.key, name) }))
  }

  // handed is what the nearest box around an element says of a style that it has from there. A browser gives some, as a
  // heading its size, a value of their own.
  handed({ view, key, shows }, name) {
    for (let up = view.page.node(key)?.parent; up?.type === 'element'; up = up.parent) {
      const found = said(rulesOf(view, up.key), name)
      if (found && found.value !== 'inherit') return view.shows(up.key, name) === shows(name) ? found.value : null
    }
    return null
  }

  // look is one style of what is picked: said is what the files say of it, null when they do not; shown is
  // what comes of it; token, the token it is, here or in the box it has it from; mixed, that it is not the same everywhere.
  look(name) {
    const all = this.items.map((item) => {
      const { rules, shows } = item
      const found = said(rules, name, (value) => paints(this.studio.tokens, value))
      const shown = shows(name)
      // A line is drawn in whole dots of the screen: what the file says of it is truer.
      const line = /^(border|outline).*-width$/.test(name) && parseFloat(shown) > 0 && /^[\d.]+px$/.test(found?.value) ? found.value : shown
      const from = HANDED.test(name) && (!found || found.value === 'inherit') ? this.handed(item, name) : found?.value
      return { said: found?.value ?? null, shown: line, token: aliasOf(from) }
    })
    const [first] = all
    return { ...first, mixed: all.some((one) => one.shown !== first.shown || one.token !== first.token) }
  }

  // gone is what to write for a property to be as if nobody had said it: nothing, or its first value where a
  // rule that others share says another.
  gone = (name, first) => unsaid(this.items[0], name, first)

  tokens = (kinds) => this.studio.tokens.list.filter((token) => kinds.includes(token.kind))

  // shows is what a value comes to where the first of what is picked stands: a page, or an element, may give a token
  // another value than the board does.
  shows(value) {
    const [{ shows }] = this.items
    return resolve(this.studio.tokens, String(value).replace(/var\((--[\w-]+)\)/g, (whole, name) => shows(name)?.trim() || whole), this.studio.look)
  }

  set = (title, values, live = false) => this.studio.style(title, values, { live })

  // number is a length or a count, or the token it is. names are the properties it writes, the first the one it shows.
  number(names, options) {
    const { label, icon, tip, kinds = [], title = tip } = options
    const now = this.look(names[0])
    const off = this.studio.readOnly
    if (now.token && !this.isMixed(names)) {
      return html`<button type="button" class="token" data-tip=${`${tip}: ${now.token}, ${now.shown}`} aria-label=${`${tip}: the token ${now.token}`} ?disabled=${off} @click=${(event) => this.choose(event.currentTarget, { kinds, title, names, bound: now.token, value: now.shown, typed: options })}>
        ${icon ? html`<fd-icon name=${icon} size="14"></fd-icon>` : html`<b>${label}</b>`}<span>${now.token.slice(2)}</span>
      </button>`
    }
    return html`<div class="bound">
      ${this.typed(names, options)}
      ${this.tokens(kinds).length && !off
        ? html`<button type="button" class="bind" aria-label=${`Use a token for ${tip}`} data-tip="Use a token" @click=${(event) => this.choose(event.currentTarget, { kinds, title, names })}><fd-icon name="diamond" size="11"></fd-icon></button>`
        : nothing}
    </div>`
  }

  isMixed = (names) => {
    const now = this.look(names[0])
    return now.mixed || names.slice(1).some((name) => this.look(name).shown !== now.shown)
  }

  // typed is the field of a number, to type in or to pull. What it writes takes the place of a token. as says it in other
  // words than each of names by itself.
  typed(names, { label, icon, tip, unit = 'px', min, max, step, digits, words = [], clears, title = tip, to = null, from = parseFloat, as = null }) {
    const now = this.look(names[0])
    const mixed = this.isMixed(names)
    const read = from(now.shown, this.items[0].shows)
    // What is no length in pixels shows as it is said: 50%.
    const odd = unit === 'px' && OTHER.test(now.shown) ? now.shown : null
    const value = mixed ? null : (odd ?? (Number.isFinite(read) ? round(read) : (words.find((word) => now.shown === word) ?? null)))
    const write = (next) => {
      const said = next === null ? clears : typeof next === 'string' ? next : to ? to(next, now.said) : inUnit(next, now.said)
      return as ? as(said) : Object.fromEntries(names.map((name) => [name, said === null ? this.gone(name, '0') : said]))
    }
    return html`<fd-number
      label=${label ?? nothing}
      icon=${icon ?? nothing}
      tip=${tip}
      unit=${unit}
      min=${min ?? nothing}
      max=${max ?? nothing}
      step=${step ?? nothing}
      digits=${digits ?? nothing}
      words=${words.join(' ') || nothing}
      units=${unit === 'px' ? UNITS : nothing}
      placeholder=${mixed ? 'Mixed' : nothing}
      ?clearable=${clears !== undefined}
      ?disabled=${this.studio.readOnly}
      .value=${live(value)}
      @input=${({ detail }) => this.set(title, write(detail.value), true)}
      @change=${({ detail }) => this.set(title, write(detail.value))}
    ></fd-number>`
  }

  // swatches are the board's colours, to be chosen by their names.
  swatches = () => this.tokens(['color']).map((token) => ({ value: token.use, title: token.name.slice(2), token: token.name, shows: this.shows(token.use) }))

  // useOf is what a style says to have a token.
  useOf = (name) => this.studio.tokens.list.find((token) => token.name === name)?.use ?? `var(${name})`

  // color is a colour, or nothing: of a property, or of several that have the same one.
  color(name, { label, title = label, none = 'transparent', more = {}, clears = true, wide = true }) {
    const names = [name].flat()
    const now = this.look(names[0])
    const mixed = this.isMixed(names)
    const shows = now.token ? this.useOf(now.token) : (now.said ?? now.shown)
    const empty = /^(transparent|none|rgba\(0, 0, 0, 0\))$/.test(now.shown)
    const { studio } = this
    const write = (to) => ({ ...Object.fromEntries(names.map((one) => [one, to ?? this.gone(one, none)])), ...(to === null ? {} : more) })
    return html`<fd-color
      class=${wide ? 'fd-wide' : ''}
      label=${label}
      placeholder=${mixed ? 'Mixed' : 'None'}
      ?clearable=${clears}
      ?disabled=${studio.readOnly}
      .resolve=${(value) => this.shows(value)}
      .swatches=${this.swatches()}
      .value=${live(mixed || empty ? null : hexed(shows))}
      @input=${({ detail }) => this.set(title, write(detail.value), true)}
      @change=${({ detail }) => this.set(title, write(detail.value))}
    ></fd-color>`
  }

  // pick is a choice of words from a list.
  pick(name, { label, title = label, options, kinds = [], read = (now) => now.shown, write = (value) => ({ [name]: value }) }) {
    const now = this.look(name)
    const tokens = this.tokens(kinds).map((token) => ({ value: `var(${token.name})`, title: token.name.slice(2), group: 'Tokens' }))
    // A token that is none of these, such as one that a class library keeps for itself, is what it comes to.
    const value = now.mixed ? '' : now.token && tokens.some((token) => token.value === `var(${now.token})`) ? `var(${now.token})` : read(now)
    return html`<fd-select
      label=${label}
      ?disabled=${this.studio.readOnly}
      .options=${[...tokens, ...options.map((option) => (tokens.length && !option.group ? { ...option, group: 'Values' } : option))]}
      .value=${live(value)}
      @change=${({ detail }) => this.set(title, write(detail.value))}
    ></fd-select>`
  }

  // segments is a choice of a few, side by side.
  segments(name, { label, title = label, options, read = (now) => now.shown, write = (value) => ({ [name]: value }), clears = false }) {
    const now = this.look(name)
    return html`<fd-segmented
      label=${label}
      ?clearable=${clears}
      ?disabled=${this.studio.readOnly}
      .options=${options}
      .value=${live(now.mixed ? null : read(now))}
      @change=${({ detail }) => this.set(title, write(detail.value))}
    ></fd-segmented>`
  }

  // choose opens the board's tokens of some kinds beside a control, or at a place: the one picked is written. With typed,
  // the options of a number, that stands over them. It answers the popover.
  choose(anchor, { kinds, title, names, bound = null, value = null, typed = null }) {
    const list = this.tokens(kinds)
    const popover = document.getElementById('bind')
    const done = (to) => {
      popover.close()
      this.set(title, Object.fromEntries(names.map((name) => [name, to])))
    }
    render(
      html`<div class="fd-caption">${title}</div>
        ${typed ? html`<div class="typed" @keydown=${(event) => event.key === 'Enter' && popover.close()}>${this.typed(names, { ...typed, title })}</div>` : nothing}
        <div class="choices">
          ${list.map((token) => html`<button type="button" class="choice" aria-current=${token.name === bound} @click=${() => done(`var(${token.name})`)}><span>${token.name.slice(2)}</span><small>${token.shows}</small></button>`)}
        </div>
        ${bound && value ? html`<button type="button" class="fd-key" data-variant="ghost" data-size="small" @click=${() => done(value)}><fd-icon name="unlink" size="13"></fd-icon>Keep ${value} without the token</button>` : nothing}`,
      popover,
    )
    popover.open(anchor, { side: anchor instanceof Element ? 'left' : 'bottom', gap: 8 })
    const first = typed ? 'fd-number' : '[aria-current="true"]'
    ;(popover.querySelector(first) ?? popover.querySelector('.choice'))?.focus()
    return popover
  }
}

// hexed writes a colour the browser computed as people write it.
export function hexed(value) {
  const rgb = /^rgba?\(([\d.]+), ([\d.]+), ([\d.]+)(?:, ([\d.]+))?\)$/.exec(value ?? '')
  if (!rgb) return value
  const two = (n) => Math.round(n).toString(16).padStart(2, '0')
  const [r, g, b] = rgb.slice(1, 4).map(Number)
  return `#${two(r)}${two(g)}${two(b)}${rgb[4] === undefined ? '' : two(Number(rgb[4]) * 255)}`
}
