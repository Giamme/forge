// elements.js: the kit's parts, as custom elements an extension's page writes in its HTML, styled by
// forge-kit.css with the app's tokens. They draw in the page's own DOM (no shadow root), so a page's
// stylesheet and the browser's accessibility tree see them as they are. Text is always set as text:
// nothing a page hands them is read as HTML.
//
//   <fd-lamp state="green" label="merged"></fd-lamp>        a state, with its word for a screen reader
//   <fd-strip states="green green amber off"></fd-strip>   a run's tasks as blocks, with their count
//   <fd-plate>Runs</fd-plate>                               the engraved name plate
//   <fd-readout label="cost" value="1.20" unit="USD">      a value that stands alone
//   <fd-badge>p1</fd-badge>  <fd-badge variant="warn">   a small mark
//   <fd-button variant="primary|ghost|danger" size="small" disabled>Approve</fd-button>
//   <fd-field label="Branch" help="…" error="…"><input></fd-field>
//   <fd-toolbar>…<span class="fd-spacer"></span>…</fd-toolbar>
//   <fd-tabs><section data-tab="Open">…</section><section data-tab="Closed">…</section></fd-tabs>
//   <fd-table>: el.columns = [{key, title, mono}], el.rows = [{…}]
//   <fd-list>: el.items = [{id, title, meta, lamp}]; 'select' events with detail.id
//   <fd-empty heading="No runs" description="…"></fd-empty>
//   <fd-log>: el.append(text), el.clear(); keeps its last 2,000 lines, follows the end
//   <fd-markdown>: el.text = '# Title …': all that people write on GitHub (markdown.js); links open through the
//     app; 'task', 'reference' and 'picture' events
//   <fd-diff>: el.text = a unified diff

import { glide } from './glide.js'
import { markdown, tick } from './markdown.js'

const LAMP_WORDS = {
  green: 'done',
  amber: 'running',
  red: 'failed',
  off: 'pending',
  'hollow-red': 'needs you',
  'hollow-amber': 'interrupted',
  'hollow-green': 'accepted',
  route: 'selected',
}

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props)) {
    if (value === undefined || value === null || value === false) continue
    if (key === 'text') node.textContent = String(value)
    else if (key === 'className') node.className = value
    else node.setAttribute(key, value === true ? '' : String(value))
  }
  for (const child of children) if (child !== null && child !== undefined) node.append(child)
  return node
}

function define(name, klass) {
  if (!customElements.get(name)) customElements.define(name, klass)
}

let ids = 0
const uid = (stem) => `fd-${stem}-${++ids}`

// ---- lamp, strip, plate, badge, readout

define(
  'fd-lamp',
  class extends HTMLElement {
    static observedAttributes = ['state', 'label']
    connectedCallback() {
      this.update()
    }
    attributeChangedCallback() {
      this.update()
    }
    update() {
      const state = this.getAttribute('state') ?? 'off'
      const label = this.getAttribute('label') ?? LAMP_WORDS[state] ?? state
      if (this.hasAttribute('decorative')) {
        this.setAttribute('aria-hidden', 'true')
        this.removeAttribute('role')
        this.removeAttribute('aria-label')
      } else {
        this.setAttribute('role', 'img')
        this.setAttribute('aria-label', label)
      }
    }
  },
)

define(
  'fd-strip',
  class extends HTMLElement {
    static observedAttributes = ['states', 'label']
    connectedCallback() {
      this.draw()
    }
    attributeChangedCallback() {
      if (this.isConnected) this.draw()
    }
    draw() {
      const states = (this.getAttribute('states') ?? '').split(/[\s,]+/).filter(Boolean)
      const counts = {}
      for (const s of states) counts[s] = (counts[s] ?? 0) + 1
      const words = Object.entries(counts).map(([s, n]) => `${n} ${LAMP_WORDS[s] ?? s}`)
      const label = this.getAttribute('label') ?? `${states.length} tasks${words.length ? `: ${words.join(', ')}` : ''}`
      this.setAttribute('role', 'img')
      this.setAttribute('aria-label', label)
      const blocks = el('span', { className: 'fd-blocks', 'aria-hidden': 'true' }, ...states.map((s) => el('i', { 'data-state': s })))
      const done = counts.green ?? 0
      this.replaceChildren(blocks, el('span', { className: 'fd-count mono-meta', 'aria-hidden': 'true', text: `${done}/${states.length}` }))
    }
  },
)

