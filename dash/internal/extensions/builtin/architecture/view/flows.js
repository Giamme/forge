// flows.js: how something goes through the project, step by step: a login, a run, an order. A flow is a list of steps
// from part to part, each with a sentence; it plays on the map. The Architect writes them, or a person does by pressing
// the parts in their order.
import { html, live, nothing, render } from '../~kit/html.js'
import { idFor } from '../map/book.js'
import { titleOf } from '../map/names.js'
import { plural, talkKey } from './words.js'

const BEAT = 2600 // how long a step stays while a flow plays

export class Flows {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.timer = 0
  }
  fresh() {
    this.stop()
    this.studio.record = null
  }

  draw() {
    const { studio } = this
    if (!studio.atlas) return render(nothing, this.el)
    const flow = studio.openFlow
    render(flow ? this.one(flow) : this.all(), this.el)
    return undefined
  }

  // ---- the list

  all() {
    const { studio } = this
    const { flows } = studio.book
    const { readOnly, record } = studio
    if (record) {
      return html`<div class="fd-scroll list"><div class="lead"><p>Press the parts on the map in the order things go through them. Each press after the first is a step.</p></div>
        <ol class="steps">${record.steps.map((step, i) => this.line(step, i, null))}</ol></div>`
    }
    return html`<div class="fd-scroll list">
      <div class="lead">
        <p>A flow shows how something goes through the parts: a login, an order, a request.</p>
        ${readOnly ? nothing : html`<div class="keys"><button type="button" class="fd-key" data-size="small" @click=${() => this.begin()}><fd-icon name="plus" size="14"></fd-icon>New flow</button>
          ${talkKey(studio, 'Ask for one', 'Write a flow for the most important thing this project does, from where it begins to where it ends.')}</div>`}
      </div>
      ${flows.length
        ? html`<ul class="rows">${flows.map((flow) => html`<li><button type="button" class="row" @click=${() => studio.pickStep(flow.id, 0)}><span class="top"><fd-icon name="route" size="14"></fd-icon><b>${flow.title}</b><small>${plural(flow.steps?.length ?? 0, 'step')}</small></span>${flow.about ? html`<span class="said">${flow.about}</span>` : nothing}</button></li>`)}</ul>`
        : html`<fd-empty heading="No flows yet" description="Record one by pressing parts on the map, or let the Architect find it in the code."></fd-empty>`}
    </div>`
  }

  // ---- one of them

  one(flow) {
    const { studio } = this
    const { step } = studio.step
    const { readOnly } = studio
    const steps = flow.steps ?? []
    const say = (title, keys, value) => studio.attempt(() => studio.say(title, [[['flows', flow.id, ...keys], value]]))
    return html`<div class="fd-scroll list">
      <header class="about">
        <p class="fd-line"><button type="button" class="fd-tool" aria-label="Back to the flows" data-tip="Back" @click=${() => this.leave()}><fd-icon name="arrow-left" size="15"></fd-icon></button>
          <input class="fd-grow plain strong" aria-label="The flow’s name" .value=${live(flow.title)} ?readonly=${readOnly} @change=${(event) => event.target.value.trim() && say('Rename a flow', ['title'], event.target.value.trim())} />
          ${readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label="More about this flow" aria-haspopup="menu" @click=${(event) => this.more(flow, event.currentTarget)}><fd-icon name="ellipsis" size="15"></fd-icon></button>`}</p>
        <textarea class="plain" rows="2" aria-label="What the flow is" placeholder="What goes through here, and when" .value=${live(flow.about ?? '')} ?readonly=${readOnly} @change=${(event) => say('Describe a flow', ['about'], event.target.value.trim() || undefined)}></textarea>
        <div class="keys play" role="group" aria-label="Play the flow">
          <button type="button" class="fd-tool" aria-label="Step before" data-tip="Step before" ?disabled=${step <= 0} @click=${() => this.go(step - 1)}><fd-icon name="chevron-left" size="16"></fd-icon></button>
          <button type="button" class="fd-key" data-size="small" @click=${() => (this.timer ? this.stop(true) : this.play())}><fd-icon name=${this.timer ? 'pause' : 'play'} size="13"></fd-icon>${this.timer ? 'Pause' : 'Play'}</button>
          <button type="button" class="fd-tool" aria-label="Next step" data-tip="Next step" ?disabled=${step >= steps.length - 1} @click=${() => this.go(step + 1)}><fd-icon name="chevron-right" size="16"></fd-icon></button>
          <span class="fd-caption">${steps.length ? `${step + 1} of ${steps.length}` : 'No steps yet'}</span>
        </div>
      </header>
      <ol class="steps">${steps.map((one, i) => this.line(one, i, flow))}</ol>
      ${readOnly ? nothing : html`<div class="pad"><button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => this.begin(flow)}><fd-icon name="plus" size="13"></fd-icon>Add steps on the map</button></div>`}
    </div>`
  }

  line(one, i, flow) {
    const { studio } = this
    const { atlas, readOnly } = studio
    const name = (path) => {
      const id = path ? atlas.at(path) : null
      return id === null ? html`<em title="This part is no longer there">${path || 'outside'}</em>` : titleOf(atlas, id)
    }
    const on = flow && studio.step?.step === i
    const where = [...(one.where ?? '').matchAll(/([\w@.\-/[\]()]+\.\w+)(?::(\d+))?/g)].filter(([, path]) => atlas.files.has(path))
    return html`<li ?data-on=${on}>
      <button type="button" class="step" aria-current=${on ? 'step' : nothing} ?disabled=${!flow} @click=${() => { this.stop(); this.go(i) }}><i>${i + 1}</i><span>${one.from ? html`${name(one.from)} → ` : nothing}<b>${name(one.to)}</b></span></button>
      ${on
        ? html`<div class="more-of">
            <textarea class="plain" rows="2" aria-label=${`What happens in step ${i + 1}`} placeholder="What happens here" .value=${live(one.says ?? '')} ?readonly=${readOnly} @change=${(event) => this.steps(flow, 'Describe a step', (list) => list.map((step, j) => (j === i ? { ...step, says: event.target.value.trim() } : step)))}></textarea>
            ${where.length ? html`<ul class="proof">${where.map(([, path, line]) => html`<li><button type="button" class="line" @click=${() => studio.peek({ path, line: Number(line) || 1 })}><span>${path.split('/').pop()}</span><i>${line ? `:${line}` : ''}</i></button></li>`)}</ul>` : nothing}
            ${readOnly ? nothing : html`<div class="keys">
              <button type="button" class="fd-tool" aria-label="Move the step up" data-tip="Earlier" ?disabled=${i === 0} @click=${() => this.move(flow, i, -1)}><fd-icon name="arrow-up" size="14"></fd-icon></button>
              <button type="button" class="fd-tool" aria-label="Move the step down" data-tip="Later" ?disabled=${i === flow.steps.length - 1} @click=${() => this.move(flow, i, 1)}><fd-icon name="arrow-down" size="14"></fd-icon></button>
              <button type="button" class="fd-tool" aria-label="Take the step out" data-tip="Take it out" @click=${() => this.steps(flow, 'Take a step out', (list) => list.filter((_, j) => j !== i))}><fd-icon name="trash" size="14"></fd-icon></button></div>`}
          </div>`
        : one.says
          ? html`<p>${one.says}</p>`
          : nothing}
    </li>`
  }

  steps(flow, title, change) {
    return this.studio.attempt(() => this.studio.say(title, [[['flows', flow.id, 'steps'], change(flow.steps ?? [])]]))
  }
  move(flow, i, by) {
    this.studio.step.step = i + by
    return this.steps(flow, 'Move a step', (list) => {
      const next = [...list]
      next.splice(i + by, 0, next.splice(i, 1)[0])
      return next
    })
  }
  more(flow, at) {
    const { studio } = this
    studio.forge.menu(at, [
      { title: 'Save as Markdown', icon: 'download', run: () => studio.attempt(() => studio.save('flow')) },
      { title: 'Ask the Architect about it', icon: 'sparkles', disabled: studio.readOnly, run: () => studio.talk(`Check the flow “${flow.title}” against the code, and mend what is wrong or missing.`) },
      null,
      { title: 'Delete the flow', icon: 'trash', danger: true, run: () => studio.attempt(async () => { studio.step = null; await studio.say('Delete a flow', [[['flows', flow.id], undefined]]) }) },
    ])
  }

  // ---- playing it

  go(step) {
    const flow = this.studio.openFlow
    if (!flow || step < 0 || step >= flow.steps.length) return
    this.studio.pickStep(flow.id, step)
  }
  play() {
    const { studio } = this
    if (studio.step.step >= studio.openFlow.steps.length - 1) this.go(0)
    const beat = () => {
      const flow = studio.openFlow
      if (!flow || studio.step.step >= flow.steps.length - 1) return this.stop(true)
      this.go(studio.step.step + 1)
      return undefined
    }
    this.timer = setInterval(beat, BEAT)
    studio.draw()
  }
  stop(draw = false) {
    clearInterval(this.timer)
    this.timer = 0
    if (draw) this.studio.draw()
  }
  leave() {
    this.stop()
    this.studio.letGo()
    this.studio.draw()
  }

  // ---- writing one by hand: each part that is pressed is where the flow goes next

  begin(flow = null) {
    const { studio } = this
    this.stop()
    const last = studio.atlas.at(flow?.steps?.at(-1)?.to ?? null)
    studio.letGo()
    studio.record = { flow: flow?.id ?? null, last, steps: [] }
    studio.set({ tab: 'flows' })
  }
  take(id) {
    const { record } = this.studio
    const part = this.studio.atlas.get(id)
    if (!part || id === record.last) return
    if (record.last !== null) record.steps.push({ from: record.last, to: id })
    record.last = id
    this.studio.draw()
  }
  back() {
    const { record } = this.studio
    const step = record.steps.pop()
    record.last = step ? step.from : null
    this.studio.draw()
  }
  async done() {
    const { studio } = this
    const { record } = studio
    if (!record.steps.length) {
      studio.record = null
      return studio.draw()
    }
    const steps = record.steps.map(({ from, to }) => ({ from: studio.atlas.homeOf(from), to: studio.atlas.homeOf(to) }))
    if (record.flow) {
      const flow = studio.book.flows.find((one) => one.id === record.flow)
      const at = flow.steps?.length ?? 0
      await studio.say('Add steps to a flow', [[['flows', flow.id, 'steps'], [...(flow.steps ?? []), ...steps]]])
      studio.record = null
      return studio.pickStep(flow.id, at)
    }
    const { value } = await studio.forge.ui.prompt({ title: 'Name the flow', label: 'Name', placeholder: 'Signing in', confirm: 'Keep it' })
    if (!value?.trim()) return undefined
    const id = idFor(value, studio.book.flows)
    await studio.say('Record a flow', [[['flows', id], { id, title: value.trim(), steps }]])
    studio.record = null
    return studio.pickStep(id, 0)
  }
}

// flowText writes a flow for a document.
export function flowText(studio, flow) {
  const { atlas } = studio
  const name = (path) => (path && atlas.at(path) !== null ? titleOf(atlas, atlas.at(path)) : path || 'outside')
  return `## ${flow.title}\n\n${flow.about ? `${flow.about}\n\n` : ''}${(flow.steps ?? []).map((one, i) => `${i + 1}. ${one.from ? `${name(one.from)} → ` : ''}**${name(one.to)}**${one.says ? `: ${one.says}` : ''}${one.where ? ` (${one.where})` : ''}`).join('\n')}\n`
}
