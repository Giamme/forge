// classes.js: the classes of what is picked, in the right pane: each to take away, to do without for a look, or to swap for
// another one of its kind, and a field that offers those that the page's sheets have. What the arrow keys go over shows on the
// canvas, and Enter takes it.
import { html, live, nothing } from '../~kit/html.js'
import { classes } from '../doc/markup.js'
import { setClasses } from '../doc/style.js'
import { alikes, catalogue, offered, saysOf } from '../doc/utility.js'
import { lengthOn, plainly } from '../doc/wearing.js'

const LIST = 'class-list'

export class Classes {
  constructor(studio) {
    this.studio = studio
    this.off = null // what does without some classes for a look: {about, names, at: [{view, key}]}
    this.shut()
  }

  // shut has the field empty again: text is what is typed, i the one of the list that shows, old the class that is to be swapped,
  // and open whether the list is there.
  shut() {
    this.text = ''
    this.i = -1
    this.old = null
    this.open = false
  }

  // isDressed says that all of some elements wear utility classes.
  isDressed = (items) => items.every(({ view, node }) => classes(node).some((name) => catalogue(view).get(name)?.isUtility))

  // about is told what is picked, before the pane is drawn: another thing has all of its classes again.
  about(about) {
    if (this.off && this.off.about !== about) {
      for (const { view, key } of this.off.at) view.without(key)
      this.off = null
    }
    if (this.told !== about) this.shut()
    this.told = about
  }