define(
  'fd-plate',
  class extends HTMLElement {
    connectedCallback() {
      this.classList.add('label-plate')
    }
  },
)

define('fd-badge', class extends HTMLElement {})

define(
  'fd-readout',
  class extends HTMLElement {
    static observedAttributes = ['label', 'value', 'unit']
    connectedCallback() {
      this.draw()
    }
    attributeChangedCallback() {
      if (this.isConnected) this.draw()
    }
    draw() {
      const label = this.getAttribute('label')
      const unit = this.getAttribute('unit')
      this.replaceChildren(
        ...[
          label && el('span', { className: 'fd-label', text: label }),
          el('b', { className: 'mono-readout', text: this.getAttribute('value') ?? '' }),
          unit && el('span', { className: 'fd-unit', text: unit }),
        ].filter(Boolean),
      )
    }
  },
)

// ---- button and field

define(
  'fd-button',
  class extends HTMLElement {
    static observedAttributes = ['disabled', 'label', 'pressed']
    connectedCallback() {
      if (!this.button) {
        this.button = el('button', { type: this.getAttribute('type') === 'submit' ? 'submit' : 'button' })
        this.button.append(...this.childNodes)
        this.append(this.button)
      }
      this.update()
    }
    attributeChangedCallback() {
      if (this.button) this.update()
    }
    update() {
      this.button.disabled = this.hasAttribute('disabled')
      const label = this.getAttribute('label')
      if (label) this.button.setAttribute('aria-label', label)
      else this.button.removeAttribute('aria-label')
      if (this.hasAttribute('pressed')) this.button.setAttribute('aria-pressed', this.getAttribute('pressed') === 'false' ? 'false' : 'true')
      else this.button.removeAttribute('aria-pressed')
    }
    focus(options) {
      this.button?.focus(options)
    }
    get disabled() {
      return this.hasAttribute('disabled')
    }
    set disabled(on) {
      this.toggleAttribute('disabled', !!on)
    }
  },
)

define(
  'fd-field',
  class extends HTMLElement {
    static observedAttributes = ['label', 'help', 'error']
    connectedCallback() {
      this.draw()
    }
    attributeChangedCallback() {
      if (this.isConnected) this.draw()
    }
    draw() {
      const control = this.querySelector('input, select, textarea')
      if (!control) return
      control.id ||= uid('field')
      let label = this.querySelector(':scope > label')
      if (!label) {
        label = el('label')
        this.prepend(label)
      }
      label.htmlFor = control.id
      label.textContent = this.getAttribute('label') ?? ''
      for (const old of this.querySelectorAll(':scope > .fd-help, :scope > .fd-error')) old.remove()
      const error = this.getAttribute('error')
      const help = this.getAttribute('help')
      const said = error || help
      if (said) {
        const line = el('span', { className: error ? 'fd-error' : 'fd-help', id: uid('said'), text: said })
        if (error) line.setAttribute('role', 'alert')
        this.append(line)
        control.setAttribute('aria-describedby', line.id)
      } else control.removeAttribute('aria-describedby')
      if (error) control.setAttribute('aria-invalid', 'true')
      else control.removeAttribute('aria-invalid')
    }
  },
)

// ---- toolbar and tabs

define(
  'fd-toolbar',
  class extends HTMLElement {
    connectedCallback() {
      this.setAttribute('role', 'toolbar')
    }
  },
)

