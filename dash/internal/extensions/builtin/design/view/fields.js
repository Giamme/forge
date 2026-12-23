// fields.js: the controls of a style: each reads what the elements picked have, shows it live while it moves
// and writes it once. A value may be one of the board's tokens; the file keeps the token, not what it comes to.
import { html, live, nothing, render } from '../~kit/html.js'
import { said } from '../doc/style.js'
import { resolve } from '../doc/tokens.js'

const ALIAS = /^var\(\s*(--[\w-]+)\s*\)$/
export const aliasOf = (value) => ALIAS.exec(value ?? '')?.[1] ?? null
const round = (n, digits = 2) => Number(n.toFixed(digits))

// inUnit writes a length in the unit the file has there: rem stays rem, the rest is pixels.
export const inUnit = (to, was) => (/^-?[\d.]+rem$/.test(was ?? '') ? `${round(to / 16, 4)}rem` : to === 0 ? '0' : `${round(to)}px`)

// UNITS are the units a length may be typed in beside pixels.
export const UNITS = '% rem em vw vh ch'
export const OTHER = /^-?[\d.]+(%|rem|em|vw|vh|ch)$/

export class Fields {
  constructor(studio) {
    this.studio = studio
  }

  // start is called before the controls are drawn: they read what is picked from here on.
  start(items) {
    this.items = items.map((item) => ({ ...item, rules: this.studio.hold(item).rules, shows: (name) => item.view.shows(item.key, name) }))
  }

  // look is one style of what is picked: said is what the files say of it, null when they do not; shown is
  // what comes of it; token, the token it is; mixed, that it is not the same everywhere.
  look(name) {
    const all = this.items.map(({ rules, shows }) => {
      const found = said(rules, name)
      const shown = shows(name)
      // A line is drawn in whole dots of the screen: what the file says of it is truer.
      const line = /^(border|outline).*-width$/.test(name) && parseFloat(shown) > 0 && /^[\d.]+px$/.test(found?.value) ? found.value : shown
      return { said: found?.value ?? null, own: !!found?.entry.own, shown: line }
    })
    const [first] = all
    return { ...first, token: aliasOf(first.said), mixed: all.some((one) => one.shown !== first.shown || aliasOf(one.said) !== aliasOf(first.said)) }
  }

  // gone is what to write for a property to be as if nobody had said it: nothing, or its first value where a
  // rule that others share says it.
  gone(name, first) {
    const now = this.look(name)
    return now.said !== null && !now.own ? first : null
  }

  tokens = (kinds) => this.studio.tokens.list.filter((token) => kinds.includes(token.kind))

  // shows is what a value comes to where the first of what is picked stands: a page, or an element, may give a token
  // another value than the board does.
  shows(value) {
    const [{ shows }] = this.items
    return resolve(this.studio.tokens, String(value).replace(/var\((--[\w-]+)\)/g, (whole, name) => shows(name)?.trim() || whole), this.studio.scheme)
  }

  set = (title, values, live = false) => this.studio.style(title, values, { live })

