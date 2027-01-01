// side.js: what stands beside a change, a spec or a change of the archive: its run, who else touches the same, which files
// of the code it is about, what OpenSpec says of it, and whether its own files are committed.
import { html, nothing } from '../~kit/html.js'
import { ago, dayOf, lasted, plural, upper } from '../desk/words.js'
import { inOf, standOf, workedOf } from '../desk/runs.js'
import { isRefused } from '../read/check.js'
import { bare, icon, lamp, link } from './bits.js'
import { fact } from './head.js'

const MOST = 8 // files of the code that show

const line = (mark, words, after = nothing) => html`<div class="line">${mark}<span>${words}</span>${after}</div>`

// ---- its run

const STATES = {
  running: ['amber', 'At work'],
  planned: ['hollow-red', 'Its plan waits for you'],
  'needs-you': ['hollow-red', 'It asks you something'],
  failed: ['red', 'It failed'],
  stopped: ['hollow-amber', 'It stopped'],
  finished: ['green', 'It is finished'],
}
function wordsOf(run) {
  const { landed } = run
  if (!landed) return STATES[standOf(run)]
  const into = landed.branch ?? 'your branch'
  return ['green', `In ${into}${landed.remote ? ' on the server' : ''}${landed.at ? `, ${ago(landed.at * 1000)}` : ''}`]
}

export function itsRun(page, runs, run = runs[0]) {
  if (!run) return nothing
  const [state, words] = wordsOf(run)
  const took = workedOf(run)
  // While it works on several, those that are done say how far it is: the ticks come with its last one (desk/goal.js).
  const tasks = run.task_count > 1 && standOf(run) === 'running' ? `${inOf(run)} of ${run.task_count} tasks done` : run.task_count && plural(run.task_count, 'task')
  const size = [tasks, took && lasted(took)].filter(Boolean).join(', ')
  const others = runs.filter((one) => one !== run)
  return fact(others.length ? 'Its runs' : 'Its run', html`${line(bare(state), link(words, () => page.openRun(run), { tip: 'Open the run' }))}
    ${size ? html`<p>${upper(size)}</p>` : nothing}
    ${others.slice(0, 3).map((one) => line(bare(wordsOf(one)[0]), link(`${wordsOf(one)[1]}`, () => page.openRun(one), { tip: 'Open this earlier run' }), html`<small>${one.created ? dayOf(one.created * 1000) : ''}</small>`))}
    ${others.length > 3 ? html`<p>And ${plural(others.length - 3, 'earlier one')}.</p>` : nothing}`)
}

// ---- who else touches the same

export function alsoOn(page, change) {
  const { desk } = page
  const all = desk.sharedBy(change)
  if (!all.length) return nothing
  const names = [...new Set(all.flatMap(({ requirements }) => requirements.map(({ name }) => name)))]
  return fact(names.length === 1 ? `Also changes ${names[0]}` : `Also change ${plural(names.length, 'requirement')} of it`, html`${all.map(({ change: other, requirements }) =>
      line(lamp(desk.stand(other)), link(other.title, () => page.open({ kind: 'change', name: other.name }, { requirement: requirements[0].name, list: false }), { tip: names.length > 1 ? requirements.map(({ name }) => name).join(', ') : undefined })))}
    <p>${all.length === 1 ? 'Whichever of the two is archived second' : 'Whichever is archived later'} has to be read again.</p>`)
}

// ---- the code it speaks of

export function inTheCode(page, { places }) {
  if (!places.length) return nothing
  const there = page.desk.tree?.commit ? page.desk.there(places) : null
  const known = places.filter((path) => there?.has(path))
  return fact('In the code', html`${places.slice(0, MOST).map((path) => html`<div class="line"><span class="mono" title=${path}>${path}</span>${there && !there.has(path) ? html`<small>not there yet</small>` : nothing}</div>`)}
    ${places.length > MOST ? html`<p>And ${plural(places.length - MOST, 'more file')}.</p>` : nothing}
    ${page.hasMap && known.length ? html`<div class="line">${icon('waypoints', 14)}<span>${link('See it on the map', () => page.openMap({ parts: known }))}</span></div>` : nothing}`)
}

// ---- what OpenSpec says of it

export function checked(page, change) {
  const { desk } = page
  const { command } = desk
  const faults = desk.faults(change)
  const wrong = faults.filter(isRefused).length
  const hints = faults.length - wrong
  const said = command.of(change.name, desk.stampOf(change))
  const body = wrong
    ? line(bare('hollow-amber'), `${plural(wrong, 'thing')} to mend`)
    : said?.waits
      ? line(bare('off'), 'OpenSpec looks at it')
      : said?.faults
        ? line(bare('green'), 'OpenSpec finds nothing wrong')
        : line(bare('off'), 'Nothing is wrong by its rules')
  return fact('Checked', html`${body}
    ${hints ? html`<p>${plural(hints, 'hint')}, which ${hints === 1 ? 'does' : 'do'} not hold it up.</p>` : nothing}
    ${command.missing ? html`<p>The openspec command is not on this computer. ${page.readOnly ? nothing : link('Install it', () => page.install(), { tip: 'Types the line in a terminal' })}</p>` : said?.trouble ? html`<p>OpenSpec could not say: ${said.trouble}</p>` : nothing}`)
}

// ---- its files

// itsFiles says where they lie, and whether somebody committed them. left are those that nobody did, and commit() types the
// line for it.
export function itsFiles(page, title, path, left, commit) {
  const { tree } = page.desk
  return fact(title, html`<div class="line">${link(path, () => page.copy(`openspec/${path}`), { mono: true, tip: 'Copy its path' })}</div>
    ${!tree ? line(bare('off'), 'No git repository') : left.length ? line(bare('hollow-amber'), 'Not committed yet', page.readOnly ? nothing : html`<small>${link('Commit', commit, { tip: 'Types the line in a terminal' })}</small>`) : line(bare('green'), 'Committed')}`)
}