define(
  'fd-tabs',
  class extends HTMLElement {
    connectedCallback() {
      if (this.list) return
      this.list = el('div', { role: 'tablist' })
      if (this.getAttribute('label')) this.list.setAttribute('aria-label', this.getAttribute('label'))
      this.prepend(this.list)
      this.panels = [...this.querySelectorAll(':scope > [data-tab]')]
      this.tabs = this.panels.map((panel) => {
        panel.id ||= uid('tabpanel')
        const tab = el('button', { type: 'button', role: 'tab', id: uid('tab'), 'aria-controls': panel.id, text: panel.dataset.tab })
        panel.setAttribute('role', 'tabpanel')
        panel.setAttribute('aria-labelledby', tab.id)
        tab.addEventListener('click', () => this.select(this.tabs.indexOf(tab)))
        tab.addEventListener('keydown', (event) => {
          const at = this.tabs.indexOf(tab)
          const to = { ArrowRight: at + 1, ArrowLeft: at - 1, Home: 0, End: this.tabs.length - 1 }[event.key]
          if (to === undefined) return
          event.preventDefault()
          this.select((to + this.tabs.length) % this.tabs.length)
          this.tabs[this.selected].focus()
        })
        this.list.append(tab)
        return tab
      })
      const first = this.panels.findIndex((p) => p.hasAttribute('data-selected'))
      this.select(first >= 0 ? first : 0, false)
    }
    // select shows the tab at index; a 'change' event says which (detail.tab, its name).
    select(index, tell = true) {
      if (!this.tabs?.[index]) return
      this.selected = index
      this.tabs.forEach((tab, i) => {
        tab.setAttribute('aria-selected', String(i === index))
        tab.tabIndex = i === index ? 0 : -1
        this.panels[i].hidden = i !== index
      })
      glide(this.list, this.tabs[index])
      if (tell) this.dispatchEvent(new CustomEvent('change', { detail: { index, tab: this.panels[index].dataset.tab } }))
    }
  },
)

// ---- table and list

define(
  'fd-table',
  class extends HTMLElement {
    set columns(columns) {
      this._columns = columns
      this.draw()
    }
    get columns() {
      return this._columns ?? []
    }
    set rows(rows) {
      this._rows = rows
      this.draw()
    }
    get rows() {
      return this._rows ?? []
    }
    draw() {
      const columns = this.columns
      const caption = this.getAttribute('label')
      const table = el(
        'table',
        {},
        caption ? el('caption', { className: 'label-small', text: caption }) : null,
        el('thead', {}, el('tr', {}, ...columns.map((c) => el('th', { scope: 'col', text: c.title ?? c.key })))),
        el(
          'tbody',
          {},
          ...this.rows.map((row) =>
            el('tr', {}, ...columns.map((c) => el('td', { 'data-mono': c.mono ? true : undefined, text: row[c.key] ?? '' }))),
          ),
        ),
      )
      this.replaceChildren(table)
    }
  },
)

define(
  'fd-list',
  class extends HTMLElement {
    set items(items) {
      this._items = items
      this.draw()
    }
    get items() {
      return this._items ?? []
    }
    set current(id) {
      this._current = id
      this.draw()
    }
    get current() {
      return this._current
    }
    draw() {
      const label = this.getAttribute('label')
      const list = el('ul', { 'aria-label': label ?? undefined })
      for (const item of this.items) {
        const button = el(
          'button',
          { type: 'button', 'aria-current': item.id === this._current ? 'true' : undefined },
          item.lamp ? el('fd-lamp', { state: item.lamp }) : null,
          el('span', { className: 'fd-title', text: item.title ?? '', title: item.title || undefined }),
          item.meta ? el('span', { className: 'fd-meta', text: item.meta, title: item.meta }) : null,
        )
        button.addEventListener('click', () => {
          this.current = item.id
          this.dispatchEvent(new CustomEvent('select', { detail: { id: item.id, item } }))
        })
        list.append(el('li', {}, button))
      }
      this.replaceChildren(list)
    }
  },
)

define(
  'fd-empty',
  class extends HTMLElement {
    static observedAttributes = ['heading', 'description']
    connectedCallback() {
      this.draw()
    }
    attributeChangedCallback() {
      if (this.isConnected) this.draw()
    }
    draw() {
      // Keys or links put inside stay, after the words.
      const extra = [...this.children].filter((c) => !c.classList.contains('fd-title') && !c.classList.contains('fd-description'))
      const description = this.getAttribute('description')
      this.replaceChildren(
        el('div', { className: 'fd-title', text: this.getAttribute('heading') ?? '' }),
        ...(description ? [el('p', { className: 'fd-description', text: description })] : []),
        ...extra,
      )
    }
  },
)

// ---- log, diff, markdown

const MAX_LOG = 2000

define(
  'fd-log',
  class extends HTMLElement {
    connectedCallback() {
      this.setAttribute('role', 'log')
      this.tabIndex = 0
    }
    append(...texts) {
      const follow = this.scrollTop + this.clientHeight >= this.scrollHeight - 4
      for (const text of texts) {
        for (const line of String(text).split('\n')) super.append(el('div', { text: line }))
      }
      while (this.childElementCount > MAX_LOG) this.firstElementChild.remove()
      if (follow) this.scrollTop = this.scrollHeight
    }
    clear() {
      this.replaceChildren()
    }
  },
)

