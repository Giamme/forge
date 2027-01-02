// controls.js: the controls an extension that is an app of its own is made of, beside elements.js. As
// those, they draw in the page's own DOM, are styled by forge-kit.css with the app's tokens, set text as
// text, and work from the keyboard. A control with a value tells 'input' while it is being changed (a
// drag, a key held) and 'change' once, when it is done; both carry detail.value.
//
//   <fd-icon name="layers" size="16"></fd-icon>            an icon of icons.js, in the text colour
//   <button data-tip="Frame" data-keys="F">                a tooltip on any element, with its key; a title is one too
//   <fd-number label="W" value="390" unit="px" min="0">    a number: type, sums, arrows, or drag its label
//   <fd-slider label="Zoom" min="0" max="100" value="40">
//   <fd-switch label="Snap" checked></fd-switch>
//   <fd-select label="Weight">: el.options = [{value, title, group}], el.value
//   <fd-segmented label="Align">: el.options = [{value, title, icon}], el.value
//   <fd-color label="Fill" value="#ff5f53">: el.swatches = [{value, title, token}]
//   <fd-search placeholder="Find a layer"></fd-search>
//   <fd-popover>…</fd-popover>: el.open(anchor), el.close()
//   <fd-handle for="left" min="180" max="420">             the bar between two panes: it sets --left
//   <fd-pane-key for="left" room="420">                    puts a side pane away and brings it back: el.open
//   <fd-tree>: el.rows = [{id, depth, title, icon, open}]  a tree of any length, drawn as it scrolls
//   <fd-progress value="0.4" label="Fetching"></fd-progress>
import { glide } from './glide.js'
import { ICONS } from './icons.js'
import { fit, watchTips } from './tips.js'

function define(name, klass) {
  if (!customElements.get(name)) customElements.define(name, klass)
}

function make(tag, className, attributes = {}) {
  const node = document.createElement(tag)
  if (className) node.className = className
  for (const [name, value] of Object.entries(attributes)) if (value !== undefined && value !== null) node.setAttribute(name, value)
  return node
}

const clamp = (value, least, most) => Math.min(most, Math.max(least, value))

// ---- icons

const drawings = new Map()

