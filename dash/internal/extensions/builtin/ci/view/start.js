// start.js: starting a workflow by hand: on which branch, and with what it asks for. The app shows the command and asks
// before anything begins.
import { html, live, nothing, render } from '../~kit/html.js'
import { queueOf } from '../hub/shapes.js'
import { icon, trouble, wait } from './bits.js'
import { Picker } from './picker.js'

const PICKS = new WeakMap() // an input -> what it can be picked from: {all, picks}

export class Starter {
  constructor(page, el) {
    Object.assign(this, { page, el, flow: null, ref: null, values: {}, busy: false })
    el.addEventListener('close', ({ target }) => target === el && (this.flow = null))
    // The list of branches is inside the panel: another one beside it would close it.
    ;[this.body, this.branches] = [el.firstElementChild, new Picker(el.lastElementChild)]
  }

  // open asks for the workflow first, unless it is given.
  open(anchor, flow = null) {
    const { desk, picker } = this.page
    if (!flow) return picker.open(anchor, { title: 'Start a workflow', ...this.known, late: !this.isKnown, done: (id) => this.open(anchor, desk.flow(id)) })
    Object.assign(this, { flow, values: {}, busy: false, ref: desk.repo.base })
    this.page.draw()
    this.draw()
    this.el.open(anchor, { align: 'end' })
    return undefined
  }

  // known are the workflows that can be started, as far as they were read, and isKnown that no more of them is on its way.
  get known() {
    const { flows } = this.page.desk
    const options = (flows ?? []).filter(({ on, own }) => on && own).map((one) => ({ id: one.id, words: `${one.name} ${one.file}`, shows: html`<b>${one.name}</b><span>${one.file}</span>` }))
    return { options, empty: flows ? 'There is no workflow to start' : 'The workflows could not be read' }
  }
  get isKnown() {
    const { flows, noFlows, busy } = this.page.desk
    return !!flows || !!noFlows || !busy
  }

  // file is the workflow as it is on the branch it would run on: there its inputs may be others.
  get entry() {
    return this.page.desk.file(this.flow.path, this.ref)
  }
  // valueOf is what a field holds: what the person gave it, or its usual value. A choice has only what the file on this
  // branch lets one pick.
  valueOf = ({ id, value, type, options }) => {
    const given = this.values[id] ?? value
    if (type !== 'choice') return given
    return [given, value].find((one) => options.includes(String(one))) ?? options[0]
  }
  set(id, value) {
    this.values[id] = value
    this.page.draw()
  }

  // says is how far the person is with it, for an AI that they ask about it: {title, text}, or null while it is shut.
  get says() {
    const { flow, ref } = this
    if (!flow || !this.el.opened) return null
    const fields = (this.entry.value?.inputs ?? []).map((one) => `- ${one.id}: ${String(this.valueOf(one) ?? '').trim() || (one.needed ? 'still empty, and it is needed' : 'empty')}`)
    return { title: `Start ${flow.name}`, text: `They are about to start the workflow ${flow.name} on the branch ${ref}${fields.length ? `, with these in its fields:\n${fields.join('\n')}` : ''}` }
  }

  fieldOf = ({ id }) => [...this.body.querySelectorAll('[data-input]')].find(({ dataset }) => dataset.input === id)?.querySelector('input, select')
  // lacks are the inputs that have to be given and are not.
  lacks = (inputs) => inputs.filter((one) => one.needed && one.type !== 'boolean' && !String(this.valueOf(one) ?? '').trim())

  async start(inputs) {
    const { flow, ref, page } = this
    const { desk } = page
    const { turn } = desk
    this.busy = true
    this.draw()
    const given = Object.fromEntries(inputs.map((one) => [one.id, String(this.valueOf(one) ?? '')]))
    const wrote = await desk.act(inputs.length ? 'start-with' : 'start', { workflow: flow.id, ref, ...(inputs.length && { inputs: JSON.stringify(given) }) }, { say: `${flow.name} is asked to start on ${ref}` })
    this.busy = false
    if (turn !== desk.turn) return undefined // another project is picked by now
    if (wrote === null) return this.flow && this.draw()
    this.el.close()
    // gh writes the address of the run where GitHub says which one it became.
    const [, id] = /\/actions\/runs\/(\d+)/.exec(wrote) ?? []
    page.open(id ? { kind: 'run', id } : { kind: 'flow', id: flow.id })
    return undefined
  }

