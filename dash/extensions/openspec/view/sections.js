// sections.js: the parts in the app's own pages: on a run, how far the change is that it builds, and on a project, its open
// changes. Each leads to where there is more of it.
import { html, nothing, repeat } from '../~kit/html.js'
import { GROUPS, standOf as changeStands } from '../desk/stands.js'
import { standOf } from '../desk/runs.js'
import { proofOf } from '../desk/work.js'
import { plural } from '../desk/words.js'
import { bare, blocks, icon, key, trouble, wait } from './bits.js'
import { ranked } from './list.js'

const MOST = 6 // changes of a project that show

const reading = (words) => wait([62, 84, 48], words)
const failed = (desk) => trouble(desk.trouble.message, { again: () => desk.look() })

// aboutRun is the section of a run's panel. key is that of the run.
export function aboutRun({ app, desk, key: id }) {
  if (!desk.ready) return desk.trouble ? failed(desk) : reading('Reading the change')
  const one = desk.ofRun(id)
  if (!one || one.name === '') return nothing // the app shows no section for it once it asked (background.js)
  const { run, name, change, old } = one
  if (!change) return reading('Reading the change')
  const { value: work } = desk.work(change, { run })
  const now = work?.change ?? change
  const all = work && proofOf(now, work.tests, desk.spec)
  const stand = old ? { lamp: 'green', word: 'Archived' } : change.gone ? { lamp: 'off', word: 'Not here any more' } : changeStands(change, { runs: [run], branch: desk.tree?.branch ?? null, faults: desk.faults(change) })
  return html`<article class="about">
    <header><button type="button" class="words" data-tip="Open the change" @click=${() => app.openPage({ change: name })}>${icon('scroll-text', 14)}<b>${now.title}</b></button><span>${bare(stand.lamp)}${stand.word}</span></header>
    ${!work ? reading('Looking for its tests') : html`
      ${all.all ? html`<p>${bare(all.lacking.length ? 'hollow-amber' : 'green')}${all.have} of ${plural(all.all, 'scenario')} ${all.have === 1 ? 'has' : 'have'} a test</p>` : nothing}
      ${now.count.all ? html`<p>${blocks(now.count, standOf(run) === 'running')}${now.count.done} of ${plural(now.count.all, 'task')} ticked</p>` : nothing}`}
    <footer>${key('See which', () => app.openTab(run), { icon: 'list-checks', tip: 'Opens the tab OpenSpec of this run' })}</footer>
  </article>`
}

// ofProject is the section of a project's page.
export function ofProject({ app, desk }) {
  if (!desk.ready) return desk.trouble ? failed(desk) : reading('Reading the changes')
  if (desk.missing) return nothing
  const { changes, specs, past } = desk
  const order = GROUPS.map(([id]) => id)
  const all = ranked([...changes.values()].map((change) => ({ change, stand: desk.stand(change) }))).sort((a, b) => order.indexOf(a.stand.group) - order.indexOf(b.stand.group))
  return html`<article class="about">
    ${all.length ? html`<ul>${repeat(all.slice(0, MOST), ({ change }) => change.name, ({ change, stand }) => html`<li><button type="button" class="change-row" @click=${() => app.openPage({ change: change.name })}>${bare(stand.lamp)}<b title=${change.name}>${change.title}</b><span>${stand.word}${stand.next && stand.word !== 'Being written' ? `, ${stand.next}` : ''}</span></button></li>`)}</ul>` : html`<p>No change is open.</p>`}
    <footer>${key(all.length > MOST ? `See all ${all.length}` : 'Open OpenSpec', () => app.openPage({ show: 'changes' }), { icon: 'scroll-text' })}<span class="fd-spacer"></span><small>${plural(specs.size, 'spec')}${past.length ? `, ${past.length.toLocaleString('en')} archived` : ''}</small></footer>
  </article>`
}
