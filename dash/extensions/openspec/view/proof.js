// proof.js: which test carries the name of which scenario: a table for each requirement of a change. Whether one of them
// passes is nothing that the page knows: the checks of the run say that for all of them together.
import { html, nothing } from '../~kit/html.js'
import { scenariosOf } from '../desk/work.js'
import { plural } from '../desk/words.js'
import { badge } from './requirement.js'
import { bare, link } from './bits.js'
import { inline } from './said.js'

// proofOf puts it together: {groups: [{spec, requirement, kind, rows: [{scenario, places}]}], all, have, lacking}.
export function proofOf(change, tests, specOf) {
  const groups = []
  for (const one of scenariosOf(change, specOf)) {
    const { spec, requirement, kind, scenario } = one
    const last = groups.at(-1)
    const row = { ...one, scenario, places: tests.get(scenario.name) ?? [] }
    if (last?.spec === spec && last.requirement === requirement) last.rows.push(row)
    else groups.push({ spec, requirement, kind, rows: [row] })
  }
  const rows = groups.flatMap((group) => group.rows)
  const lacking = rows.filter(({ places }) => !places.length)
  return { groups, all: rows.length, have: rows.length - lacking.length, lacking }
}

const placeOf = ({ path, line }) => `${path}:${line}`
function places(all) {
  const [first, ...more] = all
  return html`<span class="mono" title=${all.map(placeOf).join('\n')}>${placeOf(first)}</span>${more.length ? html`<span class="soft"> and ${plural(more.length, 'more', 'more')}</span>` : nothing}`
}

// proof is the tables. ask(rows) is there where somebody can ask for the tests that are lacking.
export const proof = ({ groups }, { ask = null } = {}) =>
  groups.map(({ spec, requirement, kind, rows }) => html`<section class="proof">
    <header><h3>${inline(requirement)}</h3>${badge({ kind, was: null })}<span class="mono">${spec}</span></header>
    <table aria-label=${requirement}>
      <thead><tr><th scope="col">Scenario</th><th scope="col">Test with its name</th></tr></thead>
      <tbody>${rows.map((row) => html`<tr><th scope="row">${inline(row.scenario.name)}</th><td>${row.places.length ? places(row.places) : html`<span class="lacks">${bare('hollow-amber')}No test has this name${ask ? link('Ask for one', () => ask([row])) : nothing}</span>`}</td></tr>`)}</tbody>
    </table>
  </section>`)
