// pick.js: for a message: the open changes and what the specs want, to put one or several on it. They go along as text, with
// the path of each. As a panel of its own, a press opens one on the page.
import { html, nothing, repeat } from '../~kit/html.js'
import { deltasOf } from '../read/change.js'
import { carried, cut, requirementText } from '../desk/told.js'
import { clip, plural } from '../desk/words.js'
import { bare, icon, key, trouble, wait } from './bits.js'
import { ranked } from './list.js'

const MOST = 8 // things a message takes
const ROOM = 7600 // letters of a message for all that is attached
const FEW = 60 // requirements that show before somebody types

const has = (words) => (text) => text.toLowerCase().includes(words)

export class Pick {
  // picks says that what is pressed goes on a message.
  constructor({ forge, desk, app, picks, draw }) {
    Object.assign(this, { forge, desk, app, picks, draw })
    this.words = ''
    this.chosen = new Map() // id -> what was picked
  }

  // items are the changes and the requirements that fit what somebody typed.
  get items() {
    const { desk } = this
    const words = this.words.trim().toLowerCase()
    const fits = has(words)
    const inside = ({ name, scenarios }) => fits(name) || scenarios.some((one) => fits(one.name))
    const changes = ranked([...desk.changes.values()].map((change) => ({ change, stand: desk.stand(change) })))
      .filter(({ change }) => !words || fits(change.title) || fits(change.name) || change.specs.some(({ spec }) => fits(spec)) || deltasOf(change).some(inside))
      .map(({ change, stand }) => ({ id: `change ${change.name}`, title: change.title, mark: bare(stand.lamp), says: change.specs.map(({ spec }) => spec).join(', ') || 'no spec yet', end: stand.word, icon: 'scroll-text', context: { change: change.name }, text: (room) => carried(change, stand, room) }))
    const requirements = [...desk.specs.values()].flatMap((spec) => spec.requirements.filter((one) => !words || fits(spec.id) || inside(one)).map((one) => {
      const path = `openspec/specs/${spec.id}/spec.md`
      return { id: `requirement ${spec.id} ${one.name}`, title: one.name, mark: icon('book-open', 14), says: spec.id, end: plural(one.scenarios.length, 'scenario'), icon: 'book-open', context: { spec: spec.id, requirement: one.name }, text: (room) => cut(requirementText(one, path), room, `The rest is in ${path}.`) }
    }))
    return { changes, requirements }
  }

  // attach puts some of them on the message, each with as much of it as there is room for.
  async attach(all) {
    let left = ROOM
    const items = all.map((one, i) => {
      const text = one.text(Math.floor(left / (all.length - i)))
      left -= text.length
      return { id: one.id, title: clip(one.title, 120), icon: one.icon, text }
    })
    await this.forge.pieces.pick({ items }).catch((error) => this.app.fail(error, 'It was not attached'))
  }
  press(event, one) {
    if (!this.picks) return this.app.openPage(one.context)
    return this.chosen.size || event.ctrlKey || event.metaKey || event.shiftKey ? this.toggle(one) : this.attach([one])
  }
  toggle(one) {
    if (!this.chosen.delete(one.id) && this.chosen.size < MOST) this.chosen.set(one.id, one)
    this.draw()
  }

  // walk goes through the rows with the arrow keys, from the field above them too.
  walk(event) {
    const rows = [...document.querySelectorAll('.face')]
    const from = rows.indexOf(document.activeElement)
    const to = { ArrowDown: from + 1, ArrowUp: from - 1, Home: from < 0 ? null : 0, End: from < 0 ? null : rows.length - 1 }[event.key]
    if (to === undefined || to === null || (from < 0 && event.key !== 'ArrowDown')) return
    event.preventDefault()
    if (to < 0) document.querySelector('fd-search input')?.focus()
    else rows[Math.min(to, rows.length - 1)]?.focus()
  }

  // ---- the panel

  pane() {
    const { desk, chosen } = this
    if (!desk.ready) return desk.trouble ? html`<div class="fd-scroll">${trouble(desk.trouble.message, { again: () => desk.look() })}</div>` : html`<div class="fd-scroll">${wait([80, 62, 74, 58, 70], 'Reading the specs')}</div>`
    if (desk.missing) return html`<fd-empty heading="This project has no specs" description="OpenSpec keeps them in a folder openspec/, which this one does not have."></fd-empty>`
    const { changes, requirements } = this.items
    const shown = this.words.trim() ? requirements : requirements.slice(0, FEW)
    const group = (title, all) => (all.length ? html`<h2>${title}</h2><ul aria-label=${title}>${repeat(all, ({ id }) => id, (one) => this.row(one))}</ul>` : nothing)
    const onKey = (event) => this.walk(event)
    return html`<div class="find" @keydown=${onKey}><fd-search label="Find a change or a requirement" placeholder="Find a change or a requirement" .value=${this.words} @input=${({ detail }) => ((this.words = detail.value), this.draw())}></fd-search></div>
      <div class="fd-scroll" @keydown=${onKey}>
        ${group('Open changes', changes)}${group('Requirements', shown)}
        ${shown.length < requirements.length ? html`<p class="fd-caption">And ${plural(requirements.length - shown.length, 'more')}. Type a word to find one.</p>` : nothing}
        ${changes.length || requirements.length ? nothing : html`<fd-empty heading=${this.words.trim() ? 'Nothing here fits' : 'Nothing is written yet'}></fd-empty>`}
      </div>
      ${chosen.size ? html`<footer>${key('Clear', () => (chosen.clear(), this.draw()), { variant: 'ghost', small: false })}${key(`Attach ${chosen.size === 1 ? 'one' : chosen.size}`, () => this.attach([...chosen.values()]), { variant: 'primary', small: false })}</footer>` : nothing}`
  }

  row(one) {
    const isChosen = this.chosen.has(one.id)
    return html`<li class="pick" ?data-on=${isChosen}>
      <button type="button" class="face" @click=${(event) => this.press(event, one)} @keydown=${(event) => event.key === ' ' && this.picks && (event.preventDefault(), this.toggle(one))}>${one.mark}<b>${one.title}</b><span class="facts"><span>${one.says}</span><span>${one.end}</span></span></button>
      ${this.picks ? html`<button type="button" class="check" role="checkbox" tabindex="-1" aria-checked=${isChosen} aria-label=${`Attach ${one.title} with others`} @click=${() => this.toggle(one)}>${icon('check', 12)}</button>` : nothing}
    </li>`
  }
}