// icon is a new <svg> of an icon's drawing; a name the set lacks draws blocks.
export function icon(name, size = 16) {
  if (!drawings.has(name)) {
    const template = document.createElement('template')
    template.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${ICONS[name] ?? ICONS.blocks}</svg>`
    drawings.set(name, template.content.firstChild)
  }
  const svg = drawings.get(name).cloneNode(true)
  svg.setAttribute('width', size)
  svg.setAttribute('height', size)
  return svg
}

define(
  'fd-icon',
  class extends HTMLElement {
    static observedAttributes = ['name', 'size']
    connectedCallback() {
      this.setAttribute('aria-hidden', 'true')
      this.draw()
    }
    attributeChangedCallback() {
      if (this.isConnected) this.draw()
    }
    draw() {
      this.replaceChildren(icon(this.getAttribute('name') ?? 'blocks', Number(this.getAttribute('size')) || 16))
    }
  },
)

// ---- tooltips: data-tip on any element, and data-keys for the key that does the same; or a plain title (tips.js)

let tip = null

function showTip({ text, keys = '', side = 'bottom', box }) {
  tip ??= make('div', 'fd-tip', { role: 'tooltip', popover: 'manual' })
  if (!tip.isConnected) document.body.append(tip)
  tip.replaceChildren(make('span'))
  tip.firstChild.textContent = text
  for (const chord of keys.split(' or ').filter(Boolean)) {
    const cap = make('kbd')
    cap.textContent = caps(chord).join(onMac ? '' : ' ') // as the app's own tips have it
    tip.append(cap)
  }
  if (!tip.matches(':popover-open')) tip.showPopover?.()
  fit(tip.firstChild)
  const { width, height } = tip.getBoundingClientRect()
  const [above, below] = [box.top - height - 6, box.bottom + 6]
  const up = side === 'top' ? above >= 4 : below + height > innerHeight - 4 && above >= 4
  let [left, top] = [box.left + box.width / 2 - width / 2, up ? above : below]
  if (side === 'right' || side === 'left') {
    left = side === 'right' ? box.right + 6 : box.left - width - 6
    top = box.top + box.height / 2 - height / 2
  }
  tip.style.left = `${clamp(left, 4, innerWidth - width - 4)}px`
  tip.style.top = `${clamp(top, 4, innerHeight - height - 4)}px`
}

if (typeof document !== 'undefined') watchTips(window, { show: showTip, hide: () => tip.matches(':popover-open') && tip.hidePopover() })

// ---- number

// How many metres one of each is.
const LENGTHS = { mm: 0.001, cm: 0.01, dm: 0.1, m: 1, km: 1000, in: 0.0254, ft: 0.3048 }

// sum reads what a person types in a number field: a number, a unit after it, + - * / and brackets. Where the field holds a
// length, which its own unit says, any other unit of length is turned into that: 30 cm is 0.3 where it is in metres.
// null is anything else.
export function sum(text, own) {
  let at = 0
  const source = text.replace(/,/g, '.').replace(/\s+/g, '').replace(/(px|%|em|rem|deg|°|ms|s)(?=$|[+\-*/)])/gi, '')
  const peek = () => source[at]
  const number = () => {
    const match = /^\d*\.?\d+(e[+-]?\d+)?|^\d+\.?/.exec(source.slice(at))
    if (!match) return NaN
    at += match[0].length
    const [unit] = (LENGTHS[own] && /^(mm|cm|dm|km|m|in|ft)(?=$|[+\-*/)])/i.exec(source.slice(at))) || []
    if (!unit) return Number(match[0])
    at += unit.length
    // What a thousandth is in binary adds its own crumbs to a number.
    return Number(((Number(match[0]) * LENGTHS[unit.toLowerCase()]) / LENGTHS[own]).toPrecision(12))
  }
  const part = () => {
    if (peek() === '-') {
      at++
      return -part()
    }
    if (peek() === '+') {
      at++
      return part()
    }
    if (peek() === '(') {
      at++
      const inner = terms()
      if (peek() !== ')') return NaN
      at++
      return inner
    }
    return number()
  }
  const factors = () => {
    let left = part()
    while (peek() === '*' || peek() === '/') left = source[at++] === '*' ? left * part() : left / part()
    return left
  }
  const terms = () => {
    let left = factors()
    while (peek() === '+' || peek() === '-') left = source[at++] === '+' ? left + factors() : left - factors()
    return left
  }
  if (!source) return null
  const value = terms()
  return at === source.length && Number.isFinite(value) ? value : null
}

class Valued extends HTMLElement {
  get disabled() {
    return this.hasAttribute('disabled')
  }
  set disabled(on) {
    this.toggleAttribute('disabled', !!on)
  }
  tell(name, value, extra) {
    this.dispatchEvent(new CustomEvent(name, { bubbles: true, detail: { value, ...extra } }))
  }
  // quiet keeps the native events of the control inside from being taken for this one's.
  quiet(control) {
    for (const name of ['input', 'change']) control.addEventListener(name, (event) => event.stopPropagation())
  }
  // off sets the parts that cannot be used while the control is disabled, and says it of the whole, whose
  // words are dimmed with them.
  off(...parts) {
    const off = this.hasAttribute('disabled')
    for (const part of parts) part.disabled = off
    if (off) {
      this.setAttribute('role', 'group')
      this.setAttribute('aria-disabled', 'true')
    } else if (this.hasAttribute('aria-disabled')) {
      this.removeAttribute('role')
      this.removeAttribute('aria-disabled')
    }
  }
  // say has the text field inside show a text. While somebody types something else in it their words stay, unless it is
  // forced.
  say(text, force) {
    const here = document.activeElement === this.input
    if (!force && here && !this.untouched) return
    if (this.input.value !== text) {
      this.input.value = text
      if (here) this.input.select()
    }
    this.said = this.input.value
  }
  // untouched says that nobody typed in it: what stands there is what it showed itself, though the value may be another
  // by now.
  get untouched() {
    return this.input.value === this.said
  }
}

define(
  'fd-number',
  class extends Valued {
    static observedAttributes = ['label', 'icon', 'value', 'unit', 'min', 'max', 'step', 'placeholder', 'disabled', 'tip']
    connectedCallback() {
      if (!this.input) this.build()
      this.draw()
    }
    attributeChangedCallback(name) {
      if (!this.input) return
      if (name === 'value') this._value = undefined
      this.draw()
    }
    // value is a number, a word of the words attribute (auto, fill), or null when there is none.
    get value() {
      if (this._value !== undefined) return this._value
      const text = this.getAttribute('value')
      if (text === null || text === '') return null
      return Number.isNaN(Number(text)) ? text : Number(text)
    }
    set value(value) {
      this._value = value === undefined || value === '' ? null : value
      if (this.input) this.draw()
    }
    get words() {
      return (this.getAttribute('words') ?? '').split(/\s+/).filter(Boolean)
    }
    // other reads a value in one of the units attribute's: '50%' is [50, '%'].
    other(value) {
      const [, n, unit] = /^(-?\d*\.?\d+)\s*([a-z%]+)$/i.exec(value ?? '') ?? []
      return unit && (this.getAttribute('units') ?? '').split(/\s+/).includes(unit.toLowerCase()) ? [Number(n), unit.toLowerCase()] : null
    }
    // now is the number the value holds, whatever its unit.
    get now() {
      return typeof this.value === 'number' ? this.value : (this.other(this.value)?.[0] ?? null)
    }
    build() {
      this.grip = make('span', 'fd-grip')
      this.input = make('input', '', { type: 'text', inputmode: 'decimal', autocomplete: 'off', spellcheck: 'false' })
      this.unit = make('span', 'fd-unit', { 'aria-hidden': 'true' })
      this.append(this.grip, this.input, this.unit)
      this.quiet(this.input)
      this.input.addEventListener('focus', () => this.input.select())
      this.input.addEventListener('blur', () => this.commit())
      this.input.addEventListener('keydown', (event) => {
        if (event.key === 'Enter') {
          this.commit()
          this.input.select()
        } else if (event.key === 'Escape') {
          event.stopPropagation()
          this.draw(true)
          this.input.blur()
        } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
          event.preventDefault()
          const typed = this.sum(this.input.value) ?? this.now ?? 0
          this.move(typed + (event.key === 'ArrowUp' ? 1 : -1) * this.stepOf(event), 'input')
          this.moved = true
          this.input.select()
        }
      })
      this.input.addEventListener('keyup', (event) => {
        if (this.moved && event.key.startsWith('Arrow')) {
          this.moved = false
          this.tell('change', this.value)
        }
      })
      this.grip.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || this.hasAttribute('disabled')) return
        event.preventDefault()
        const from = this.now ?? (Number(this.getAttribute('from')) || 0)
        let last = event.clientX
        let far = 0
        let dragged = false
        this.grip.setPointerCapture(event.pointerId)
        const move = (e) => {
          far += (e.clientX - last) * this.stepOf(e)
          last = e.clientX
          if (!dragged && Math.abs(far) < 2 * this.stepOf(e)) return
          dragged = true
          this.toggleAttribute('data-dragging', true)
          // By whole steps: a page that is scaled has pointers between the pixels.
          this.move(from + Math.round(far / this.stepOf(e)) * this.stepOf(e), 'input')
        }
        const up = () => {
          this.grip.removeEventListener('pointermove', move)
          this.grip.removeEventListener('pointerup', up)
          this.grip.removeEventListener('pointercancel', up)
          this.removeAttribute('data-dragging')
          if (dragged) this.tell('change', this.value)
          else this.input.focus()
        }
        this.grip.addEventListener('pointermove', move)
        this.grip.addEventListener('pointerup', up)
        this.grip.addEventListener('pointercancel', up)
      })
    }
    sum(text) {
      return sum(text, this.getAttribute('in') ?? this.getAttribute('unit'))
    }
    stepOf(event) {
      const step = Number(this.getAttribute('step')) || 1
      return event.shiftKey ? step * 10 : event.altKey ? step / 10 : step
    }
    fit(value) {
      const step = Number(this.getAttribute('step')) || 1
      const digits = Math.max(0, Math.min(4, Number(this.getAttribute('digits') ?? (step < 1 ? String(step).split('.')[1]?.length + 1 : 2))))
      const least = this.hasAttribute('min') ? Number(this.getAttribute('min')) : -Infinity
      const most = this.hasAttribute('max') ? Number(this.getAttribute('max')) : Infinity
      return Number(clamp(value, least, most).toFixed(digits))
    }
    move(value, event) {
      const unit = this.other(this.value)?.[1]
      const next = unit ? `${this.fit(value)}${unit}` : this.fit(value)
      if (next === this.value) return
      this._value = next
      this.draw(true)
      this.tell(event, next, { live: true })
    }
    commit() {
      const text = this.input.value.trim()
      if (this.untouched || text === this.shown()) {
        this.draw(true)
        return
      }
      const [n, unit] = this.other(text) ?? []
      const word = this.words.find((w) => w === text.toLowerCase()) ?? (unit && `${this.fit(n)}${unit}`)
      const typed = word ?? (text === '' && this.hasAttribute('clearable') ? null : this.sum(text))
      if (typed === null && !(text === '' && this.hasAttribute('clearable'))) {
        this.draw(true)
        if (text) this.refuse()
        return
      }
      const next = typeof typed === 'number' ? this.fit(typed) : typed
      const changed = next !== this.value
      this._value = next
      this.draw(true)
      if (changed) this.tell('change', next)
    }
    // refuse shows for a moment that what was typed is no number: it stands as it was before, and nobody would know why.
    refuse() {
      clearTimeout(this.refusing)
      this.toggleAttribute('data-refused', true)
      this.input.setAttribute('aria-invalid', 'true')
      this.refusing = setTimeout(() => {
        this.removeAttribute('data-refused')
        this.input.removeAttribute('aria-invalid')
      }, 1200)
    }
    shown() {
      return this.value === null ? '' : String(this.value)
    }
    draw(force) {
      const label = this.getAttribute('label')
      const drawing = this.getAttribute('icon')
      this.grip.replaceChildren(...(drawing ? [icon(drawing, 14)] : label ? [document.createTextNode(label)] : []))
      this.grip.hidden = !drawing && !label
      this.unit.textContent = typeof this.value === 'number' ? (this.getAttribute('unit') ?? '') : ''
      this.input.placeholder = this.getAttribute('placeholder') ?? ''
      this.off(this.input)
      const name = this.getAttribute('tip') ?? label ?? 'Number'
      this.input.setAttribute('aria-label', name)
      if (this.getAttribute('tip')) this.dataset.tip = this.getAttribute('tip')
      this.say(this.shown(), force)
    }
    focus() {
      this.input?.focus()
    }
  },
)

// ---- slider, switch, select, segmented, search, progress

define(
  'fd-slider',
  class extends Valued {
    static observedAttributes = ['label', 'min', 'max', 'step', 'value', 'disabled']
    connectedCallback() {
      if (!this.range) {
        this.range = make('input', '', { type: 'range' })
        this.append(this.range)
        this.quiet(this.range)
        this.range.addEventListener('input', () => {
          this.fill()
          this.tell('input', this.value, { live: true })
        })
        this.range.addEventListener('change', () => this.tell('change', this.value))
      }
      this.draw()
    }
    attributeChangedCallback() {
      if (this.range) this.draw()
    }
    get value() {
      return Number(this.range ? this.range.value : this.getAttribute('value'))
    }
    set value(value) {
      this.setAttribute('value', value)
    }
    fill() {
      const { min, max, value } = this.range
      this.range.style.setProperty('--at', `${((value - min) / (max - min || 1)) * 100}%`)
    }
    draw() {
      this.range.min = this.getAttribute('min') ?? 0
      this.range.max = this.getAttribute('max') ?? 100
      this.range.step = this.getAttribute('step') ?? 1
      this.range.value = this.getAttribute('value') ?? this.range.min
      this.range.disabled = this.hasAttribute('disabled')
      this.range.setAttribute('aria-label', this.getAttribute('label') ?? 'Value')
      this.fill()
    }
  },
)

define(
  'fd-switch',
  class extends Valued {
    static observedAttributes = ['label', 'checked', 'disabled']
    connectedCallback() {
      if (!this.button) {
        this.button = make('button', '', { type: 'button', role: 'switch' })
        this.button.append(make('i'))
        this.text = make('span')
        this.append(this.button, this.text)
        const turn = () => {
          if (this.hasAttribute('disabled')) return
          this.toggleAttribute('checked')
          this.tell('change', this.value)
        }
        this.button.addEventListener('click', turn)
        this.text.addEventListener('click', turn)
      }
      this.draw()
    }
    attributeChangedCallback() {
      if (this.button) this.draw()
    }
    get value() {
      return this.hasAttribute('checked')
    }
    set value(on) {
      this.toggleAttribute('checked', !!on)
    }
    draw() {
      this.button.setAttribute('aria-checked', String(this.value))
      this.button.setAttribute('aria-label', this.getAttribute('label') ?? 'On')
      this.button.disabled = this.hasAttribute('disabled')
      this.text.textContent = this.hasAttribute('bare') ? '' : (this.getAttribute('label') ?? '')
      this.text.setAttribute('aria-hidden', 'true')
    }
  },
)

// news says whether choices are others than those a control has. A page hands over the same ones each time it is drawn,
// and to put them in again would take the button away that somebody is pressing, or shut a list that is open.
function news(control, options) {
  const now = JSON.stringify(options)
  if (now === control.given) return false
  control.given = now
  return true
}

define(
  'fd-select',
  class extends Valued {
    static observedAttributes = ['label', 'value', 'disabled', 'placeholder']
    connectedCallback() {
      if (!this.select) {
        this.select = make('select')
        this.append(this.select, icon('chevrons-up-down', 14))
        this.quiet(this.select)
        this.select.addEventListener('change', () => {
          this._value = this.select.value
          this.tell('change', this.select.value)
        })
      }
      this.draw()
    }
    attributeChangedCallback(name) {
      if (name === 'value') this._value = undefined
      if (this.select) this.draw()
    }
    get options() {
      return this._options ?? []
    }
    set options(options) {
      if (!news(this, options)) return
      this._options = options
      if (this.select) this.draw()
    }
    get value() {
      return this._value !== undefined ? this._value : (this.getAttribute('value') ?? '')
    }
    set value(value) {
      this._value = value ?? ''
      if (this.select) this.draw()
    }
    draw() {
      const nodes = []
      let group = null
      let within = null
      const value = String(this.value)
      if (!this.options.some((o) => String(o.value) === value)) {
        const none = make('option', '', { value })
        none.textContent = value || (this.getAttribute('placeholder') ?? 'Mixed')
        if (!value) none.disabled = none.hidden = true // it says how things are, and is nothing to choose
        nodes.push(none)
      }
      for (const { value: id, title, group: name } of this.options) {
        const option = make('option', '', { value: id })
        option.textContent = title ?? id
        if (name && name !== group) {
          within = make('optgroup', '', { label: name })
          nodes.push(within)
        } else if (!name) within = null
        group = name
        if (within) within.append(option)
        else nodes.push(option)
      }
      this.select.replaceChildren(...nodes)
      this.select.value = value
      this.off(this.select)
      this.select.setAttribute('aria-label', this.getAttribute('label') ?? 'Pick one')
    }
  },
)

define(
  'fd-segmented',
  class extends Valued {
    static observedAttributes = ['label', 'value', 'disabled']
    connectedCallback() {
      this.setAttribute('role', 'radiogroup')
      this.draw()
    }
    attributeChangedCallback(name) {
      if (name === 'value') this._value = undefined
      if (this.isConnected) this.draw()
    }
    get options() {
      return this._options ?? []
    }
    set options(options) {
      if (!news(this, options)) return
      this._options = options
      if (this.isConnected) this.draw()
    }
    get value() {
      return this._value !== undefined ? this._value : this.getAttribute('value')
    }
    set value(value) {
      this._value = value
      if (this.isConnected) this.draw()
    }
    pick(value) {
      if (this.hasAttribute('disabled')) return
      const next = value === this.value && this.hasAttribute('clearable') ? null : value
      if (next === this.value) return
      this._value = next
      this.draw()
      this.tell('change', next)
    }
    draw() {
      if (this.getAttribute('label')) this.setAttribute('aria-label', this.getAttribute('label'))
      const focused = this.contains(document.activeElement)
      const at = Math.max(0, this.options.findIndex((o) => o.value === this.value))
      const buttons = this.options.map((option, i) => {
        const on = option.value === this.value
        const button = make('button', '', { type: 'button', role: 'radio', 'aria-checked': String(on), tabindex: i === at ? '0' : '-1' })
        if (option.icon) {
          button.append(icon(option.icon, 15))
          button.setAttribute('aria-label', option.title ?? option.value)
          button.dataset.tip = option.title ?? option.value
          if (option.keys) button.dataset.keys = option.keys
        } else button.textContent = option.title ?? option.value
        if (option.note !== undefined) {
          const note = make('small')
          note.textContent = option.note
          button.append(' ', note)
        }
        button.disabled = this.hasAttribute('disabled')
        button.addEventListener('click', () => this.pick(option.value))
        button.addEventListener('keydown', (event) => {
          const to = { ArrowRight: i + 1, ArrowDown: i + 1, ArrowLeft: i - 1, ArrowUp: i - 1 }[event.key]
          if (to === undefined) return
          event.preventDefault()
          event.stopPropagation()
          this.pick(this.options[(to + this.options.length) % this.options.length].value)
          this.querySelector('[tabindex="0"]')?.focus()
        })
        return button
      })
      this.replaceChildren(...buttons)
      glide(this, buttons.find((button) => button.getAttribute('aria-checked') === 'true'))
      if (focused) buttons[at]?.focus()
    }
  },
)

define(
  'fd-search',
  class extends Valued {
    static observedAttributes = ['placeholder', 'label', 'value']
    connectedCallback() {
      if (!this.input) {
        this.input = make('input', '', { type: 'text', role: 'searchbox', autocomplete: 'off', spellcheck: 'false' })
        this.clear = make('button', '', { type: 'button', 'aria-label': 'Clear', tabindex: '-1' })
        this.clear.append(icon('x', 13))
        this.append(icon('search', 14), this.input, this.clear)
        this.quiet(this.input)
        this.input.addEventListener('input', () => {
          this.clear.hidden = !this.input.value
          this.tell('input', this.input.value)
        })
        this.input.addEventListener('keydown', (event) => {
          if (event.key === 'Escape' && this.input.value) {
            event.stopPropagation()
            this.empty()
          } else if (event.key === 'Enter') this.tell('change', this.input.value)
        })
        this.clear.addEventListener('click', () => {
          this.empty()
          this.input.focus()
        })
      }
      this.draw()
    }
    attributeChangedCallback() {
      if (this.input) this.draw()
    }
    empty() {
      this.input.value = ''
      this.clear.hidden = true
      this.tell('input', '')
    }
    get value() {
      return this.input?.value ?? this.getAttribute('value') ?? ''
    }
    set value(value) {
      this.setAttribute('value', value)
    }
    draw() {
      this.input.placeholder = this.getAttribute('placeholder') ?? 'Search'
      this.input.setAttribute('aria-label', this.getAttribute('label') ?? this.input.placeholder)
      if (this.hasAttribute('value') && document.activeElement !== this.input) this.input.value = this.getAttribute('value')
      this.clear.hidden = !this.input.value
    }
    focus() {
      this.input?.focus()
      this.input?.select()
    }
  },
)

define(
  'fd-progress',
  class extends HTMLElement {
    static observedAttributes = ['value', 'label']
    connectedCallback() {
      this.setAttribute('role', 'progressbar')
      this.bar ??= this.appendChild(make('i'))
      this.draw()
    }
    attributeChangedCallback() {
      if (this.bar) this.draw()
    }
    draw() {
      const value = this.getAttribute('value')
      const known = value !== null && value !== ''
      this.toggleAttribute('data-unknown', !known)
      this.bar.style.width = known ? `${clamp(Number(value), 0, 1) * 100}%` : ''
      if (known) this.setAttribute('aria-valuenow', String(Math.round(Number(value) * 100)))
      else this.removeAttribute('aria-valuenow')
      this.setAttribute('aria-label', this.getAttribute('label') ?? 'Progress')
    }
  },
)

// ---- popover

define(
  'fd-popover',
  class extends HTMLElement {
    connectedCallback() {
      if (!this.hasAttribute('popover')) this.setAttribute('popover', 'auto')
      if (this.wired) return
      this.wired = true
      // The browser closes it with Escape. Where the focus is not in it, the page behind does not hear of the key, which
      // would do something of its own with it.
      const quiet = (event) => {
        // One that is taken away while it is open closes without a word.
        if (!this.opened) window.removeEventListener('keydown', quiet, true)
        else if (event.key === 'Escape' && !this.contains(event.target)) event.stopPropagation()
      }
      this.addEventListener('toggle', (event) => {
        if (event.target !== this) return
        if (event.newState !== 'closed') return window.addEventListener('keydown', quiet, true)
        window.removeEventListener('keydown', quiet, true)
        this.anchor?.setAttribute('aria-expanded', 'false')
        this.dispatchEvent(new CustomEvent('close'))
      })
    }
    get opened() {
      return this.matches(':popover-open')
    }
    // open shows it beside an element, or at {x, y}; a second time, it moves there.
    open(anchor, { side = 'bottom', align = 'start', gap = 6 } = {}) {
      this.anchor = anchor instanceof Element ? anchor : null
      // Told whose it is, the browser has Tab go from that key into it, and leaves open what the key itself stands in.
      if (!this.opened) this.showPopover(this.anchor ? { source: this.anchor } : undefined)
      this.anchor?.setAttribute('aria-expanded', 'true')
      const box = this.anchor ? this.anchor.getBoundingClientRect() : new DOMRect(anchor.x, anchor.y, 0, 0)
      const own = this.getBoundingClientRect()
      const along = (start, end, size) => (align === 'end' ? end - size : align === 'center' ? (start + end - size) / 2 : start)
      let left = along(box.left, box.right, own.width)
      let top = box.bottom + gap
      if (side === 'top') top = box.top - own.height - gap
      if (side === 'left' || side === 'right') {
        left = side === 'right' ? box.right + gap : box.left - own.width - gap
        top = along(box.top, box.bottom, own.height)
      }
      if (side === 'bottom' && top + own.height > innerHeight - 6 && box.top - own.height - gap > 6) top = box.top - own.height - gap
      if (side === 'left' && left < 6) left = box.right + gap
      if (side === 'right' && left + own.width > innerWidth - 6 && box.left - own.width - gap > 6) left = box.left - own.width - gap
      this.style.left = `${clamp(left, 6, Math.max(6, innerWidth - own.width - 6))}px`
      this.style.top = `${clamp(top, 6, Math.max(6, innerHeight - own.height - 6))}px`
    }
    close() {
      if (this.opened) this.hidePopover()
    }
  },
)

// ---- colour

let pixel = null

// rgba reads any CSS colour as [r, g, b, a], 0 to 255 and 0 to 1; null when it is none.
export function rgba(value) {
  if (!value || !CSS.supports('color', value)) return null
  pixel ??= Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })
  pixel.clearRect(0, 0, 1, 1)
  pixel.fillStyle = '#000'
  pixel.fillStyle = value
  pixel.fillRect(0, 0, 1, 1)
  const [r, g, b, a] = pixel.getImageData(0, 0, 1, 1).data
  return [r, g, b, Math.round((a / 255) * 100) / 100]
}

const two = (n) => Math.round(n).toString(16).padStart(2, '0')

// hex writes [r, g, b, a] as #rrggbb, or #rrggbbaa when it lets something through.
export const hex = ([r, g, b, a = 1]) => `#${two(r)}${two(g)}${two(b)}${a < 1 ? two(a * 255) : ''}`

// ---- keys

const isMac = () => /^(Mac|iP)/.test(navigator.platform)

// The signs of an English keyboard whose keys write a letter on others, by their place.
const SIGNS = { BracketLeft: '[', BracketRight: ']', Semicolon: ';', Quote: "'", Comma: ',', Period: '.', Slash: '/', Backslash: '\\', Minus: '-', Equal: '=' }

// chord writes a key press as data-keys and the app's menus do: 'Ctrl Shift G'. Cmd counts as Ctrl.
//
// What the key writes is what counts, on every keyboard: many need Shift for / and, on a Mac, Option for [, which belong
// to the sign then.
export function chord(event) {
  const { key, code, altKey, shiftKey } = event
  const bracket = { '[': '[', '{': '[', ']': ']', '}': ']' }[key]
  const sign = bracket ?? (/^[/?]$/.test(key) || (key === '-' && !shiftKey) || (key === '+' && !/^Digit/.test(code)) ? key : undefined)
  const shift = bracket ? /^[{}]$/.test(key) || (shiftKey && /^Bracket/.test(code)) : shiftKey && !sign
  const parts = []
  if (event.ctrlKey || event.metaKey) parts.push('Ctrl')
  if (altKey && !(bracket && isMac())) parts.push('Alt')
  if (shift) parts.push('Shift')
  return [...parts, sign ?? nameOf(event)].join(' ')
}

// nameOf is a key's letter, digit or name. A digit goes by its place, since with Shift its key writes a sign, on a
// French keyboard without. So does what writes no letter of ours: on a Greek, a Russian or an Arabic keyboard, and with
// Option on a Mac.
function nameOf({ key, code, altKey }) {
  const foreign = !/^[ -~]+$/.test(key) || /^(Dead|Process|Unidentified)$/.test(key)
  if (key.length > 1 && !foreign) return key // Enter, F2
  const [, letter, digit] = /^(?:Key([A-Z])|(?:Digit|Numpad)(\d))$/.exec(code) ?? []
  const place = foreign || (altKey && isMac()) ? (letter ?? SIGNS[code]) : undefined
  return digit ?? place ?? key.toUpperCase()
}

// caps are the keys of a chord as this computer's keyboard has them: 'Ctrl Shift G' is ⇧ ⌘ G on a Mac, where chord takes
// Cmd for Ctrl, and what is held is named in the order of a Mac's menus. The app writes its own keys in the same way.
export const onMac = isMac()
const MAC_CAPS = { Alt: '⌥', Shift: '⇧', Ctrl: '⌘', Delete: '⌫', Del: '⌫', Backspace: '⌫' }
const HELD = ['Alt', 'Shift', 'Ctrl']
export const caps = (keys, mac = onMac) => {
  const inOrder = (held) => `${HELD.filter((key) => held.includes(key)).join(' ')} `
  const shown = mac ? keys.replace(/\b(?:(?:Ctrl|Alt|Shift) )+/g, inOrder) : keys
  return shown.split(' ').filter(Boolean).map((key) => (mac && MAC_CAPS[key]) || key)
}

// On a Mac, Ctrl and the left button are the right one: the browser asks for the menu as they are pressed. Who reads
// event.button hears so as well, and does not take it for a press with Ctrl on top of the menu.
if (onMac) {
  for (const type of ['pointerdown', 'mousedown']) {
    window.addEventListener(type, (event) => event.button === 0 && event.ctrlKey && Object.defineProperty(event, 'button', { value: 2 }), { capture: true })
  }
}

// isTyping says that a key pressed on an element is meant as text.
export const isTyping = (el) => el instanceof HTMLElement && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))

