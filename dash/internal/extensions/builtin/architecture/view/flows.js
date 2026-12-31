// flows.js: how something goes through the project, step by step: a login, a run, an order. A flow is a list of steps
// from part to part, each with a sentence; it plays on the map. The code itself tells of many (map/found.js): from an
// address, a page or a command down to the data. Others are written, by the Architect or by a person who presses the
// parts in their order.
import { html, nothing, render } from '../~kit/html.js'
import { idFor } from '../map/book.js'
import { score } from '../map/find.js'
import { dataWords, doorsOf, keptOf, passesWords, stepWords, titleOfDoor } from '../map/found.js'
import { nameOfRef, titleOf } from '../map/names.js'
import { fileOf } from '../map/things.js'
import { baseOf } from '../read/resolve.js'
import { today } from './story.js'
import { broken, coded, faceOf, number, plural, talkKey } from './words.js'

const BEAT = 2800 // how long a step stays while a flow plays
const HITS = 60 // that a search shows
const DEEP = 5 // steps are set in so far at most

// linesOf are the lines in which a written step says it happens: [{ path, line }], of files that are on the map.
const linesOf = (atlas, { where }) => [...(where ?? '').matchAll(/([\w@.\-/[\]()]+\.\w+)(?::(\d+))?/g)].filter(([, path]) => atlas.files.has(path)).map(([, path, line]) => ({ path, line: Number(line) || 0 }))
// codeOf is where one reads what happens in a step: the function it comes to, or, with call, the line that leads there;
// else the file it goes to. A folder has no code: null.
export function codeOf(atlas, step, { call = false } = {}) {
  const { kind, path, thing } = atlas.get(atlas.at(step.to ?? '')) ?? {}
  const there = step.path ? { path: step.path, line: step.line } : kind === 'thing' ? { path, line: thing.line } : null
  const leads = step.at ? (step.code ? step.at : null) : linesOf(atlas, step)[0]
  return (call ? (leads ?? there) : (there ?? leads)) ?? (kind === 'file' ? { path } : null)
}

export const DOOR_ICONS = { route: 'globe', page: 'app-window', command: 'terminal', rpc: 'radio-tower', take: 'inbox', start: 'play', function: 'square-function' }