  // shows is a value as somebody reads it: in px where it is a length, and with what its tokens stand for.
  shows = ({ view, key }) => (value) => {
    const n = lengthOn(view, key, value)
    if (Number.isFinite(n) && /[a-z(]/i.test(value)) return `${Math.round(n * 100) / 100}px`
    const plain = plainly(view, key, value)
    return plain.length > 60 ? `${plain.slice(0, 59)}…` : plain
  }

  // ---- what is done

  // work gives each of what is picked another list of classes: next gets the one that it has.
  work = (next) => (draft) => {
    for (const { file, key } of this.studio.items) {
      const had = classes(draft.page(file).node(key))
      const to = [...new Set(next(had))]
      if (to.join(' ') !== had.join(' ')) setClasses(draft, file, key, to)
    }
  }
  // taking has a class come, in the place of the one that is to be swapped where there is one.
  taking = (names, { old } = this) => this.work((had) => (old ? had.flatMap((name) => (name === old ? names : [name])) : [...had, ...names]))

  drop = (name) => this.studio.attempt(() => this.studio.act(`Take the class ${name} away`, this.work((had) => had.filter((one) => one !== name))))

  without(name) {
    const { studio } = this
    const names = new Set(this.off?.names)
    if (!names.delete(name)) names.add(name)
    this.off = { about: this.told, names, at: studio.items.map(({ view, key }) => ({ view, key })) }
    for (const { view, key } of this.off.at) view.without(key, [...names])
    studio.held = null
    studio.draw()
  }

  try(i) {
    const { studio } = this
    this.i = i
    const one = this.list[i]
    studio.attempt(() => studio.preview(one ? this.taking([one.name]) : null))
  }

  take(names) {
    const { studio, old } = this
    const work = this.taking(names)
    const title = old ? `Swap ${old} for ${names.join(' ')}` : `Add the class ${names.join(' ')}`
    this.shut()
    studio.attempt(() => (names.length ? studio.act(title, work) : studio.preview(null)))
    studio.draw()
  }

  leave() {
    if (!this.open && !this.old) return
    this.shut()
    this.studio.preview(null)
  }

  keys(event) {
    const { key } = event
    const step = { ArrowDown: 1, ArrowUp: -1 }[key]
    if (step) {
      event.preventDefault()
      this.open = true
      this.studio.now() // what was typed just now has its list
      const n = this.list.length
      if (n) this.try(this.i < 0 && step < 0 ? n - 1 : (this.i + step + n) % n)
      else this.studio.draw()
    } else if (key === 'Enter') {
      event.preventDefault()
      const one = this.list[this.i]
      this.take(one ? [one.name] : this.text.trim() === this.old ? [this.old] : this.text.trim().split(/\s+/).filter(Boolean))
    } else if (key === 'Escape' && (this.open || this.text)) {
      event.preventDefault()
      event.stopPropagation()
      this.leave()
    }
  }

  // swap has the field ask for another class of the same kind.
  swap(name, chip) {
    this.shut()
    Object.assign(this, { old: name, text: name, open: true })
    this.studio.draw()
    this.studio.now()
    const field = chip.closest('.classes').querySelector('input')
    field.focus()
    field.select()
  }

  // ---- what stands in the pane

  part(items) {
    const { studio, off } = this
    const [first] = items
    // What only shows for now is not among them.
    const lists = items.map(({ file, key, node }) => classes(studio.board.pageOf(file)?.node(key) ?? node))
    const names = [...new Set(lists.flat())]
    const all = catalogue(first.view)
    const shows = this.shows(first)
    const likes = this.old ?? (this.text && all.has(this.text.trim()) ? this.text.trim() : null)
    this.list = this.open ? offered(first.view, this.text, { like: likes, worn: names }) : []
    // The one that is to be swapped stands among those of its kind, and the keys go on from there.
    const isAll = this.old && this.text === this.old
    if (isAll) this.list = alikes(first.view, this.old).map((name) => ({ name, isKin: true }))
    if (isAll && this.i < 0) this.i = this.list.findIndex(({ name }) => name === this.old)
    if (likes && !this.old && this.open && !names.includes(likes)) this.list.unshift({ name: likes, isKin: true })
    const says = (name) => (all.has(name) ? saysOf(all.get(name), shows) : 'No rule of this page speaks of it')
    const chip = (name) => {
      const n = lists.filter((list) => list.includes(name)).length
      const isOff = !!off?.names.has(name)
      const some = n < lists.length ? `, on ${n} of ${lists.length}` : ''
      return html`<span class="class-chip" role="group" aria-label=${name} ?data-off=${isOff} ?data-some=${!!some} ?data-idle=${!all.has(name)} ?data-old=${name === this.old}>
        <button type="button" class="look" aria-pressed=${!isOff} aria-label=${`${name} on`} data-tip=${isOff ? 'Have it back' : 'Without it, for a look'} @click=${() => this.without(name)}><i></i></button>
        <button type="button" class="word" data-tip=${`${says(name)}${some}`} aria-label=${`${name}: another in its place`} ?disabled=${studio.readOnly} @click=${(event) => this.swap(name, event.currentTarget)}>${name}</button>
        <button type="button" class="gone" aria-label=${`Take ${name} away`} data-tip="Take it away" ?disabled=${studio.readOnly} @click=${() => this.drop(name)}><fd-icon name="x" size="11"></fd-icon></button>
      </span>`
    }
    const option = ({ name, isKin }, i) => html`${i === 0 && isKin ? html`<li class="fd-caption" role="presentation">Of its kind</li>` : !isKin && i && this.list[i - 1].isKin ? html`<li class="fd-caption" role="presentation">Others</li>` : nothing}
      <li role="option" id=${`${LIST}-${i}`} aria-selected=${i === this.i} @pointerdown=${(event) => event.preventDefault()} @pointerenter=${() => i !== this.i && this.try(i)} @click=${() => this.take([name])}><span>${name}</span><small>${says(name)}</small></li>`
    return html`<div class="classes">
      ${names.length ? html`<div class="class-chips">${names.map(chip)}</div>` : nothing}
      ${studio.readOnly
        ? nothing
        : html`<input class="fd-input" data-size="small" role="combobox" autocomplete="off" spellcheck="false" autocapitalize="off" aria-label=${this.old ? `Another class for ${this.old}` : 'Add a class'} placeholder="Add a class"
            aria-autocomplete="list" aria-expanded=${this.list.length > 0} aria-controls=${LIST} aria-activedescendant=${this.i < 0 ? nothing : `${LIST}-${this.i}`} .value=${live(this.text)}
            @input=${(event) => {
              Object.assign(this, { text: event.target.value, open: true })
              this.try(-1)
            }}
            @keydown=${(event) => this.keys(event)} @blur=${() => this.leave()} />`}
      ${this.list.length ? html`<ul id=${LIST} class="class-list" role="listbox" aria-label="Classes of this page">${this.list.map(option)}</ul>` : this.open && this.text.trim() && !all.has(this.text.trim()) ? html`<p class="fd-caption">No sheet of this page has it. Enter gives it all the same.</p>` : nothing}
    </div>`
  }

  // seen has the one that the keys are on in view, once the pane is drawn.
  seen(el) {
    if (this.open && this.i >= 0) el.querySelector(`#${LIST}-${this.i}`)?.scrollIntoView?.({ block: 'nearest' })
  }
}