define(
  'fd-diff',
  class extends HTMLElement {
    connectedCallback() {
      this.tabIndex = 0
      if (!this.hasAttribute('aria-label')) this.setAttribute('aria-label', 'Diff')
      if (this._text === undefined && this.textContent) this.text = this.textContent
    }
    set text(text) {
      this._text = String(text)
      const lines = this._text.split('\n').map((line) => {
        const kind = line.startsWith('+++') || line.startsWith('---') || line.startsWith('diff ') ? 'file'
          : line.startsWith('@@') ? 'hunk'
          : line.startsWith('+') ? 'add'
          : line.startsWith('-') ? 'del'
          : 'context'
        return el('div', { 'data-line': kind, text: line || ' ' })
      })
      this.replaceChildren(...lines)
    }
    get text() {
      return this._text ?? ''
    }
  },
)

const COPIED_MS = 1500

define(
  'fd-markdown',
  class extends HTMLElement {
    static observedAttributes = ['comment', 'tasks']
    connectedCallback() {
      if (this._text === undefined && this.textContent.trim()) this.text = this.textContent
      if (this._heard) return
      this._heard = true
      this.addEventListener('click', (event) => this._press(event))
      this.addEventListener('auxclick', (event) => event.button === 1 && this._press(event))
    }
    attributeChangedCallback() {
      this._draw()
    }
    get text() {
      return this._text ?? ''
    }
    set text(text) {
      const next = String(text ?? '')
      if (next === this._text) return // what is folded open stays open
      this._text = next
      this._draw()
    }
    get picture() {
      return this._picture ?? null
    }
    set picture(picture) {
      if (picture === this._picture) return
      this._picture = picture
      this._draw()
    }
    get reference() {
      return this._reference ?? null
    }
    set reference(reference) {
      if (reference === this._reference) return
      this._reference = reference
      this._draw()
    }
    get link() {
      return this._link ?? null
    }
    set link(link) {
      if (link === this._link) return
      this._link = link
      this._draw()
    }
    _draw() {
      if (this._text === undefined) return
      const { picture, reference, link } = this
      this.replaceChildren(...markdown(this._text, { comment: this.hasAttribute('comment'), tasks: this.hasAttribute('tasks'), picture, reference, link }))
    }
    _press(event) {
      const target = event.target instanceof Element ? event.target : null
      const link = target?.closest('a[data-outside]')
      const middle = event.button === 1 // which is for a link alone
      if (middle && !link) return
      const box = target?.closest('input[data-line]')
      const copy = target?.closest('.fd-copy')
      const image = target?.closest('img[data-address]')
      if (box) {
        // The text is the page's to change: the box stands as it was until the page gives the new one.
        event.preventDefault()
        const line = Number(box.dataset.line)
        this.dispatchEvent(new CustomEvent('task', { bubbles: true, detail: { line, on: box.checked, text: tick(this._text, line, box.checked) } }))
      } else if (link) {
        event.preventDefault()
        // The page may show in itself what it knows. The middle button, Ctrl and ⌘ mean the browser, as on any page.
        const outside = middle || event.ctrlKey || event.metaKey
        const ref = !outside && link.dataset.ref && JSON.parse(link.dataset.ref)
        const asked = !ref || this.dispatchEvent(new CustomEvent('reference', { bubbles: true, cancelable: true, detail: { ...ref, href: link.href } }))
        // Links open in the user's browser through the app (ui.open_url): a frame opens no window.
        if (asked) import('./forge-kit.js').then(({ forge }) => forge.ui.openUrl({ url: link.href })).catch(() => {})
      } else if (copy) {
        const text = copy.parentElement.querySelector('code').textContent.replace(/\n$/, '')
        import('./forge-kit.js')
          .then(({ forge }) => forge.ui.copy({ text }))
          .then(() => {
            copy.textContent = 'Copied'
            setTimeout(() => (copy.textContent = 'Copy'), COPIED_MS)
          })
          .catch(() => {})
      } else if (image) this.dispatchEvent(new CustomEvent('picture', { bubbles: true, detail: { address: image.dataset.address, src: image.src, alt: image.alt } }))
    }
  },
)