let field = null // that somebody typed in, and has not left or kept yet
for (const type of ['input', 'change', 'focusout']) document.addEventListener(type, ({ target }) => (field = type === 'input' && isTyping(target) ? target : null), { capture: true })
// isWriting says that somebody is in the middle of a word: nothing else should take what they look at away from them.
export const isWriting = () => !!field?.isConnected
// undoes says that a key press takes a step back or puts it back, and is the page's though a field has the focus: nobody
// is in the middle of a word there.
export const undoes = (event) => /^Ctrl (Z|Y|Shift Z)$/.test(chord(event)) && !isWriting()

// pressOnce is a press that makes something new, such as a script: the second one of a double click makes no second one.
export const pressOnce = (work) => {
  let last = -Infinity
  return (...given) => {
    const now = performance.now()
    const again = now - last < 500
    last = now
    return again ? undefined : work(...given)
  }
}

// keysBack gives the keys back to the view of a page, such as a canvas, once a control in one of its panes has done what
// it is for: after a press on a key or a choice from a list, when Enter took what a field says, when Escape leaves one to
// look for something, and as a small panel closes. So the next letter is a tool, as in other programs to draw with.
// Whoever comes into the panes by the keyboard stays where they are. when says that the view is there to have them.
export function keysBack(view, panes, { when = () => true } = {}) {
  const inside = (el) => panes.some((pane) => pane.contains(el))
  let byHand = false // what was used last is the pointer, not a key
  let came = false // and so somebody came into the panes
  let led = false // and so to the small panel that is open
  let enters = false // the Enter that gave the keys back is still held down
  const back = () => when() && view.focus({ preventScroll: true })
  // What a press opened, or a field that it led to, has the keys itself.
  const later = () =>
    setTimeout(() => {
      const el = document.activeElement
      const opened = document.querySelector('dialog[open]') || [...document.querySelectorAll('fd-popover')].some((one) => one.opened)
      if (inside(el) && el.matches('button:not([role="slider"]), a, summary, select') && !opened) back()
    })
  window.addEventListener('pointerdown', ({ target }) => ((byHand = true), (came ||= inside(target))), { capture: true })
  window.addEventListener(
    'keydown',
    (event) => {
      byHand = false
      enters &&= event.repeat && event.key === 'Enter'
      if (!enters) return
      event.preventDefault()
      event.stopImmediatePropagation()
    },
    { capture: true },
  )
  document.addEventListener('beforetoggle', ({ newState }) => newState === 'open' && (led = came), { capture: true })
  document.addEventListener('toggle', ({ newState }) => newState === 'closed' && (came ||= led) && later(), { capture: true })
  for (const pane of panes) {
    pane.addEventListener('focusin', ({ target, relatedTarget }) => {
      if (!inside(relatedTarget) || (!byHand && !isTyping(target))) came = byHand
    })
    pane.addEventListener('click', () => byHand && later())
    pane.addEventListener('change', ({ target }) => byHand && target.matches('select') && later())
    pane.addEventListener('keydown', (event) => {
      const { key, target } = event
      if (event.defaultPrevented || event.isComposing || !target.matches('input') || target.closest('fd-popover')) return
      // Escape in a field to look for something takes the words away first, and then it leaves.
      if (key === 'Escape' && target.closest('fd-search')) back()
      if (key !== 'Enter' || !came || target.closest('fd-search, form')) return
      enters = true
      back()
    })
  }
}

