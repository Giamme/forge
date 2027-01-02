// specs.js: what the project says it is to do, by its OpenSpec folder, beside the code that does it: the change proposals
// that are open, then every capability with its requirements, and of each what answers to it and which test proves it.
import { html, nothing, render } from '../~kit/html.js'
import { score } from '../map/find.js'
import { requirementsAt, standing } from '../map/specs.js'
import { baseOf } from '../read/resolve.js'
import { today } from './story.js'
import { number, plural, talkKey } from './words.js'

const HITS = 60 // that a search shows
const FEW = 8

// plainOf is a paragraph of a paper as one reads it, without its marks.
const plainOf = (text) => text.replace(/\*\*|__/g, '').replace(/\[([^\]]+)\]\([^)]*\)/g, '$1').trim()
const nameOfOne = ({ name }) => plainOf(name)

// iconOf says at a glance how far a requirement is answered: a test proves it, there is code for it, or nobody knows.
const iconOf = ({ code, tests }) => (tests.length ? ['circle-check', 'A test names it'] : code.length ? ['circle-dot', 'Joined with code, and no test names it'] : ['circle-dashed', 'Not joined with any code yet'])
// boxes are the tasks of a proposal in a few words.
const boxes = ({ tasks }) => (tasks.length ? `${tasks.filter(({ done }) => done).length} of ${plural(tasks.length, 'task')}` : '')

