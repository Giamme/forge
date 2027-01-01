// run.js: what a run makes of the change that it builds: which of the scenarios have a test with their name, and which of the
// tasks are ticked. Whether a test passes is nothing that the page knows: the run's own checks say it for all of them
// together, and stand beside it.
import { html, nothing } from '../~kit/html.js'
import { sizeOf } from '../desk/stands.js'
import { standOf } from '../desk/runs.js'
import { proofOf } from '../desk/work.js'
import { clip, dayOf, upper } from '../desk/words.js'
import { takesMore } from './app.js'
import { bare, key, trouble, wait } from './bits.js'
import { tasks } from './papers.js'
import { proof } from './proof.js'
import { empty } from './state.js'

// As the app's own lists say it.
const CHECKS = { PASS: ['green', 'Passed'], FAIL: ['red', 'Failed'], RUNNING: ['amber', 'Running'], INTERRUPTED: ['hollow-amber', 'Stopped'] }

const figure = (value, words) => html`<div class="figure"><b>${value}</b><span>${words}</span></div>`

// runPane is the tab on a run's page. key is that of the run, app what the app does for it (view/app.js).
export function runPane({ app, desk, key: id, readOnly }) {
  const { ready, missing, trouble: failed } = desk
  const again = () => key('Try again', () => desk.look(), { icon: 'refresh-cw', small: false })
  if (!ready) return failed ? empty('alert', 'The project could not be read', html`<p>${failed.message}</p>`, again()) : waiting()
  if (missing) return empty('scroll-text', 'This project has no specs', html`<p>OpenSpec keeps what a project does, and every change to it, as files beside the code. This one has no such folder.</p>`)
  const one = desk.ofRun(id)
  if (!one) return empty('scroll-text', 'The run is not there', html`<p>Forge lists no such run for this project.</p>`, again())
  const { run, name, change, old, trouble: unread } = one
  if (name === undefined) return waiting()
  if (!name) return empty('scroll-text', 'This run builds no change', html`<p>A run is about a change of OpenSpec when its goal names that, as “Build it” writes it.</p>`, desk.changes.size ? key('See the open changes', () => app.openPage({ show: 'changes' }), { icon: 'scroll-text', small: false }) : nothing)
  if (!change) return unread ? empty('alert', 'Its change could not be read', html`<p>${unread.message}</p>`, again()) : waiting()

  const { value: work, trouble: lost } = desk.work(change, { run })
  const now = work?.change ?? change
  if (change.gone && work && !now.papers.length) return empty('scroll-text', 'Its change is not here any more', html`<p>Neither openspec/ nor the branch of this run has one called</p><code>${name}</code>`)
  const all = work && proofOf(now, work.tests, desk.spec)
  // What is ticked in the archive is no news of this run.
  const ask = readOnly || old || !takesMore(run) ? null : (rows) => app.askForTests(now, rows, run)
  return html`<div class="of-run">
    <main id="reading" tabindex="0" aria-label="What the run does for its change">
      <header>
        ${all ? figures(now, all) : nothing}${checks(run)}
        ${change.gone ? nothing : key('Open the change', () => app.openPage({ change: name }), { icon: 'scroll-text', small: false, tip: clip(now.title, 80) })}
      </header>
      ${lost ? trouble(lost.message, { title: 'How far the work is could not be read', again: () => desk.look() }) : nothing}
      ${all ? proof(all, { ask }) : lost ? nothing : wait()}
      ${all && !all.all ? html`<p class="fd-caption">${upper(sizeOf(now)) || 'It changes no requirement'}. No scenario of it wants a test.</p>` : nothing}
      ${all?.lacking.length > 1 && ask ? html`<div class="keys">${key(`Ask for the ${all.lacking.length} that are lacking`, () => ask(all.lacking), { icon: 'hammer', tip: 'Opens New run with the goal written' })}</div>` : nothing}
      <p class="fd-caption">${footOf(run, old, change)}</p>
    </main>
    ${now.count.all ? html`<aside tabindex="0" aria-label="Its tasks"><h2>Its tasks</h2>${tasks(now.tasks, { small: true })}</aside>` : nothing}
  </div>`
}

const waiting = () => html`<div class="void">${wait([34, 60, 48], 'Reading the change')}</div>`

const figures = ({ count }, { all, have }) => html`
  ${all ? figure(`${have} of ${all}`, all === 1 ? 'scenario with a test' : 'scenarios with a test') : nothing}
  ${count.all ? figure(`${count.done} of ${count.all}`, count.all === 1 ? 'task ticked' : 'tasks ticked') : nothing}`

function checks(run) {
  const [state, word] = CHECKS[run.verification_status] ?? []
  return word ? figure(html`${bare(state)}${word}`, 'the run’s own checks') : nothing
}

// footOf says what becomes of the specs.
function footOf(run, old, change) {
  const { landed } = run
  const into = landed?.branch ?? run.repo_branch ?? 'your branch'
  const day = old && dayOf(old.at)
  if (old) return `The change was archived ${/^(?:today|yesterday)$/.test(day) ? day : `on ${day}`}. What it says is in the specs.`
  if (change.gone) return 'This is how the change stood on the branch of the run. It is not in openspec/ any more.'
  if (landed) return `The work is in ${into}${landed.remote ? ' on the server' : ''}. The specs stay as they are until the change is archived.`
  if (standOf(run) === 'running') return 'The run is at work, so what is lacking may still come. The specs stay as they are until the change is archived.'
  return `The specs stay as they are for now. Once this run is in ${into}, archiving the change writes them.`
}
