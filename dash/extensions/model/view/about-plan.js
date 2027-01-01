// about-plan.js: the plan of a model in the page (doc/plan.js): for what it is meant, what the real thing is like, and all that it
// consists of, each entry with a tick once something of its name is there. It is what the tool plan writes and reads; and below it
// what the model still wants, as the check tells it to an AI.
import { html, nothing } from '../~kit/html.js'
import { planned } from '../doc/edit.js'
import { LEVELS, LISTS } from '../doc/plan.js'
import { walk } from '../doc/scene.js'
import { entriesOf, wantsOf } from '../doc/wants.js'
import { choice, row, text } from './fields.js'

const KINDS = { forms: 'large form', parts: 'part', details: 'detail', materials: 'material', marks: 'mark', wear: 'trace of wear' }
const AGAIN = 'its name' // says that an entry goes by its own words again

export class AboutPlan {
  constructor(studio) {
    this.studio = studio
    this.begun = false // a plan that is empty so far, and is written here now
    this.opened = new Set() // entries that show what they became
    this.wants = null // what it still wants: { scene, list }, as long as nothing changes
  }

  edit(words, fields) {
    this.studio.edit(words, (scene) => planned(scene, fields))
  }

  page() {
    const { studio } = this
    const { scene, readOnly } = studio
    const { plan } = scene
    if (!plan && !this.begun) {
      if (readOnly) return nothing
      return html`<section class="fd-section plan"><h3>Plan</h3>
        <p class="fd-caption">All that the real thing consists of, written down before it is built: whoever goes on with it sees what is still missing.</p>
        <div class="plan-keys"><button type="button" class="fd-key" data-size="small" @click=${() => ((this.begun = true), studio.draw())}>Begin a plan</button><button type="button" class="fd-key" data-size="small" @click=${() => studio.ask('Plan this model: ')}><fd-icon name="sparkles" size="13"></fd-icon>Ask your AI for one</button></div>
      </section>`
    }
    const all = entriesOf(scene)
    const done = all.filter((one) => one.done).length
    const { least = {} } = LEVELS[plan?.level] ?? {}
    return html`<section class="fd-section plan"><h3>Plan${all.length ? html`<span class="kind">${done} of ${all.length} there</span>` : nothing}</h3>
      ${row('Meant', choice({ label: 'What it is meant for', placeholder: 'Not said', disabled: readOnly, value: plan?.level ?? '', options: Object.entries(LEVELS).map(([value, { label }]) => ({ value, title: label })), set: (level) => this.edit('What it is meant for', { level }) }), LEVELS[plan?.level]?.about ?? 'How near somebody comes to it')}
      ${row('Story', text({ area: true, label: 'Its story', value: plan?.story ?? '', of: 'plan story', disabled: readOnly, placeholder: 'What it is, how large, how old, who uses it', set: (story) => this.edit('Its story', { story: story || null }) }))}
      ${Object.entries(LISTS).map(([list, { label, about, asks }]) => this.list(list, { label, about, asks, least: least[list] ?? 0, entries: all.filter((one) => one.list === list) }))}
      ${this.lacks()}
    </section>`
  }

  // list is one of its lists: entries that one ticks off by making them.
  list(list, { label, about, asks, least, entries }) {
    const { studio } = this
    const { readOnly } = studio
    if (readOnly && !entries.length) return nothing
    const more = least - entries.length
    const add = (event) => {
      const names = event.target.value.split(/[,\n]/).map((one) => one.trim()).filter(Boolean)
      event.target.value = ''
      if (names.length) this.edit(`Plan ${names.join(', ')}`.slice(0, 80), { [list]: names })
    }
    return html`<details class="plan-list" ?open=${entries.length > 0 || more > 0 || this.begun}><summary data-tip=${about} data-tip-side="left">${label}<span>${entries.length ? `${entries.filter((one) => one.done).length} of ${entries.length}` : ''}${more > 0 ? ` · ${more} more for such a thing` : ''}</span></summary>
      <ul>${entries.map((one) => this.entry(one))}</ul>
      ${readOnly ? nothing : html`<input class="words" type="text" spellcheck="false" autocomplete="off" aria-label=${`Add a ${KINDS[list]}`} placeholder=${`Add a ${KINDS[list]}`} data-tip=${asks} data-tip-side="left" @change=${add} />`}
    </details>`
  }

  entry({ list, name, by, done }) {
    const { studio, opened } = this
    const key = `${list} ${name}`
    const open = opened.has(key)
    const turn = () => {
      if (!opened.delete(key)) opened.add(key)
      studio.draw()
    }
    return html`<li ?data-done=${done}>
      <button type="button" class="of" aria-expanded=${open} aria-label=${`${name}: ${done ? 'it is there' : 'still to be made'}`} @click=${turn}><fd-icon name=${done ? 'circle-check' : 'circle'} size="14"></fd-icon><span>${name}</span>${by.length ? html`<small>${by.join(', ')}</small>` : nothing}</button>
      ${studio.readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label=${`Take ${name} out of the plan`} @click=${() => this.edit(`Take ${name} out of the plan`, { [list]: { [name]: null } })}><fd-icon name="x" size="12"></fd-icon></button>`}
      ${open ? this.became({ list, name, by }) : nothing}
    </li>`
  }

  // became says what an entry is called in the model, where that is not its own name; and picks that.
  became({ list, name, by }) {
    const { studio } = this
    const { scene, readOnly } = studio
    const names = []
    walk(scene, (object) => void names.push(object.name))
    const all = [...names, ...Object.keys(scene.materials).filter((one) => !names.includes(one))]
    const there = by.filter((one) => names.includes(one))
    return html`<div class="became">${row('Is there as', choice({ label: `What ${name} became`, disabled: readOnly, value: by.length > 1 ? null : (by[0] ?? ''), placeholder: by.join(', '), options: [{ value: '', title: 'What has its name' }, ...all.map((one) => ({ value: one, title: one }))], set: (one) => this.edit(one ? `${name} is ${one}` : `${name} goes by ${AGAIN}`, { [list]: { [name]: one ? [one] : [] } }) }))}
      ${there.length ? html`<button type="button" class="fd-key" data-size="small" @click=${() => studio.pick(there)}>Pick it</button>` : nothing}</div>`
  }

  // lacks tells what it still wants, when somebody asks: on a large model that takes a moment.
  lacks() {
    const { studio } = this
    const { scene, builder } = studio
    const known = this.wants?.scene === scene ? this.wants.list : null
    const look = () =>
      studio.attempt(async () => {
        await builder.ready(scene)
        this.wants = { scene, list: wantsOf(scene, builder) }
        studio.draw()
      })
    if (!known) return html`<button type="button" class="fd-key wide-key" data-size="small" @click=${look}><fd-icon name="scan-eye" size="13"></fd-icon>What does it still want?</button>`
    if (!known.length) return html`<p class="fd-caption" role="status">Nothing that can be told from its numbers. Whether it looks right is for your eyes.</p>`
    const names = new Set()
    walk(scene, (object) => void names.add(object.name))
    return html`<div role="status"><h4>What it still wants</h4><ul class="wrongs">${known.map(({ names: of, say }) => {
      const there = of.filter((one) => names.has(one))
      return html`<li><span>${say}</span>${there.length ? html`<button type="button" @click=${() => studio.pick(there)}>Pick ${there.length === 1 ? there[0] : `these ${there.length}`}</button>` : nothing}</li>`
    })}</ul></div>` // prettier-ignore
  }
}