export class Specs {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.fresh()
  }
  fresh() {
    this.find = ''
    this.wide = new Set()
  }

  draw() {
    const { studio } = this
    if (!studio.atlas) return render(nothing, this.el)
    if (studio.film.on) return render(today(studio, 'specs', 'The specs'), this.el)
    const { specced } = studio
    if (!specced) return render(html`<p class="fd-caption pad">${specced === null ? 'This version specifies nothing.' : 'Reading the specs.'}</p>`, this.el)
    const { specs, joined } = specced
    const all = specs.caps.flatMap(({ requirements }) => requirements)
    render(
      html`<div class="find"><fd-search placeholder="Find a requirement or a scenario" .value=${this.find} @input=${({ detail }) => { this.find = detail.value; studio.draw() }}></fd-search></div>
        ${this.find.trim() ? this.hits(all, joined) : html`<div class="fd-scroll list specs">
          <div class="lead"><p>${this.lead(all, joined)}</p></div>
          ${specs.changes.length ? html`<h3>Proposed</h3><ul class="rows">${specs.changes.map((change) => this.change(change))}</ul>` : nothing}
          ${specs.caps.map((cap) => this.cap(cap, joined))}
          ${specs.past.length ? html`<p class="fd-caption pad" title=${specs.past.slice(0, 40).join('\n')}>${plural(specs.past.length, 'proposal')} ${specs.past.length === 1 ? 'was' : 'were'} carried out and put away.</p>` : nothing}
        </div>`}`,
      this.el,
    )
    // One that was opened from elsewhere comes in sight.
    if (studio.requirement !== this.seen) this.el.querySelector('.item[data-on]')?.scrollIntoView({ block: 'nearest' })
    this.seen = studio.requirement
    return undefined
  }
  lead(all, joined) {
    const known = all.map((one) => standing(joined, one))
    const [coded, tested] = [known.filter(({ code, tests }) => code.length || tests.length).length, known.filter(({ tests }) => tests.length).length]
    return `${plural(all.length, 'requirement')}: ${number(coded)} joined with code, ${number(tested)} named by a test. Beside each group stands how many of it a test names.`
  }

  cap({ id, purpose, requirements }, joined) {
    const { studio } = this
    const tested = requirements.filter((one) => standing(joined, one).tests.length).length
    const open = this.wide.has(id) || requirements.some((one) => one.id === studio.requirement)
    return html`<details class="fd-section" ?open=${open} @toggle=${({ currentTarget }) => { currentTarget.open ? this.wide.add(id) : this.wide.delete(id) }}>
      <summary title=${plainOf(purpose)}>${id}<span class="fd-spacer"></span><small title=${`${tested} named by a test`}>${tested}/${requirements.length}</small></summary>
      <ul class="rows">${requirements.map((one) => this.row(one, joined))}</ul>
    </details>`
  }

  row(one, joined) {
    const { studio } = this
    const on = studio.requirement === one.id
    const stands = standing(joined, one)
    const [icon, tip] = iconOf(stands)
    return html`<li class="item" ?data-on=${on}>
      <button type="button" class="row say" data-was=${stands.tests.length ? 'proved' : stands.code.length ? '' : 'bare'} aria-expanded=${on} @click=${() => studio.pickRequirement(on ? null : one.id, { show: !on })}><fd-icon name=${icon} size="15" title=${tip}></fd-icon><span>${nameOfOne(one)}</span></button>
      ${on ? this.more(one, joined, stands) : nothing}
    </li>`
  }
  more(one, joined, { code, tests }) {
    const { studio } = this
    const files = [...new Map([...code, ...tests].map((ref) => [`${ref.path} ${ref.line}`, ref])).values()]
    return html`<div class="more-of">
      <p>${plainOf(one.text.split(/\n\s*\n/)[0])}</p>
      ${one.scenarios.length ? html`<details class="scenarios"><summary>${plural(one.scenarios.length, 'scenario')}</summary><ul class="proof">${one.scenarios.map((own) => {
        const [proof] = joined.proved.get(own.code) ?? []
        return html`<li><button type="button" class="line words" title=${plainOf(own.text)} @click=${() => studio.peek({ path: one.path, line: own.line })}>${own.name}</button>${own.code ? html`<small>${proof ? html`<button type="button" class="times" title=${`${proof.path}:${proof.line}`} @click=${() => studio.peek(proof)}>${own.code}</button>` : own.code}</small>` : nothing}</li>`
      })}</ul></details>` : nothing}
      ${files.length ? this.files(`files ${one.id}`, files) : html`<p class="fd-caption">Nothing joins it with code yet: no index of the project, no scenario named in a file, and nobody said it on the map.</p>`}
      <div class="keys">
        <button type="button" class="fd-key" data-size="small" @click=${() => studio.peek({ path: one.path, line: one.line })}><fd-icon name="book-open" size="14"></fd-icon>Read it</button>
        ${files.length ? talkKey(studio, 'Does it hold?', `Read the requirement “${one.id}” (${one.path}:${one.line}) and the code that answers to it. Does the code do what each scenario says? Name what is missing, with its lines.`) : talkKey(studio, 'Find its code', `Find the code and the tests that answer to the requirement “${one.id}” (${one.path}:${one.line}), and join them with link_spec.`)}
      </div></div>`
  }
  files(name, all) {
    const { studio } = this
    const shown = this.wide.has(name) ? all : all.slice(0, FEW)
    return html`<ul class="proof">${shown.map(({ path, line, ref }) => html`<li><button type="button" class="line" title=${ref ?? path} @click=${() => studio.peek({ path, ...(line && { line }) })}>${baseOf(path)}${ref?.includes('#') ? html`<i>#${ref.slice(ref.indexOf('#') + 1)}</i>` : nothing}</button>${line ? html`<small>:${line}</small>` : nothing}</li>`)}</ul>
      ${all.length > shown.length ? html`<button type="button" class="more" @click=${() => { this.wide.add(name); studio.draw() }}>${all.length - shown.length} more</button>` : nothing}`
  }

  // change is a proposal that is open: why, what of the specs it changes, its tasks and the code it speaks of.
  change(change) {
    const { studio } = this
    const id = `change ${change.id}`
    const on = studio.requirement === id
    return html`<li class="item" ?data-on=${on}>
      <button type="button" class="row say" aria-expanded=${on} @click=${() => studio.pickRequirement(on ? null : id, { show: !on })}><fd-icon name="notebook-pen" size="15"></fd-icon><span>${change.title}${boxes(change) ? html`<small> ${boxes(change)}</small>` : nothing}</span></button>
      ${on ? html`<div class="more-of">
        ${change.why ? html`<p>${plainOf(change.why.split(/\n\s*\n/)[0])}</p>` : nothing}
        ${change.deltas.length ? html`<ul class="proof">${change.deltas.map((one) => html`<li><button type="button" class="line words" @click=${() => studio.peek({ path: one.path, line: one.line })}>${nameOfOne(one)}</button><small>${one.delta}</small></li>`)}</ul>` : nothing}
        ${change.tasks.some(({ done }) => !done) ? html`<p class="fd-caption">Next: ${plainOf(change.tasks.find(({ done }) => !done).text)}</p>` : nothing}
        ${studio.openRequirement?.at.length ? this.files(`files ${id}`, studio.openRequirement.at) : nothing}
        <div class="keys">
          <button type="button" class="fd-key" data-size="small" @click=${() => studio.peek({ path: change.papers.find((path) => path.endsWith('/proposal.md')) ?? change.papers[0] })}><fd-icon name="book-open" size="14"></fd-icon>Read it</button>
          ${talkKey(studio, 'Show it on the map', `Read the change proposal ${change.path} and present it on the map with present: which parts it adds, changes and removes as a plan, and the questions that are still open.`)}
        </div></div>` : nothing}
    </li>`
  }

  hits(all, joined) {
    const query = this.find.trim().toLowerCase()
    const best = all
      .map((one) => ({ one, score: Math.max(score(one.name, query), ...one.scenarios.map(({ name, code }) => Math.max(score(name, query) - 1, code.toLowerCase().startsWith(query) ? 100 : 0))) }))
      .filter((hit) => hit.score > 11)
      .sort((a, b) => b.score - a.score)
      .slice(0, HITS)
    return best.length ? html`<div class="fd-scroll list specs"><ul class="rows">${best.map(({ one }) => this.row(one, joined))}</ul></div>` : html`<fd-empty heading="Nothing is specified by that name"></fd-empty>`
  }
}