  // number is a length or a count. names are the properties it writes, the first the one it shows.
  number(names, { label, icon, tip, kinds = [], unit = 'px', min, max, step, digits, words = [], clears, title = tip, to = null, from = parseFloat }) {
    const now = this.look(names[0])
    const mixed = now.mixed || names.slice(1).some((name) => this.look(name).shown !== now.shown)
    const read = from(now.shown, this.items[0].shows)
    // What is no length in pixels shows as it is said: 50%.
    const odd = unit === 'px' && OTHER.test(now.shown) ? now.shown : null
    const value = mixed ? null : (odd ?? (Number.isFinite(read) ? round(read) : (words.find((word) => now.shown === word) ?? null)))
    const write = (next) => {
      const said = next === null ? clears : typeof next === 'string' ? next : to ? to(next, now.said) : inUnit(next, now.said)
      return Object.fromEntries(names.map((name) => [name, said === null ? this.gone(name, '0') : said]))
    }
    const off = this.studio.readOnly
    const bound = mixed ? null : now.token
    const choices = this.tokens(kinds)
    if (bound) {
      return html`<button type="button" class="token" data-tip=${`${tip}: ${bound}, ${now.shown}`} aria-label=${`${tip}: the token ${bound}`} ?disabled=${off} @click=${(event) => this.choose(event.currentTarget, { kinds, title, names, bound, value: now.shown })}>
        ${icon ? html`<fd-icon name=${icon} size="14"></fd-icon>` : html`<b>${label}</b>`}<span>${bound.slice(2)}</span>
      </button>`
    }
    return html`<div class="bound">
      <fd-number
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
        ?disabled=${off}
        .value=${live(value)}
        @input=${({ detail }) => this.set(title, write(detail.value), true)}
        @change=${({ detail }) => this.set(title, write(detail.value))}
      ></fd-number>
      ${choices.length && !off
        ? html`<button type="button" class="bind" aria-label=${`Use a token for ${tip}`} data-tip="Use a token" @click=${(event) => this.choose(event.currentTarget, { kinds, title, names })}><fd-icon name="diamond" size="11"></fd-icon></button>`
        : nothing}
    </div>`
  }

  // color is a colour, or nothing.
  color(name, { label, title = label, none = 'transparent', more = {}, clears = true, wide = true }) {
    const now = this.look(name)
    const shows = now.said ?? now.shown
    const empty = /^(transparent|none|rgba\(0, 0, 0, 0\))$/.test(now.shown)
    const colors = this.tokens(['color'])
    const { studio } = this
    const write = (to) => (to === null ? { [name]: this.gone(name, none) } : { [name]: to, ...more })
    return html`<fd-color
      class=${wide ? 'fd-wide' : ''}
      label=${label}
      placeholder=${now.mixed ? 'Mixed' : 'None'}
      ?clearable=${clears}
      ?disabled=${studio.readOnly}
      .resolve=${(value) => this.shows(value)}
      .swatches=${colors.map((token) => ({ value: `var(${token.name})`, title: token.name.slice(2), token: token.name, shows: this.shows(`var(${token.name})`) }))}
      .value=${live(now.mixed || empty ? null : hexed(shows))}
      @input=${({ detail }) => this.set(title, write(detail.value), true)}
      @change=${({ detail }) => this.set(title, write(detail.value))}
    ></fd-color>`
  }

  // pick is a choice of words from a list.
  pick(name, { label, title = label, options, kinds = [], read = (now) => now.shown, write = (value) => ({ [name]: value }) }) {
    const now = this.look(name)
    const tokens = this.tokens(kinds).map((token) => ({ value: `var(${token.name})`, title: token.name.slice(2), group: 'Tokens' }))
    const value = now.mixed ? '' : now.token ? `var(${now.token})` : read(now)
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

  // choose opens the board's tokens of some kinds beside a control: the one picked is written.
  choose(anchor, { kinds, title, names, bound = null, value = null }) {
    const list = this.tokens(kinds)
    const popover = document.getElementById('bind')
    const done = (to) => {
      popover.close()
      this.set(title, Object.fromEntries(names.map((name) => [name, to])))
    }
    render(
      html`<div class="fd-caption">${title}</div>
        <div class="choices">
          ${list.map((token) => html`<button type="button" class="choice" aria-current=${token.name === bound} @click=${() => done(`var(${token.name})`)}><span>${token.name.slice(2)}</span><small>${token.shows}</small></button>`)}
        </div>
        ${bound ? html`<button type="button" class="fd-key" data-variant="ghost" data-size="small" @click=${() => done(value)}><fd-icon name="unlink" size="13"></fd-icon>Keep ${value} without the token</button>` : nothing}`,
      popover,
    )
    popover.open(anchor, { side: 'left', gap: 8 })
    popover.querySelector('[aria-current="true"], .choice')?.focus()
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