  branch(anchor) {
    const { desk } = this.page
    const { base } = desk.repo
    const here = desk.local?.here
    // The main branch first, then the one the project is on; those of the merge queue are GitHub's own.
    const named = () => {
      const all = (desk.heads?.list ?? []).map(({ name }) => name).filter((name) => !queueOf(name))
      const first = [base, here].filter((name) => all.includes(name))
      return [...new Set([...first, ...all])].map((name) => ({ id: name, words: name, shows: html`<b class="mono">${name}</b><span>${name === base ? 'the main branch' : name === here ? 'your project is on it' : ''}</span>` }))
    }
    const find = desk.heads?.whole ? null : async (words) => {
      if (desk.seek(words)?.trouble) desk.tryAgain(desk.seek(words))
      const entry = desk.seek(words)
      await entry?.work
      if (entry?.trouble) throw entry.trouble
      return named()
    }
    this.branches.open(anchor, { title: 'The branch it runs on', options: named(), picked: this.ref, align: 'start', find, done: (name) => {
      this.ref = name
      this.page.draw()
    } })
  }

  draw() {
    if (this.isKnown) this.page.picker.renew(this.known)
    if (!this.flow || !this.page.desk.repo) return
    const { flow, ref, busy, entry } = this
    const inputs = entry.value?.inputs
    const lacks = inputs ? this.lacks(inputs) : []
    render(
      html`<h2>Start ${flow.name}</h2>
        <div class="fd-scroll fields">
          <div class="field"><b>On the branch</b><button type="button" class="pick" aria-label=${`On the branch ${ref}`} aria-haspopup="listbox" @click=${(event) => this.branch(event.currentTarget)}>${icon('git-branch', 14)}<span>${ref}</span>${icon('chevrons-up-down', 14)}</button></div>
          ${entry.value ? (inputs ? inputs.map((one) => this.field(one)) : html`<p class="fd-caption">Its file on ${ref} does not let it be started by hand. That takes <code>workflow_dispatch</code> under <code>on</code>.</p>`) : entry.trouble ? trouble(entry.trouble, { title: 'Its file could not be read' }) : wait([60, 80], 'Reading what it asks for')}
        </div>
        <footer>${lacks.length ? html`<button type="button" class="fd-key" data-variant="ghost" data-size="small" title="Go to the first of them" @click=${() => this.fieldOf(lacks[0])?.focus()}>${lacks.length === 1 ? 'One field is' : `${lacks.length} fields are`} still empty</button>` : nothing}<span class="fd-spacer"></span><button type="button" class="fd-key" data-variant="primary" ?disabled=${busy || !inputs || !!lacks.length} @click=${() => this.start(inputs)}>${icon('play', 14)}Start</button></footer>`,
      this.body,
    )
  }

  // picksOf are what an input can be picked from: its own list, or the repository's environments, none while they are
  // read. The same ones come back while nothing changed, as a list that is open closes when it gets new ones.
  picksOf(one) {
    const { type, options, value, needed } = one
    const places = type === 'environment' ? this.page.desk.environments() : null
    if (places?.busy && !places.value) return []
    const all = (places ? places.value : type === 'choice' && options) || []
    if (!all.length) return null
    if (PICKS.get(one)?.all !== all) {
      const picks = [...(value && !all.includes(String(value)) && type === 'environment' ? [String(value)] : []), ...all].map((pick) => ({ value: pick, title: pick }))
      if (type === 'environment' && !needed) picks.unshift({ value: '', title: 'None' })
      PICKS.set(one, { all, picks })
    }
    return PICKS.get(one).picks
  }

  field(one) {
    const { id, title, type, needed } = one
    const value = this.valueOf(one)
    const picks = this.picksOf(one)
    if (type === 'boolean') return html`<fd-switch label=${title} ?checked=${String(value) === 'true'} @change=${({ detail }) => this.set(id, detail.value)}></fd-switch>`
    if (picks) return html`<div class="field" data-input=${id}><b>${title}</b><fd-select label=${title} placeholder=${picks.length ? 'Pick one' : 'Reading the environments'} ?disabled=${!picks.length} .options=${picks} .value=${live(String(value))} @change=${({ detail }) => this.set(id, detail.value)}></fd-select></div>`
    return html`<div class="field" data-input=${id}><b>${title}${needed ? nothing : html`<span>, may stay empty</span>`}</b><input class="fd-input" aria-label=${title} type=${type === 'number' ? 'number' : 'text'} .value=${live(String(value ?? ''))} @input=${({ target }) => this.set(id, target.value)} @keydown=${(event) => event.key === 'Enter' && !this.lacks(this.entry.value.inputs).length && this.start(this.entry.value.inputs)} /></div>`
  }
}