// steady runs what a key does, and leaves out what a key that is held asks for while the last is still at work: it goes on
// as fast as that gets done, and ends when the key is let go.
let atWork = 0
export async function steady(event, work) {
  if (event.repeat && atWork) return undefined
  atWork++
  try {
    return await work()
  } finally {
    atWork--
  }
}

function toHsv([r, g, b]) {
  const [x, y, z] = [r / 255, g / 255, b / 255]
  const most = Math.max(x, y, z)
  const span = most - Math.min(x, y, z)
  let h = 0
  if (span) h = most === x ? ((y - z) / span) % 6 : most === y ? (z - x) / span + 2 : (x - y) / span + 4
  return [(h * 60 + 360) % 360, most ? span / most : 0, most]
}

function fromHsv([h, s, v]) {
  const f = (n) => {
    const k = (n + h / 60) % 6
    return 255 * (v - v * s * Math.max(0, Math.min(k, 4 - k, 1)))
  }
  return [f(5), f(3), f(1)]
}

define(
  'fd-color',
  class extends Valued {
    static observedAttributes = ['label', 'value', 'disabled', 'placeholder']
    connectedCallback() {
      if (!this.chip) {
        this.chip = make('button', 'fd-chip', { type: 'button', 'aria-haspopup': 'dialog' })
        this.input = make('input', '', { type: 'text', spellcheck: 'false', autocomplete: 'off' })
        this.append(this.chip, this.input)
        this.quiet(this.input)
        this.chip.addEventListener('click', () => this.openPicker())
        this.input.addEventListener('focus', () => this.input.select())
        const commit = () => {
          const text = this.input.value.trim()
          if (this.untouched || text === this.shown()) return this.draw(true)
          const token = this.named(text)
          const read = /^[0-9a-f]{3,8}$/i.test(text) ? `#${text}` : text
          if (text === '' && this.hasAttribute('clearable')) this.set(null, 'change')
          else if (token) this.set(token.value, 'change', { token: token.token })
          else if (/^var\(--/.test(read) ? this.knows(read) : rgba(read) && this.knows(read)) this.set(read, 'change')
          else this.draw(true)
          return undefined
        }
        this.input.addEventListener('blur', commit)
        this.input.addEventListener('keydown', (event) => {
          if (event.key === 'Enter') commit()
          if (event.key === 'Escape') {
            event.stopPropagation()
            this.draw(true)
            this.input.blur()
          }
        })
      }
      this.draw()
    }
    disconnectedCallback() {
      this.picker?.remove()
      this.picker = null
    }
    attributeChangedCallback(name) {
      if (name === 'value') this._value = undefined
      if (this.chip) this.draw()
    }
    // value is a CSS colour as the page gave it (a var(--token) too), or null for none.
    get value() {
      return this._value !== undefined ? this._value : this.getAttribute('value')
    }
    set value(value) {
      this._value = value || null
      if (this.chip) this.draw()
    }
    // resolve is how the page reads a value with a var(--token) in it. The same token may stand for another colour by now, as
    // in the dark: the chip shows that one.
    get resolve() {
      return this._resolve
    }
    set resolve(read) {
      this._resolve = read
      if (this.chip) this.tint()
    }
    // shows is the colour a var(--token) stands for, when the page knows it.
    get shows() {
      const value = this.value
      return value ? (this.resolve?.(value) ?? value) : null
    }
    // swatches are the document's own colours, offered first: {value, title, token}. group is what some of them stand
    // under, such as those of another document: they come one behind the other.
    set swatches(swatches) {
      this._swatches = swatches
    }
    get swatches() {
      return this._swatches ?? []
    }
    // named is the document's colour of that name: accent or --accent.
    named(text) {
      const name = text.toLowerCase()
      return this.swatches.find(({ token, title }) => token && [token, token.slice(2), title].some((one) => one?.toLowerCase() === name))
    }
    // knows says that a value names no token the page has not.
    knows(value) {
      return !this.resolve || !/var\(\s*--/.test(this.resolve(value) ?? value)
    }
    set(value, event, extra) {
      this._value = value
      this.draw(true)
      this.tell(event, value, extra)
    }
    shown() {
      const value = this.value
      if (!value) return ''
      const token = this.swatches.find((s) => s.value === value || s.token === value)
      if (token?.title && value.includes('var(')) return token.title
      return value.startsWith('#') ? value.slice(1).toUpperCase() : value
    }
    tint() {
      const { shows } = this
      this.chip.style.setProperty('--of', shows ?? 'transparent')
      this.chip.toggleAttribute('data-none', !shows)
    }
    draw(force) {
      const label = this.getAttribute('label') ?? 'Colour'
      this.tint()
      this.chip.toggleAttribute('data-mixed', !this.shows && this.getAttribute('placeholder') === 'Mixed')
      this.chip.setAttribute('aria-label', `${label}: ${this.value ?? 'none'}`)
      this.off(this.chip, this.input)
      this.input.setAttribute('aria-label', label)
      this.input.placeholder = this.getAttribute('placeholder') ?? 'None'
      this.say(this.shown(), force)
    }
    openPicker() {
      if (this.picker?.opened) {
        this.picker.close()
        return
      }
      const start = rgba(this.shows ?? '#808080') ?? [128, 128, 128, 1]
      let [h, s, v] = toHsv(start)
      let a = start[3]
      const picker = (this.picker = make('fd-popover', 'fd-picker', { role: 'dialog', 'aria-label': `${this.getAttribute('label') ?? 'Colour'} picker` }))
      const field = make('div', 'fd-shade', { role: 'slider', tabindex: '0', 'aria-label': 'Saturation and brightness', 'aria-valuemin': '0', 'aria-valuemax': '100' })
      const knob = field.appendChild(make('i'))
      const hue = make('input', 'fd-hue', { type: 'range', min: '0', max: '359', 'aria-label': 'Hue' })
      const alpha = make('input', 'fd-alpha', { type: 'range', min: '0', max: '100', 'aria-label': 'Opacity' })
      const paint = () => {
        const solid = fromHsv([h, s, v])
        picker.style.setProperty('--hue', `hsl(${h} 100% 50%)`)
        picker.style.setProperty('--solid', hex(solid))
        knob.style.left = `${s * 100}%`
        knob.style.top = `${(1 - v) * 100}%`
        hue.value = String(Math.round(h))
        alpha.value = String(Math.round(a * 100))
        field.setAttribute('aria-valuenow', String(Math.round(v * 100)))
        field.setAttribute('aria-valuetext', `${hex(solid)}: saturation ${Math.round(s * 100)}%, brightness ${Math.round(v * 100)}%`)
        this.chip.style.setProperty('--of', hex([...solid, a]))
        return hex([...solid, a])
      }
      const live = () => this.set(paint(), 'input', { live: true })
      const done = () => this.tell('change', this.value)
      field.addEventListener('pointerdown', (event) => {
        field.setPointerCapture(event.pointerId)
        const to = (e) => {
          const box = field.getBoundingClientRect()
          s = clamp((e.clientX - box.left) / box.width, 0, 1)
          v = 1 - clamp((e.clientY - box.top) / box.height, 0, 1)
          live()
        }
        to(event)
        field.addEventListener('pointermove', to)
        field.addEventListener('pointerup', () => {
          field.removeEventListener('pointermove', to)
          done()
        }, { once: true })
      })
      field.addEventListener('keydown', (event) => {
        const by = event.shiftKey ? 0.1 : 0.01
        const move = { ArrowLeft: [-by, 0], ArrowRight: [by, 0], ArrowUp: [0, by], ArrowDown: [0, -by] }[event.key]
        if (!move) return
        event.preventDefault()
        s = clamp(s + move[0], 0, 1)
        v = clamp(v + move[1], 0, 1)
        live()
        done()
      })
      this.quiet(hue)
      this.quiet(alpha)
      hue.addEventListener('input', () => {
        h = Number(hue.value)
        live()
      })
      alpha.addEventListener('input', () => {
        a = Number(alpha.value) / 100
        live()
      })
      hue.addEventListener('change', done)
      alpha.addEventListener('change', done)
      const bars = make('div', 'fd-bars')
      bars.append(hue, alpha)
      const row = make('div', 'fd-picker-row')
      if ('EyeDropper' in window) {
        const drop = make('button', 'fd-tool', { type: 'button', 'aria-label': 'Pick a colour on the screen', 'data-tip': 'Pick a colour on the screen' })
        drop.append(icon('pipette', 15))
        drop.addEventListener('click', async () => {
          const got = await new window.EyeDropper().open().catch(() => null)
          const read = got && rgba(got.sRGBHex)
          if (!read) return
          ;[h, s, v] = toHsv(read)
          live()
          done()
        })
        row.append(drop)
      }
      row.append(bars)
      picker.append(field, row)
      const list = this.swatches.length ? this.listed(picker) : null
      picker.addEventListener('close', () => {
        picker.remove()
        this.draw()
        if (this.picker === picker) this.picker = null
      })
      // A popover that stands in another one leaves that open.
      ;(this.closest('[popover]') ?? document.body).append(picker)
      paint()
      picker.open(this.chip, { side: 'left', gap: 10 })
      const current = list?.querySelector('[aria-current]')
      if (current) list.scrollTop = current.offsetTop - list.offsetTop - list.clientHeight / 2
      field.focus({ preventScroll: true })
    }
    // listed puts the document's own colours in the picker: chips, or rows with their names where they are tokens, which
    // are chosen by what they are for, and found by it where they are many.
    listed(picker) {
      const { swatches } = this
      const named = swatches.some(({ token }) => token)
      const list = make('div', 'fd-swatches', { role: 'group', 'aria-label': 'Colours of this document' })
      list.toggleAttribute('data-named', named)
      const rows = swatches.map((swatch) => {
        const title = swatch.title ?? swatch.value
        const row = make('button', '', { type: 'button', 'aria-label': title, 'data-tip': title })
        row.style.setProperty('--of', swatch.shows ?? swatch.value)
        if (swatch.value === this.value) row.setAttribute('aria-current', 'true')
        if (named) row.appendChild(make('span')).textContent = title
        row.addEventListener('click', () => {
          this.set(swatch.value, 'change', { token: swatch.token })
          picker.close()
        })
        return [row, title.toLowerCase()]
      })
      let group
      for (const [at, [row]] of rows.entries()) {
        const { group: own } = swatches[at]
        if (own && own !== group) list.append(Object.assign(make('small'), { textContent: own }))
        group = own
        list.append(row)
      }
      if (named && rows.length > 8) {
        const find = make('fd-search', '', { placeholder: 'Find a colour' })
        find.addEventListener('input', ({ detail }) => {
          for (const [row, title] of rows) row.hidden = !title.includes(detail.value.trim().toLowerCase())
        })
        find.addEventListener('change', ({ detail }) => detail.value.trim() && rows.find(([row]) => !row.hidden)?.[0].click())
        picker.append(find)
      }
      picker.append(list)
      return list
    }
  },
)

// ---- the bar between two panes

define(
  'fd-handle',
  class extends Valued {
    static observedAttributes = ['size']
    connectedCallback() {
      if (this.wired) return
      this.wired = true
      this.setAttribute('role', 'separator')
      this.tabIndex = 0
      const across = () => this.getAttribute('axis') === 'y'
      this.setAttribute('aria-orientation', across() ? 'horizontal' : 'vertical')
      this.setAttribute('aria-label', this.getAttribute('label') ?? 'Resize')
      this.setAttribute('aria-valuemin', String(this.least))
      this.setAttribute('aria-valuemax', String(this.most))
      this.lay(this._value ?? this.first)
      const set = (size, done) => {
        this.value = size
        this.tell(done ? 'change' : 'input', this._value)
      }
      this.addEventListener('pointerdown', (event) => {
        if (event.button !== 0) return
        event.preventDefault()
        this.setPointerCapture(event.pointerId)
        const from = this.value
        const start = across() ? event.clientY : event.clientX
        const sign = this.hasAttribute('end') ? -1 : 1
        this.toggleAttribute('data-dragging', true)
        const size = (e) => from + sign * ((across() ? e.clientY : e.clientX) - start)
        const move = (e) => set(size(e))
        this.addEventListener('pointermove', move)
        const up = (e) => {
          this.removeEventListener('pointermove', move)
          this.removeAttribute('data-dragging')
          set(size(e), true)
        }
        this.addEventListener('pointerup', up, { once: true })
      })
      this.addEventListener('dblclick', () => this.first && set(this.first, true))
      this.addEventListener('keydown', (event) => {
        const sign = this.hasAttribute('end') ? -1 : 1
        const by = { ArrowLeft: -1, ArrowUp: -1, ArrowRight: 1, ArrowDown: 1 }[event.key]
        if (!by) return
        event.preventDefault()
        set(this.value + sign * by * (event.shiftKey ? 40 : 8), true)
      })
    }
    attributeChangedCallback() {
      if (this.wired && !this._value) this.lay(this.first)
    }
    get least() {
      return Number(this.getAttribute('min')) || 120
    }
    get most() {
      return Number(this.getAttribute('max')) || 640
    }
    // first is the size it has until somebody gives it another.
    get first() {
      return Number(this.getAttribute('size')) || null
    }
    get side() {
      return `--${this.getAttribute('for') ?? 'size'}`
    }
    // value is the size now; a page that keeps it gives it back here.
    get value() {
      return parseFloat(getComputedStyle(this.parentElement).getPropertyValue(this.side)) || this.first || 240
    }
    set value(size) {
      this._value = size ? Math.round(clamp(Number(size), this.least, this.most)) : null
      if (this.wired) this.lay(this._value ?? this.first)
    }
    lay(size) {
      if (size) this.parentElement.style.setProperty(this.side, `${size}px`)
      this.setAttribute('aria-valuenow', String(Math.round(this.value)))
    }
  },
)

// ---- a side pane that goes away

// fd-pane-key puts a pane of .fd-columns away and brings it back. Where what is between the panes would have less
// than its room, the pane lies over it and is away until it is asked for, the left one first. That is a state of
// its own: the attribute closed is how it stands side by side, which a page that keeps it hears of by change.
define(
  'fd-pane-key',
  class extends Valued {
    static observedAttributes = ['closed']
    #over = false
    connectedCallback() {
      if (this.button) return
      this.called = false // whether it was asked for while it lies over the middle
      this.button = make('button', 'fd-tool', { type: 'button', 'data-keys': this.getAttribute('keys') })
      this.button.append(icon(this.end ? 'panel-right' : 'panel-left', 16))
      this.button.addEventListener('click', () => this.set(!this.open))
      this.append(this.button)
      if (!this.pane) return
      // Escape puts a pane away that lies over the page, as it does a popover.
      this.pane.addEventListener('keydown', (event) => {
        if (event.key !== 'Escape' || !this.over || event.defaultPrevented || event.target.closest('input, textarea, select, [contenteditable]')) return
        event.stopPropagation()
        this.set(false)
        this.button.focus()
      })
      new ResizeObserver(([{ contentRect }]) => contentRect.width && this.fits(contentRect.width)).observe(this.pane.parentElement)
      this.draw()
    }

    attributeChangedCallback() {
      if (this.button) this.draw()
    }

    get end() {
      return this.getAttribute('for') === 'right'
    }

    get pane() {
      const columns = this.closest('.fd-columns') ?? document.querySelector('.fd-columns')
      return columns?.querySelector(this.end ? ':scope > .fd-pane[data-side="right"]' : ':scope > .fd-pane:not([data-side="right"])')
    }

    // Whether the pane lies over the middle.
    get over() {
      return this.#over
    }

    get open() {
      return this.over ? this.called : !this.hasAttribute('closed')
    }

    set open(open) {
      if (this.over) this.called = open
      else this.toggleAttribute('closed', !open)
      this.draw()
    }

    set(open) {
      this.open = open
      this.tell('change', open)
    }

    fits(width) {
      const columns = this.pane.parentElement
      const wide = (name, first) => parseFloat(getComputedStyle(columns).getPropertyValue(name)) || first
      const right = columns.querySelector(':scope > .fd-pane[data-side="right"]') ? wide('--right', 264) : 0
      const over = width - right - (this.end ? 0 : wide('--left', 240)) < Number(this.getAttribute('room') ?? 0)
      if (over === this.over) return
      this.#over = over
      this.called = false
      this.draw()
    }

    draw() {
      const { pane, open } = this
      pane?.toggleAttribute('data-over', this.over)
      pane?.toggleAttribute('data-away', !open)
      const title = `${open ? 'Hide' : 'Show'} ${this.getAttribute('label') ?? `the ${this.end ? 'right' : 'left'} pane`}`
      this.button.setAttribute('aria-label', title)
      this.button.dataset.tip = title
    }
  },
)

// ---- tree

const ROW = 28 // px that a row is high
const TALL = 40 // and with the attribute tall, which has room for pictures
const STEP = 14 // px that a row stands in for each depth

// fd-tree draws rows given flat, in order: {id, depth, title, icon, open (true or false for one with
// rows below it), dim, note, actions: [{id, icon, title, on}], locked}. Only the rows in view are in the
// page, so a document of ten thousand parts scrolls as one of ten. It tells:
//   select {id, add, range, from}  a click, with Ctrl or Cmd, with Shift; also the arrows. A range goes from the row
//                              from to id, and its beginning stays while Shift and the arrows move its end
//   toggle {id}                its arrow, or Left and Right
//   rename {id, title}         F2 or a double click, with the attribute renames
//   action {id, action}        one of the row's own keys
//   move {ids, to, where}      a drop: where is before, after or into, with the attribute moves. Below the last row of
//                              one that is open, the pointer says how far out it goes, by the depth it is at
//   picture {id, picture}      a press on one of the pictures that a row has: pictures: [{id, src, title, on}], of which
//                              each picks its row as well. One without a src is still being drawn
//   hover {id}                 the row under the pointer, or null
//   menu {id, x, y}            a right click, or the menu key
define(
  'fd-tree',
  class extends HTMLElement {
    get high() {
      return this.hasAttribute('tall') ? TALL : ROW
    }
    connectedCallback() {
      if (!this.space) {
        this.space = make('div', 'fd-tree-space')
        this.append(this.space)
        this.setAttribute('role', 'tree')
        this.tabIndex = 0
        this.addEventListener('scroll', () => this.draw(), { passive: true })
        this.addEventListener('keydown', (event) => this.key(event))
        this.addEventListener('pointerleave', () => this.tell('hover', { id: null }))
        new ResizeObserver(() => this.draw()).observe(this)
      }
      if (this.getAttribute('label')) this.setAttribute('aria-label', this.getAttribute('label'))
      this.toggleAttribute('aria-multiselectable', true)
      this.setAttribute('aria-multiselectable', 'true')
      this.draw()
    }
    set rows(rows) {
      this._rows = rows
      this._places = null
      this.draw()
    }
    get rows() {
      return this._rows ?? []
    }
    set selected(ids) {
      this._selected = new Set(ids ?? [])
      // The keyboard is on the row that was picked last, and a range begins at another, as long as both are picked.
      if (!this._selected.has(this._at)) this._at = null
      if (!this._selected.has(this._from)) this._from = null
      this.draw()
    }
    get selected() {
      return this._selected ?? new Set()
    }
    set hovered(id) {
      if (this._hovered === id) return
      this._hovered = id
      this.draw()
    }
    tell(name, detail) {
      this.dispatchEvent(new CustomEvent(name, { detail }))
    }
    // pick tells that a row is picked. The next key goes on from it, though the app has not drawn it as picked yet.
    pick(id, { add = false, range = false } = {}) {
      this._at = id
      if (range) this._from ??= [...this.selected][0] ?? id
      else this._from = id
      this.tell('select', { id, add, range, from: this._from })
    }
    // show scrolls the row into view when it is out of it.
    show(id) {
      const at = this.rows.findIndex((row) => row.id === id)
      if (at < 0) return
      const top = at * this.high
      if (top < this.scrollTop) this.scrollTop = top
      else if (top + this.high > this.scrollTop + this.clientHeight) this.scrollTop = top + this.high - this.clientHeight
    }
    rename(id) {
      this._renaming = id
      this.show(id)
      this.draw()
      const input = this.space.querySelector('input')
      input?.focus()
      input?.select()
    }
    // placeOf is where a row stands among the ones beside it, [its number, how many there are]: only the rows in view are
    // in the page, so a screen reader cannot count them.
    placeOf(at) {
      if (!this._places) {
        const groups = [] // the open one at each depth
        this._places = this.rows.map(({ depth = 0 }) => {
          groups.length = Math.min(groups.length, depth + 1)
          const group = (groups[depth] ??= { size: 0 })
          return [++group.size, group]
        })
      }
      const [n, group] = this._places[at]
      return [n, group.size]
    }
    draw() {
      if (!this.space || this._drawing) return
      const rows = this.rows
      this.space.style.height = `${rows.length * this.high}px`
      const first = Math.max(0, Math.floor(this.scrollTop / this.high) - 4)
      const last = Math.min(rows.length, Math.ceil((this.scrollTop + (this.clientHeight || 600)) / this.high) + 4)
      const drawn = new Map([...this.space.children].map((node) => [node.dataset.id, node]))
      const nodes = []
      for (let i = first; i < last; i++) nodes.push(this.row(rows[i], i, drawn.get(String(rows[i].id))))
      this._drawing = true
      // The rows that stay keep their place in the page, so a drag, a hover and the focus go on, and a new one comes
      // where it is seen: that is the order they are read in.
      const keep = new Set(nodes).add(this._line)
      for (const node of [...this.space.children]) if (!keep.has(node)) node.remove()
      let next = this.space.firstElementChild
      for (const node of nodes) {
        if (node === next) next = next.nextElementSibling
        else this.space.insertBefore(node, next)
      }
      this._drawing = false
      const active = rows.find((row) => row.id === this._at) ?? rows.find((row) => this.selected.has(row.id))
      if (active) this.setAttribute('aria-activedescendant', this.idOf(active.id))
      else this.removeAttribute('aria-activedescendant')
    }
    idOf(id) {
      return `${(this.id ||= `fd-tree-${Math.random().toString(36).slice(2, 8)}`)}-${id}`
    }
    row(row, at, old) {
      const chosen = this.selected.has(row.id)
      const renaming = this._renaming === row.id
      const [place, among] = this.placeOf(at)
      const mark = JSON.stringify([row, at, place, among, chosen, this._hovered === row.id, renaming])
      if (old && old.mark === mark) return old
      // The row whose name is being typed keeps its field, whatever is picked or pointed at meanwhile.
      if (renaming && old?.querySelector('.fd-rename')) {
        old.style.top = `${at * this.high}px`
        return old
      }
      const node = make('div', 'fd-row', {
        id: this.idOf(row.id),
        role: 'treeitem',
        'data-id': row.id,
        'aria-level': String((row.depth ?? 0) + 1),
        'aria-posinset': String(place),
        'aria-setsize': String(among),
        'aria-selected': String(chosen),
        'aria-expanded': row.open === undefined ? undefined : String(row.open),
        // It is read as what it is called, and not as its pictures, which stand before that.
        'aria-label': row.pictures?.length ? [row.title, row.note].filter(Boolean).join(', ') : undefined,
      })
      node.mark = mark
      node.style.top = `${at * this.high}px`
      node.style.paddingLeft = `${6 + (row.depth ?? 0) * STEP}px`
      node.toggleAttribute('data-dim', !!row.dim)
      node.toggleAttribute('data-hovered', this._hovered === row.id)
      if (row.tone) node.dataset.tone = row.tone
      const arrow = make('span', 'fd-arrow', { 'aria-hidden': 'true' })
      if (row.open !== undefined) {
        arrow.append(icon(row.open ? 'chevron-down' : 'chevron-right', 13))
        arrow.addEventListener('pointerdown', (event) => {
          event.stopPropagation()
          event.preventDefault()
          this.tell('toggle', { id: row.id, all: event.altKey })
        })
      }
      node.append(arrow)
      if (row.lamp) node.append(make('fd-lamp', '', { state: row.lamp, decorative: '' }))
      if (row.icon) node.append(icon(row.icon, 14))
      for (const { id, src, title, on } of row.pictures ?? []) {
        const picture = make('button', 'fd-shot', { type: 'button', tabindex: '-1', 'aria-label': title, 'data-tip': title, 'aria-pressed': String(!!on) })
        if (src) picture.append(make('img', '', { src, alt: '', draggable: 'false' }))
        picture.dataset.picture = id
        // The press of a pointer is told with the row's own, which draws the row anew: no click would come after it.
        picture.addEventListener('click', ({ detail }) => detail || this.tell('picture', { id: row.id, picture: id }))
        node.append(picture)
      }
      if (renaming) {
        const input = make('input', 'fd-rename', { 'aria-label': 'Name' })
        input.value = row.title
        input.addEventListener('select', (event) => event.stopPropagation()) // of its text: a row's own is told by the tree
        const end = (keep) => {
          if (this._renaming !== row.id) return
          this._renaming = null
          const title = input.value.trim()
          if (keep && title && title !== row.title) this.tell('rename', { id: row.id, title })
          this.draw()
          this.focus()
        }
        input.addEventListener('keydown', (event) => {
          event.stopPropagation()
          if (event.key === 'Enter') end(true)
          if (event.key === 'Escape') end(false)
        })
        input.addEventListener('blur', () => end(true))
        node.append(input)
      } else {
        const title = make('span', 'fd-title')
        title.textContent = row.title
        node.append(title)
        if (row.note) {
          const note = make('span', 'fd-note')
          note.textContent = row.note
          node.append(' ', note) // two words, for whoever hears them
        }
      }
      for (const action of row.actions ?? []) {
        const button = make('button', 'fd-act', { type: 'button', tabindex: '-1', 'aria-label': action.title, 'data-tip': action.title })
        button.toggleAttribute('data-on', !!action.on)
        button.append(icon(action.icon, 13))
        button.addEventListener('pointerdown', (event) => event.stopPropagation())
        button.addEventListener('click', (event) => {
          event.stopPropagation()
          this.tell('action', { id: row.id, action: action.id })
        })
        node.append(button)
      }
      node.addEventListener('pointerenter', () => this._line || this.tell('hover', { id: row.id }))
      node.addEventListener('pointerdown', (event) => {
        if (event.button !== 0 || this._renaming === row.id) return
        this.focus({ preventScroll: true })
        const add = event.ctrlKey || event.metaKey
        const picture = event.target.closest('.fd-shot')?.dataset.picture
        if (!chosen || add || event.shiftKey) this.pick(row.id, { add, range: event.shiftKey })
        if (picture !== undefined) this.tell('picture', { id: row.id, picture })
        if (this.hasAttribute('moves')) this.drag(event, row, chosen && !add && !event.shiftKey)
      })
      node.addEventListener('dblclick', (event) => {
        if (event.target instanceof Element && event.target.closest('button')) return
        if (this.hasAttribute('renames') && !row.locked) this.rename(row.id)
        else this.tell('open', { id: row.id })
      })
      node.addEventListener('contextmenu', (event) => {
        event.preventDefault()
        if (!this.selected.has(row.id)) this.pick(row.id)
        this.tell('menu', { id: row.id, x: event.clientX, y: event.clientY })
      })
      return node
    }
    // dropAt is where a thing let go at a point of the page would go: {to, where, top, depth}.
    dropAt(x, y) {
      const { rows } = this
      const box = this.getBoundingClientRect()
      const down = (y - box.top + this.scrollTop) / this.high
      const at = clamp(Math.floor(down), 0, rows.length - 1)
      const over = rows[at]
      const part = down - at
      const { depth = 0 } = over
      if ((over.open !== undefined || over.takes) && part > 0.25 && part < 0.75) return { to: over.id, where: 'into', top: at * this.high, depth }
      if (part < 0.5) return { to: over.id, where: 'before', top: at * this.high, depth }
      const top = (at + 1) * this.high
      const next = rows[at + 1]
      // Below one that is open is its first place.
      if ((next?.depth ?? 0) > depth) return { to: next.id, where: 'before', top, depth: next.depth }
      // Below the last of several is also below what holds them: as far out as the pointer is.
      const out = clamp(Math.floor((x - box.left - 6) / STEP), Math.min(depth, next?.depth ?? 0), depth)
      const to = rows.findLast((row, i) => i <= at && (row.depth ?? 0) === out)
      return { to: to.id, where: 'after', top, depth: out }
    }
    // land marks where something that a page drags over the tree would go, such as a file or a part out of another pane, and
    // answers that as move tells it: {to, where}. Without a place the mark goes.
    land(x, y) {
      if (x === undefined || !this.rows.length) {
        this._line?.remove()
        this._line = null
        return null
      }
      const { top, depth, ...found } = this.dropAt(x, y)
      this._line ??= this.space.appendChild(make('div', 'fd-drop'))
      this._line.dataset.where = found.where
      this._line.style.top = `${top}px`
      this._line.style.left = `${6 + depth * STEP}px`
      return found
    }
    drag(start, row, wasChosen) {
      let drop = null
      let last = start
      let frame = 0
      const place = () => (drop = this.land(last.clientX, last.clientY))
      // At an edge the rows go on by themselves.
      const scroll = () => {
        const box = this.getBoundingClientRect()
        const by = last.clientY < box.top + 20 ? -6 : last.clientY > box.bottom - 20 ? 6 : 0
        const was = this.scrollTop
        if (by) this.scrollTop += by
        if (this.scrollTop !== was) place()
        frame = requestAnimationFrame(scroll)
      }
      const move = (event) => {
        last = event
        if (!this._line) {
          if (Math.hypot(event.clientX - start.clientX, event.clientY - start.clientY) < 5) return
          this.toggleAttribute('data-dragging', true)
          frame = requestAnimationFrame(scroll)
        }
        place()
      }
      const end = () => {
        cancelAnimationFrame(frame)
        window.removeEventListener('pointermove', move)
        window.removeEventListener('pointerup', up)
        window.removeEventListener('pointercancel', end)
        window.removeEventListener('keydown', stop, { capture: true })
        this.removeAttribute('data-dragging')
        this._line?.remove()
        this._line = null
      }
      const up = () => {
        end()
        const ids = this.selected.has(row.id) ? this.rows.filter((r) => this.selected.has(r.id)).map((r) => r.id) : [row.id]
        if (drop && !ids.includes(drop.to)) this.tell('move', { ids, ...drop })
        else if (!drop && wasChosen && this.selected.size > 1) this.pick(row.id)
      }
      const stop = (event) => {
        if (event.key !== 'Escape' || !this._line) return
        event.preventDefault()
        event.stopPropagation()
        end()
      }
      window.addEventListener('pointermove', move)
      window.addEventListener('pointerup', up)
      window.addEventListener('pointercancel', end)
      window.addEventListener('keydown', stop, { capture: true })
    }
    key(event) {
      if (event.target !== this || event.ctrlKey || event.metaKey || event.altKey) return
      const rows = this.rows
      const here = rows.findIndex((row) => row.id === this._at)
      const at = here < 0 ? rows.findLastIndex((row) => this.selected.has(row.id)) : here
      const row = rows[at]
      const page = Math.max(1, Math.floor(this.clientHeight / this.high) - 1)
      const go = (i) => {
        const next = rows[clamp(i, 0, rows.length - 1)]
        if (!next) return
        this.pick(next.id, { range: event.shiftKey })
        this.show(next.id)
      }
      if (event.key === 'ArrowDown') go(at + 1)
      else if (event.key === 'ArrowUp') go(at < 0 ? 0 : at - 1)
      else if (event.key === 'Home') go(0)
      else if (event.key === 'End') go(rows.length - 1)
      else if (event.key === 'PageDown') go(at + page)
      else if (event.key === 'PageUp') go(at - page)
      else if (event.key === 'ArrowRight' && row) {
        if (row.open === false) this.tell('toggle', { id: row.id })
        else if (row.open) go(at + 1)
      } else if (event.key === 'ArrowLeft' && row) {
        if (row.open) this.tell('toggle', { id: row.id })
        else go(rows.findLastIndex((r, i) => i < at && (r.depth ?? 0) < (row.depth ?? 0)))
      } else if (event.key === 'F2' && row && this.hasAttribute('renames') && !row.locked) this.rename(row.id)
      else if (event.key === 'Enter' && row) this.tell('open', { id: row.id })
      else if ((event.key === 'ContextMenu' || (event.key === 'F10' && event.shiftKey)) && row) {
        const box = document.getElementById(this.idOf(row.id))?.getBoundingClientRect() ?? this.getBoundingClientRect()
        this.tell('menu', { id: row.id, x: box.left + 20, y: box.bottom })
      } else return
      event.preventDefault()
      event.stopPropagation()
    }
  },
)