export class Flows {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.timer = 0
    this.find = ''
  }
  fresh() {
    this.stop()
    this.find = ''
    this.studio.record = null
  }

  draw() {
    const { studio } = this
    if (!studio.atlas) return render(nothing, this.el)
    if (studio.film.on) return render(today(studio, 'flows', 'The flows'), this.el)
    if (studio.early) return render(html`<p class="fd-caption pad">Reading the project.</p>`, this.el)
    const flow = studio.openFlow
    render(flow?.found ? this.way(flow) : flow ? this.one(flow) : studio.record ? this.recording() : this.all(), this.el)
    this.bringUp()
    return undefined
  }
  // bringUp keeps the step that is on in sight.
  bringUp() {
    const { step } = this.studio
    const now = step && `${step.flow} ${step.step}`
    if (now !== this.seen && step?.step >= 0) this.el.querySelector('.steps > [data-on]')?.scrollIntoView({ block: 'nearest' })
    this.seen = now
  }

  // ---- the lists

  recording() {
    const { record } = this.studio
    return html`<div class="fd-scroll list"><div class="lead"><p>Press the parts on the map in the order things go through them. Each press after the first is a step.</p></div>
      <ol class="steps">${record.steps.map((step, i) => this.line(step, i, null))}</ol></div>`
  }

  all() {
    const { studio, find } = this
    const { readOnly } = studio
    const { flows } = studio.book
    return html`<div class="find"><fd-search placeholder="Find an address, a page, a command" .value=${find} @input=${({ detail }) => { this.find = detail.value; studio.draw() }} @change=${() => this.el.querySelector('.hit')?.click()}></fd-search></div>
      ${find.trim()
        ? this.hits()
        : html`<div class="fd-scroll list ways">
            <div class="lead"><p>How something goes through the project: an order, a login, a page that opens. Press one to follow it on the map.</p></div>
            ${studio.talks.rows()}
            ${flows.length || !readOnly
              ? html`<h3>Written<span class="fd-spacer"></span>${readOnly
                  ? nothing
                  : html`<button type="button" class="fd-tool" aria-label="Record a flow" data-tip="Record one: press its parts on the map" @click=${() => this.begin()}><fd-icon name="plus" size="15"></fd-icon></button>
                      <button type="button" class="fd-tool" aria-label="Have the Architect write one" data-tip="Have the Architect write one" @click=${() => studio.talk('Write a flow for the most important thing this project does, from where it begins to where it ends.')}><fd-icon name="sparkles" size="15"></fd-icon></button>`}</h3>`
              : nothing}
            ${flows.length
              ? html`<ul class="rows">${flows.map((flow) => this.row(flow, { icon: 'route', said: flow.about }))}</ul>`
              : readOnly
                ? nothing
                : html`<p class="fd-caption">None yet. Record one, or keep one of those below.</p>`}
            ${this.fromCode()}
          </div>`}`
  }
  row(flow, { icon, said }) {
    const { studio } = this
    return html`<li><button type="button" class="row" @click=${() => (flow.found ? studio.attempt(() => studio.openFound(flow)) : studio.pickStep(flow.id, -1))} @pointerenter=${() => studio.hint(flow)} @pointerleave=${() => studio.hint(null)}><span class="top"><fd-icon name=${icon} size="14"></fd-icon><b class=${faceOf(flow.door?.kind)} title=${flow.title}>${flow.door ? broken(flow.title) : flow.title}</b><small>${plural(flow.steps?.length ?? 0, 'step')}</small></span>${said ? html`<span class="said">${said}</span>` : nothing}</button></li>`
  }

  // fromCode are the ways the code tells of. They are worked out while somebody looks at the list, a few at a time.
  fromCode() {
    const { studio } = this
    const { found, atlas } = studio
    const doors = doorsOf(atlas)
    if (!doors.length) return html`<h3>Found in the code</h3><p class="fd-caption">No address, page or command was found in this project. Pick any function on the map and press Follow it.</p>`
    const here = () => studio.view.tab === 'flows' && studio.ways === found && !studio.step
    const how = { on: here, news: () => studio.draw() }
    if (found.short) studio.attempt(() => found.fill(atlas, how).then(() => studio.draw()))
    const { older } = studio
    const shown = older?.shown.length && (found.short || found.busy) ? older.shown : found.shown
    return html`<h3>Found in the code</h3>
      <ul class="rows">${shown.map((flow) => this.row(flow, { icon: DOOR_ICONS[flow.door.kind], said: passesWords(atlas, flow) }))}</ul>
      ${found.busy
        ? shown !== found.shown ? nothing : html`<p class="fd-caption looking" role="status"><fd-icon class="turning" name="loader" size="13"></fd-icon>Following the code</p>`
        : found.ended
          ? found.shown.length ? nothing : html`<p class="fd-caption">None of the ${plural(doors.length, 'address', 'addresses')}, pages and commands leads far. Pick any function on the map and press Follow it.</p>`
          : html`<button type="button" class="more" @click=${() => studio.attempt(() => { studio.older = null; const more = found.more(atlas, how); studio.draw(); return more.then(() => studio.draw()) })}>More</button>`}
      ${shown.length ? html`<p class="fd-caption">${number(doors.length)} ${doors.length === 1 ? 'place' : 'places'} where something comes in. The search finds each of them.</p>` : nothing}`
  }

  hits() {
    const { studio } = this
    const { atlas } = studio
    const query = this.find.trim().toLowerCase()
    const { flows } = studio.book
    const best = (all, text) => all.map((one) => ({ one, score: score(text(one), query) })).filter((hit) => hit.score > 11).sort((a, b) => b.score - a.score || text(a.one).length - text(b.one).length).map((hit) => hit.one)
    const [own, doors] = [best(flows, (flow) => flow.title), best(doorsOf(atlas), (door) => titleOfDoor(atlas, door))]
    if (!own.length && !doors.length) return html`<fd-empty heading="Nothing comes in by that name" description="A function can be followed too: find it under Parts, and press Follow it."></fd-empty>`
    return html`<div class="fd-scroll hits">
      ${own.map((flow) => html`<button type="button" class="hit" @click=${() => studio.pickStep(flow.id, -1)}><fd-icon name="route" size="14"></fd-icon><span>${flow.title}</span><small>${plural(flow.steps?.length ?? 0, 'step')}</small></button>`)}
      ${doors.slice(0, HITS).map((door) => html`<button type="button" class="hit" title=${`${titleOfDoor(atlas, door)}\n${door.path}:${door.line}`} ?data-on=${studio.trailing === door} @click=${() => studio.attempt(() => studio.trail(door))} @pointerenter=${() => studio.point(atlas.at(door.path))} @pointerleave=${() => studio.point(null)}><fd-icon name=${DOOR_ICONS[door.kind]} size="14"></fd-icon>${coded(door.kind, titleOfDoor(atlas, door))}<small>${baseOf(door.path)}</small></button>`)}
      ${doors.length > HITS ? html`<p class="fd-caption">These fit best. More letters find the other ${number(doors.length - HITS)}.</p>` : nothing}
    </div>`
  }

  // ---- one that was found

  way(flow) {
    const { studio } = this
    const { readOnly } = studio
    const { steps, left, door } = flow
    return html`<div class="fd-scroll list">
      <header class="about">
        <p class="fd-line named">${this.back()}<b class=${faceOf(door.kind)} title=${`${door.path}:${door.line}`}>${broken(flow.title)}</b>
          ${readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label="Keep it" data-tip="Keep it among the written ones, to name and change it" @click=${() => studio.attempt(() => this.keep(flow))}><fd-icon name="bookmark" size="15"></fd-icon></button>`}
          <button type="button" class="fd-tool" aria-label="More about this flow" aria-haspopup="menu" @click=${(event) => this.more(flow, event.currentTarget)}><fd-icon name="ellipsis" size="15"></fd-icon></button></p>
        ${this.keys(flow)}
      </header>
      <ol class="steps way">
        ${steps.map((one, i) => {
          const on = studio.step.step === i
          return html`<li ?data-on=${on} style=${`--far: ${Math.min(DEEP, one.far)}`}>
            ${this.stage(one, i, on)}
            ${on ? this.written(one) : nothing}
          </li>`
        })}
      </ol>
      ${flow.felt ? html`<p class="fd-caption pad">${steps.length > 1 ? 'So a change is felt here: from where one comes in, down to what changed.' : 'What changed is where one comes in.'}</p>` : steps.length > 1 ? nothing : html`<p class="fd-caption pad">It goes no further than this.</p>`}
      ${left ? html`<p class="fd-caption pad">${plural(left, 'smaller step')} left out.</p>` : nothing}
    </div>`
  }
  // stage is one function on the way: its name, its file, what it is for, and what it does to the data.
  stage(one, i, on) {
    const { studio } = this
    const { atlas } = studio
    const file = atlas.at(one.path) === null ? baseOf(one.path) : titleOf(atlas, atlas.at(one.path))
    // Of the first its name stands over the list already: then the file says more.
    const own = one.of && one.name.startsWith(`${one.of}.`) ? one.name.slice(one.of.length + 1) : one.name
    const name = i === 0 && one.name === studio.openFlow.title ? file : own
    // A method is found by its class. A file that is called as what is in it says nothing more.
    const home = own !== one.name ? one.of : baseOf(one.path).split('.')[0] === own || own.endsWith(baseOf(one.path)) ? '' : file
    const words = dataWords(one.data)
    const was = studio.wasOf(one.to)
    const systems = [...new Set([...one.data.flatMap(({ system }) => system ?? [])])]
    return html`<button type="button" class="step" aria-current=${on ? 'step' : nothing} title=${`${one.path}:${one.line}`} @click=${() => { this.stop(); this.go(i) }}>
      <i>${i + 1}</i>
      <span class="what"><b>${name}</b>${was ? html`<em data-was=${was}>${was}</em>` : nothing}${home && home !== name ? html`<small>${home}</small>` : nothing}</span>
      ${one.about ? html`<span class="says">${one.about}</span>` : nothing}
      ${one.via && !one.name.includes(one.via.text) ? html`<span class="does"><fd-icon name=${one.via.kind === 'http' ? 'globe' : 'send'} size="13"></fd-icon>${one.via.kind === 'http' ? 'asks' : 'sends'} ${one.via.text}</span>` : nothing}
      ${words ? html`<span class="does"><fd-icon name="database" size="13"></fd-icon>${words}</span>` : nothing}
      ${systems.length ? html`<span class="does"><fd-icon name="cloud" size="13"></fd-icon>${systems.join(', ')}</span>` : nothing}
    </button>`
  }
  // written is the line that leads to the step that is on, and the way to its code.
  written(one) {
    const { studio } = this
    const { path, line } = one.at
    return html`<div class="more-of">
      ${one.code ? html`<button type="button" class="call mono-code" title=${`${path}:${line}`} @click=${() => studio.peek({ path, line, call: true })}><span>${one.code}</span></button>` : nothing}
      <div class="keys">
        <button type="button" class="fd-key" data-size="small" @click=${() => studio.peek({ path: one.path, line: one.line })}><fd-icon name="file-code" size="14"></fd-icon>Read it</button>
        ${talkKey(studio, 'Explain it', `Explain step ${studio.step.step + 1} of what happens at ${studio.openFlow.title}: \`${one.name}\` in \`${one.path}:${one.line}\`, called from \`${path}:${line}\`.`)}
      </div>
    </div>`
  }
  async keep(flow) {
    const { studio } = this
    const { value } = await studio.forge.ui.prompt({ title: 'Keep this flow', text: 'It goes to the written ones, in the project’s map file. Its words and steps can be changed there.', label: 'Name', value: flow.title, confirm: 'Keep it' })
    if (!value?.trim()) return
    const { step } = studio.step
    const { flows } = studio.book
    const id = idFor(value, flows)
    await studio.say('Keep a flow', [[['flows', id], { id, ...keptOf(flow), title: value.trim() }]])
    await studio.pickStep(id, step)
  }

  // ---- one that was written

  back() {
    return html`<button type="button" class="fd-tool" aria-label="Back to the flows" data-tip="Back" @click=${() => this.leave()}><fd-icon name="arrow-left" size="15"></fd-icon></button>`
  }
  keys(flow) {
    const { step } = this.studio.step
    const steps = flow.steps ?? []
    return html`<div class="keys play" role="group" aria-label="Play the flow">
      <button type="button" class="fd-tool" aria-label="Step before" data-tip="Step before" data-keys="Shift N" ?disabled=${step < 0} @click=${() => { this.stop(); this.go(step - 1) }}><fd-icon name="chevron-left" size="16"></fd-icon></button>
      <button type="button" class="fd-key" data-size="small" ?disabled=${!steps.length} @click=${() => (this.timer ? this.stop(true) : this.play())}><fd-icon name=${this.timer ? 'pause' : 'play'} size="13"></fd-icon>${this.timer ? 'Pause' : 'Play'}</button>
      <button type="button" class="fd-tool" aria-label="Next step" data-tip="Next step" data-keys="N" ?disabled=${step >= steps.length - 1} @click=${() => { this.stop(); this.go(step + 1) }}><fd-icon name="chevron-right" size="16"></fd-icon></button>
      <span class="fd-caption">${!steps.length ? 'No steps yet' : step < 0 ? plural(steps.length, 'step') : `${step + 1} of ${steps.length}`}</span>
    </div>`
  }

  one(flow) {
    const { studio } = this
    const { readOnly } = studio
    const steps = flow.steps ?? []
    const say = (title, key, value) => studio.say(title, [[['flows', flow.id, key], value]])
    return html`<div class="fd-scroll list">
      <header class="about">
        <p class="fd-line">${this.back()}
          ${studio.fields.field({ of: `flow ${flow.id}`, label: 'The flow’s name', kind: 'fd-grow strong', text: flow.title, needed: true, readOnly, keep: (said) => say('Rename a flow', 'title', said) })}
          <button type="button" class="fd-tool" aria-label="More about this flow" aria-haspopup="menu" @click=${(event) => this.more(flow, event.currentTarget)}><fd-icon name="ellipsis" size="15"></fd-icon></button></p>
        ${studio.fields.field({ of: `about flow ${flow.id}`, label: 'What the flow is', rows: 1, hint: 'What goes through here, and when', text: flow.about ?? '', readOnly, keep: (said) => say('Describe a flow', 'about', said || undefined) })}
        ${this.keys(flow)}
      </header>
      <ol class="steps">${steps.map((one, i) => this.line(one, i, flow))}</ol>
      ${readOnly ? nothing : html`<div class="pad"><button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => this.begin(flow)}><fd-icon name="plus" size="13"></fd-icon>Add steps on the map</button></div>`}
    </div>`
  }

  line(one, i, flow) {
    const { studio } = this
    const { atlas, readOnly } = studio
    const name = (path) => {
      const said = nameOfRef(atlas, path)
      return said === null ? html`<em title="This part is no longer there">${path || 'outside'}</em>` : said
    }
    const on = flow && studio.step?.step === i
    // Of a function also its file: others may have the same name.
    const file = fileOf(one.to) === one.to ? '' : baseOf(fileOf(one.to))
    const where = linesOf(atlas, one)
    return html`<li ?data-on=${on}>
      <button type="button" class="step" aria-current=${on ? 'step' : nothing} ?disabled=${!flow} @click=${() => { this.stop(); this.go(i) }}><i>${i + 1}</i><span class="what">${one.from ? html`${name(one.from)} → ` : nothing}<b>${name(one.to)}</b>${file ? html`<small>${file}</small>` : nothing}</span>${!on && one.says ? html`<span class="says">${one.says}</span>` : nothing}</button>
      ${on
        ? html`<div class="more-of">
            ${studio.fields.field({ of: `step ${i} of ${flow.id}`, label: `What happens in step ${i + 1}`, rows: 1, hint: 'What happens here', text: one.says ?? '', readOnly, keep: (said) => this.write(flow, 'Describe a step', (list) => list.map((step, j) => (j === i ? { ...step, says: said } : step))) })}
            ${where.length ? html`<ul class="proof">${where.map(({ path, line }) => html`<li><button type="button" class="line" @click=${() => studio.peek({ path, line, call: true })}><span>${baseOf(path)}</span><i>${line ? `:${line}` : ''}</i></button></li>`)}</ul>` : nothing}
            ${readOnly ? nothing : html`<div class="keys">
              <button type="button" class="fd-tool" aria-label="Move the step up" data-tip="Earlier" ?disabled=${i === 0} @click=${() => this.move(flow, i, -1)}><fd-icon name="arrow-up" size="14"></fd-icon></button>
              <button type="button" class="fd-tool" aria-label="Move the step down" data-tip="Later" ?disabled=${i === flow.steps.length - 1} @click=${() => this.move(flow, i, 1)}><fd-icon name="arrow-down" size="14"></fd-icon></button>
              <button type="button" class="fd-tool" aria-label="Take the step out" data-tip="Take it out" @click=${() => this.steps(flow, 'Take a step out', (list) => list.filter((_, j) => j !== i))}><fd-icon name="trash" size="14"></fd-icon></button></div>`}
          </div>`
        : nothing}
    </li>`
  }

  write(flow, title, change) {
    return this.studio.say(title, [[['flows', flow.id, 'steps'], change(flow.steps ?? [])]])
  }
  steps(flow, title, change) {
    return this.studio.attempt(() => this.write(flow, title, change))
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
    const { readOnly } = studio
    const ask = flow.found
      ? `Tell me what happens at ${flow.title}, step by step. The map found this way in the code:\n${wayText(flow)}`
      : `Check the flow “${flow.title}” against the code, and mend what is wrong or missing.`
    studio.forge.menu(at, [
      { title: 'Save as Markdown', icon: 'download', run: () => studio.attempt(() => studio.save('flow')) },
      { title: flow.found ? 'Have the Architect tell it' : 'Ask the Architect about it', icon: 'sparkles', disabled: studio.mute, run: () => studio.talk(ask) },
      ...(flow.found || readOnly
        ? []
        : [null, { title: 'Delete the flow', icon: 'trash', danger: true, run: () => studio.attempt(async () => { studio.leaveFlow(); await studio.say('Delete a flow', [[['flows', flow.id], undefined]]) }) }]),
    ])
  }

  // ---- playing it

  go(step) {
    const flow = this.studio.openFlow
    if (!flow || step < -1 || step >= (flow.steps ?? []).length) return
    this.studio.pickStep(flow.id, step)
  }
  play() {
    const { studio } = this
    const { steps = [] } = studio.openFlow
    this.stop()
    this.go(studio.step.step >= steps.length - 1 ? 0 : studio.step.step + 1)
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
    this.studio.leaveFlow()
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
    if (!part || id === record.last) return undefined
    // One of those that stand together there is meant, not all of them: one looks closer.
    if (part.group) return this.studio.go(id)
    if (record.last !== null) record.steps.push({ from: record.last, to: id })
    record.last = id
    return this.studio.draw()
  }
  undo() {
    const { record } = this.studio
    if (!record) return // it was let go a moment ago
    const step = record.steps.pop()
    record.last = step ? step.from : null
    this.studio.draw()
  }
  async done() {
    const { studio } = this
    const { record, atlas } = studio
    if (!record) return undefined
    if (!record.steps.length) {
      studio.record = null
      return studio.draw()
    }
    const home = (id) => (atlas.get(id)?.kind === 'thing' ? id : atlas.homeOf(id))
    const steps = record.steps.map(({ from, to }) => ({ from: home(from), to: home(to) }))
    const flow = studio.book.flows.find((one) => one.id === record.flow)
    if (flow) {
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

// tale is what is told of the step that is on, as a line over the map: with it one can follow a flow without the list.
export function tale(studio, flows) {
  const flow = studio.openFlow
  const { step } = studio.step ?? {}
  const one = flow?.steps?.[step]
  if (!one) return nothing
  const last = step >= flow.steps.length - 1
  const words = flow.found ? stepWords(one) : (one.says ?? '')
  return html`<div class="strip tale" role="group" aria-label=${flow.title}>
    <button type="button" class="fd-tool" aria-label="Step before" data-tip="Step before" data-keys="Shift N" @click=${() => { flows.stop(); flows.go(step - 1) }}><fd-icon name="chevron-left" size="15"></fd-icon></button>
    <button type="button" class="fd-tool" aria-label=${flows.timer ? 'Pause' : 'Play'} data-tip=${flows.timer ? 'Pause' : 'Play'} data-keys="K" @click=${() => (flows.timer ? flows.stop(true) : flows.play())}><fd-icon name=${flows.timer ? 'pause' : 'play'} size="14"></fd-icon></button>
    <button type="button" class="fd-tool" aria-label="Next step" data-tip="Next step" data-keys="N" ?disabled=${last} @click=${() => { flows.stop(); flows.go(step + 1) }}><fd-icon name="chevron-right" size="15"></fd-icon></button>
    <p><small>${step + 1} of ${flow.steps.length}</small><b>${flow.found ? one.name : (nameOfRef(studio.atlas, one.to) ?? one.to)}</b>${words ? html`<span>${words}</span>` : nothing}</p>
    <button type="button" class="fd-tool" aria-label="Leave the flow" data-tip="Leave the flow" @click=${() => flows.leave()}><fd-icon name="x" size="14"></fd-icon></button>
  </div>`
}

// flowText writes a flow for a document.
export function flowText(studio, flow) {
  if (flow.found) return `## ${flow.title}\n\n${wayText(flow)}\n`
  const { atlas } = studio
  const name = (path) => nameOfRef(atlas, path) ?? (path || 'outside')
  return `## ${flow.title}\n\n${flow.about ? `${flow.about}\n\n` : ''}${(flow.steps ?? []).map((one, i) => `${i + 1}. ${one.from ? `${name(one.from)} → ` : ''}**${name(one.to)}**${one.says ? `: ${one.says}` : ''}${one.where ? ` (${one.where})` : ''}`).join('\n')}\n`
}
// wayText is a found one: each step with who calls it, and what it does.
export function wayText(flow) {
  const names = new Map(flow.steps.map(({ to, name }) => [to, name]))
  return keptOf(flow).steps.map(({ from, says, where }, i) => `${i + 1}. ${from ? `${names.get(from) ?? baseOf(fileOf(from))} → ` : ''}**${flow.steps[i].name}**${says ? `: ${says}` : ''} (${where})`).join('\n')
}
