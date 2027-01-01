// requirement.js: a requirement as a card: what it says, its scenarios, and what of both is new where a change is about it.
import { html, nothing } from '../~kit/html.js'
import { titleOf } from '../read/spec.js'
import { upper } from '../desk/words.js'
import { icon } from './bits.js'
import { changed, inline, marked, said } from './said.js'

const SIGNS = { new: ['plus', 'New'], other: ['pencil', 'Changed'], gone: ['minus', 'Goes'] }
const TONES = { added: 'new', removed: 'gone' }

// badge says what becomes of a requirement: New, Changed, Removed or Renamed.
export const badge = (delta) => html`<fd-badge data-tone=${TONES[delta.kind] ?? nothing}>${titleOf(delta)}</fd-badge>`

// stepsOf are the steps of a scenario. old are those that it had before, where its words are marked.
function steps({ steps: own, more }, old) {
  const was = (old?.steps ?? []).slice()
  const before = (step) => {
    const at = was.findIndex(({ word }) => word === step.word)
    return at < 0 ? null : was.splice(at, 1)[0]
  }
  return html`${more ? html`<div class="more">${old ? changed(old.more, more) : said(more)}</div>` : nothing}
    ${own.length ? html`<dl>${own.map((step) => {
      const from = old && before(step)
      return html`<dt>${upper(step.word)}</dt><dd>${!old ? inline(step.text) : from ? marked(from.text, step.text) : html`<ins>${inline(step.text)}</ins>`}</dd>`
    })}</dl>` : nothing}`
}

// scenario is a row of the card. how is what becomes of it: new, other, same or gone; '' where nobody asks.
const scenario = (one, { how = '', plain = false, aside = nothing } = {}) => {
  const [name, word] = (!plain && SIGNS[how]) || []
  return html`<li data-how=${plain ? '' : how}>
    <h4>${name ? html`<fd-icon name=${name} size="12" role="img" aria-label=${word}></fd-icon>` : nothing}<span>${inline(one.name)}</span></h4>
    <div class="steps-of">${one.empty ? html`<p class="fd-caption">It says nothing yet.</p>` : steps(one, !plain && how === 'other' && one.old ? one.old : null)}${aside}</div>
  </li>`
}

// fault is what OpenSpec would say against it, in a line.
export const fault = ({ level, says }) => html`<p class="fault" data-level=${level}>${icon(level === 'warning' ? 'info' : 'alert', 14)}<span>${says}.</span></p>`

// requirement is the card. delta is what a change does to it, with old and scenarios as against() has them; without one the
// requirement is as a spec has it. after shows it as it will read, with no mark in it.
export function requirement(one, { delta = null, old = null, scenarios = one.scenarios, after = false, faults = [], foot = nothing } = {}) {
  const goes = delta?.kind === 'removed'
  const text = goes ? (old?.text ?? '') : delta?.kind === 'renamed' ? (old?.text ?? '') : one.text
  const isOther = !after && delta?.kind === 'modified' && old
  return html`<section class="req" data-requirement=${one.name} data-goes=${goes || nothing} tabindex="-1" aria-label=${one.name}>
    <header><h3>${inline(one.name)}</h3>${delta && !after ? badge(delta) : nothing}</header>
    ${delta?.was && !after ? html`<p class="was">It was called “${delta.was}”.</p>` : nothing}
    ${faults.map(fault)}
    <div class="says">${isOther ? changed(old.text, text) : said(text)}</div>
    ${goes && one.text ? html`<div class="why-gone">${said(one.text)}</div>` : nothing}
    ${scenarios.length ? html`<ul class="cases">${scenarios.filter(({ how }) => !after || how !== 'gone').map((own) => scenario(own, { how: own.how, plain: after || !delta || goes }))}</ul>` : nothing}
    ${foot}
  </section>`
}