// ---- in the pane on the right

// openKey is a requirement as a key that opens it under Specs.
const openKey = (studio, one, note = '') => html`<li><button type="button" class="line words" title=${one.id} @click=${() => { studio.tab?.('specs'); studio.pickRequirement(one.id) }}>${nameOfOne(one)}</button>${note ? html`<small>${note}</small>` : nothing}</li>`

// specified lists what a part is to do.
export function specified(pane, id) {
  const { studio } = pane
  const { specced, atlas } = studio
  if (!specced || studio.film.on) return nothing
  const all = requirementsAt(atlas, specced.joined, id)
  if (!all.length) return nothing
  return pane.section('Is to do', html`<ul class="proof">${pane.some(`specs ${id}`, all, (one) => openKey(studio, one, standing(specced.joined, one).tests.length ? '' : 'no test'), 6)}</ul>`, { count: all.length })
}

// specsChanged says what a comparison does to what is specified, what of a proposal it carries out, and which requirements
// may no longer hold: their code changed, and not a word of them did.
export function specsChanged(pane) {
  const { studio } = pane
  const { specs } = studio.compare
  if (!specs) return nothing
  const { added, changed, gone, silent, proposals } = specs
  const rows = [...added.map((one) => [one, 'new']), ...changed.map((one) => [one, 'changed']), ...gone.map((one) => [one, 'gone'])]
  const paths = (name, all) => html`<ul class="proof">${pane.some(name, all, (path) => html`<li><button type="button" class="line" title=${path} @click=${() => studio.peek({ path })}>${path}</button></li>`, 5)}</ul>`
  return html`
    ${proposals.map(({ change, both, missing, extra, tasks }) => pane.section(
      `Proposed: ${change.title}`,
      html`<p class="fd-caption">${tasks.all ? `${tasks.done} of ${plural(tasks.all, 'task')} ticked. ` : ''}${both.length ? `It names ${plural(both.length + missing.length, 'place')} in the code, and ${both.length} changed.` : 'Nothing it names was changed yet.'}</p>
        ${missing.length && both.length ? html`<p class="fd-caption">Named, and not changed:</p>${paths(`missing ${change.id}`, missing)}` : nothing}
        ${extra.length && both.length ? html`<p class="fd-caption">Changed, and not named:</p>${paths(`extra ${change.id}`, extra)}` : nothing}`,
    ))}
    ${rows.length ? pane.section('Specified anew', html`<ul class="proof">${pane.some('specs anew', rows, ([one, was]) => openKey(studio, one, was), 6)}</ul>`, { count: rows.length }) : nothing}
    ${silent.length ? pane.section('Does it still hold?', html`<p class="fd-caption">The code of these changed, and not a word of them did.</p><ul class="proof">${pane.some('specs silent', silent, ({ one, files }) => openKey(studio, one, plural(files.length, 'file')), 6)}</ul>`, { count: silent.length }) : nothing}`
}
