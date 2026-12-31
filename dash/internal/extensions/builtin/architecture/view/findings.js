// findings.js: what is worth mending in the project's architecture: each finding with where it is, why it matters and
// what would mend it. One can be accepted with a word on why, and is not said again.
import { html, nothing, render } from '../~kit/html.js'
import { wordsOf } from '../map/compare.js'
import { KIND_TITLES, LEVEL_TITLES, acceptedOf } from '../map/health.js'
import { today } from './story.js'
import { evidence, mendKey, number, plural, sentence, talkKey } from './words.js'

const ICONS = { rule: 'shield-alert', gap: 'unplug', cycle: 'refresh-cw', door: 'door-open', together: 'link', hub: 'orbit', long: 'file-text', alone: 'circle-dashed', unlisted: 'package', apart: 'git-fork', lost: 'unlink', layer: 'layers', stale: 'eraser' }
const FEW = 6 // of one kind are shown at once

export class Findings {
  constructor(studio, el) {
    this.studio = studio
    this.el = el
    this.wide = new Set() // the kinds all of which show
  }
  fresh() {
    this.wide = new Set()
  }

  draw() {
    const { studio } = this
    if (!studio.atlas) return render(nothing, this.el)
    if (studio.film.on) return render(today(studio, 'health', 'The findings'), this.el)
    if (studio.compare) {
      return render(html`<div class="fd-scroll list"><fd-empty heading="Two versions are compared" description="The findings are those of one version. What the comparison brings or mends stands among the changes."></fd-empty><div class="keys middle"><button type="button" class="fd-key" data-size="small" @click=${() => studio.leaveCompare()}>Leave the comparison</button></div></div>`, this.el)
    }
    if (studio.early) return render(html`<p class="fd-caption pad">Reading the project.</p>`, this.el)
    const all = studio.findings
    const accepted = acceptedOf(studio.atlas, studio.history)
    const { files, unread } = studio.atlas.root
    render(
      html`<div class="fd-scroll list" @keydown=${(event) => this.down(event)}>
        <div class="lead"><p>${all.length ? `${plural(all.length, 'finding')}. Each is a hint: look, mend it, or accept it.` : 'Nothing to mend was found.'}</p>${studio.system ? html`<p class="fd-caption">Only what lies between the repositories. What is worth mending in one of them, its own map tells.</p>` : nothing}${unread ? html`<p class="fd-caption">Found in the ${number(files - unread)} files that are read, of ${number(files)}.</p>` : nothing}</div>
        ${Object.entries(LEVEL_TITLES).map(([level, title]) => {
          const own = all.filter((one) => one.level === level)
          if (!own.length) return nothing
          const kinds = [...new Set(own.map((one) => one.kind))]
          return html`<section><h3>${title}</h3>
            <ul class="rows">${kinds.map((kind) => {
              const some = own.filter((one) => one.kind === kind)
              const name = `${level} ${kind}`
              const shown = this.wide.has(name) ? some : some.slice(0, FEW)
              const open = some.findIndex((one) => one.id === studio.finding)
              if (open >= FEW && !shown.includes(some[open])) shown.push(some[open])
              return html`${shown.map((one) => this.finding(one))}
                ${some.length > shown.length ? html`<li><button type="button" class="more" @click=${() => { this.wide.add(name); studio.draw() }}>${some.length - shown.length} more: ${KIND_TITLES[kind].toLowerCase()}</button></li>` : nothing}`
            })}</ul></section>`
        })}
        ${studio.history ? nothing : html`<p class="fd-caption pad">What changes together is still being counted.</p>`}
        ${accepted.length
          ? html`<details class="fd-section"><summary>Accepted<span class="fd-spacer"></span><fd-badge>${accepted.length}</fd-badge></summary>
              <ul class="accepted">${accepted.map((one) => this.accepted(one))}</ul></details>`
          : nothing}
      </div>`,
      this.el,
    )
    return undefined
  }

  finding(one) {
    const { studio } = this
    const on = studio.finding === one.id
    return html`<li class="item" ?data-on=${on}>
      <button type="button" class="row say" data-was=${one.level === 'high' ? 'bad' : one.level} aria-expanded=${on} @click=${() => studio.pickFinding(on ? null : one.id, { show: !on })}>
        <fd-icon name=${ICONS[one.kind]} size="15"></fd-icon><span>${sentence(studio, one.say)}</span>
      </button>
      ${on ? html`<div class="more-of">
        <p>${one.why}</p>
        <p>${typeof one.mend === 'string' ? one.mend : sentence(studio, one.mend, { keys: true })}</p>
        ${evidence(studio, one.at)}
        <div class="keys">
          ${mendKey(studio, 'Mend it with a run', wordsOf(studio.atlas, one.say), one, { variant: '' })}
          ${talkKey(studio, 'Ask', `How would you mend this? “${wordsOf(studio.atlas, one.say)}”`)}
          ${studio.readOnly ? nothing : html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" @click=${() => studio.attempt(() => this.accept(one))}>Accept</button>`}
        </div></div>` : nothing}
    </li>`
  }

  // accepted is a finding that is not said again, with the reason. One that is no longer there can go for good.
  accepted({ id, why, one }) {
    const { studio } = this
    const [name, tip] = one ? [wordsOf(studio.atlas, one.say), 'Say it again'] : [id, 'It is no longer there: drop it']
    return html`<li><span>${one ? sentence(studio, one.say) : id}<small>${why || 'No reason given'}</small></span>
      ${studio.readOnly ? nothing : html`<button type="button" class="fd-tool" aria-label=${`${tip}: ${name}`} data-tip=${tip} @click=${() => studio.attempt(() => studio.say(one ? 'Say a finding again' : 'Drop an accepted finding', [[['accepted', id], undefined]]))}><fd-icon name=${one ? 'undo' : 'x'} size="13"></fd-icon></button>`}</li>`
  }

  async accept(one) {
    const { studio } = this
    const { value } = await studio.forge.ui.prompt({ title: 'Accept this finding', text: `“${wordsOf(studio.atlas, one.say)}” is not said again. The reason is kept with the map, for the others.`, label: 'Why it is fine', confirm: 'Accept' })
    if (value === null) return
    studio.finding = null
    await studio.say('Accept a finding', [[['accepted', one.id], value.trim()]])
  }

  down(event) {
    const step = { ArrowDown: 1, ArrowUp: -1 }[event.key]
    if (!step || !event.target.classList.contains('row')) return
    const keys = [...this.el.querySelectorAll('.row')]
    const next = keys[keys.indexOf(event.target) + step]
    if (!next) return
    event.preventDefault()
    next.focus()
  }
}
