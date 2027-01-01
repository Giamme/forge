// change.js: an open change as somebody reads it: where it stands, what becomes of which requirement, its papers, its tasks,
// and which test carries the name of which scenario.
import { html, live, nothing } from '../~kit/html.js'
import { against } from '../read/against.js'
import { deltasOf } from '../read/change.js'
import { stepsOf } from '../desk/stands.js'
import { proofOf } from '../desk/work.js'
import { plural, saysOf } from '../desk/words.js'
import { takesMore } from './app.js'
import { willWrite } from './archiving.js'
import { key, link, pill, tool, trouble, wait, when } from './bits.js'
import { headRow, more, reading, tabs } from './head.js'
import { calledPaper, paper, papersOf, tasks } from './papers.js'
import { proof } from './proof.js'
import { fault, requirement } from './requirement.js'
import { blocksOf, said } from './said.js'
import { alsoOn, checked, inTheCode, itsFiles, itsRun } from './side.js'
import { asksIn, atWork } from './writer.js'

// keyed draws what mainKey (page.js) says.
const keyed = ({ title, icon: name, press, main, tip, disabled }) => key(title, press, { icon: name, variant: main ? 'primary' : undefined, tip, disabled, small: false, id: 'main-key' })

// back are the keys that take back what was written in it, and do that again. Their tips say what it was, and by whom.
function back(page) {
  const { undoes, redoes, readOnly } = page
  const says = (what, { title, by }) => `${what}: ${title}${by && by !== 'You' ? `, by ${by}` : ''}`
  if (readOnly || (!undoes && !redoes)) return nothing
  return html`${tool('undo', undoes ? says('Undo', undoes) : 'Undo', () => page.turnBack(), { keys: 'Ctrl Z', disabled: !undoes })}${tool('redo', redoes ? says('Redo', redoes) : 'Redo', () => page.turnBack({ forth: true }), { keys: 'Ctrl Shift Z', disabled: !redoes })}`
}

const steps = (stand) => html`<ol class="steps" aria-label="Where it is">${stepsOf(stand).map(({ title, is, note }) => html`<li data-is=${is} data-works=${(is === 'now' && stand.lamp === 'amber') || nothing} aria-current=${is === 'now' ? 'step' : nothing}><b>${title}</b>${is === 'done' ? html`<fd-icon name="check" size="13" role="img" aria-label="done"></fd-icon>` : note ? html`<span>${note}</span>` : nothing}</li>`)}</ol>`

// tabsOf are its tabs. The one for the tests comes once somebody works on it.
function tabsOf(page, change, work) {
  const { desk } = page
  const count = desk.countOf(change)
  const all = work && (work.value ? proofOf(work.value.change, work.value.tests, desk.spec) : null)
  return [
    { id: 'what', title: 'Requirements', note: String(deltasOf(change).length || '') },
    ...papersOf(change).map((path) => ({ id: path, title: calledPaper(path), tip: path })),
    ...(count.all ? [{ id: 'tasks', title: 'Tasks', note: `${count.done}/${count.all}` }] : []),
    ...(work && (!all || all.all) ? [{ id: 'tests', title: 'Tests', note: all ? `${all.have}/${all.all}` : '', tip: 'Which scenario has a test with its name' }] : []),
  ]
}

export function changePane(page, change) {
  const { desk, kept } = page
  const stand = desk.stand(change)
  const main = page.mainKey(change)
  const work = page.workOf(change)
  const all = tabsOf(page, change, work)
  const now = all.some(({ id }) => id === page.tab) ? page.tab : 'what'
  const ways = [{ value: 'what', title: 'What changes' }, { value: 'after', title: 'As it will read' }]
  const how = now === 'what' && deltasOf(change).length ? html`<fd-segmented class="how" label="How they are shown" .options=${ways} .value=${live(kept.after ? 'after' : 'what')} @change=${({ detail }) => page.keep({ after: detail.value === 'after' })}></fd-segmented>` : nothing
  return html`${headRow(page, 'scroll-text', change.name, html`${back(page)}${main ? keyed(main) : nothing}${more(page, () => page.changeEntries(change))}`)}
    <div class="top">
      <h1>${change.title}</h1>
      <div class="top-line">${pill(stand.lamp, stand.word)}<p>${stand.says} ${stand.run ? nothing : html`Written ${when(change.at)}.`}</p></div>
    </div>
    ${steps(stand)}
    ${tabs(page, all, now, how)}
    ${reading(
      { what: () => requirements(page, change), tasks: () => taskList(page, change, work), tests: () => tests(page, change, work) }[now]?.() ?? paper(change.texts.get(now) ?? ''),
      html`${itsRun(page, desk.runsOf(change.name), stand.run)}
        ${alsoOn(page, change)}
        ${inTheCode(page, change)}
        ${checked(page, change)}
        ${itsFiles(page, 'Its folder', `changes/${change.name}`, page.leftOfChange(change), () => page.commit(page.leftOfChange(change), `Plan: ${change.title}`))}`,
      all.find(({ id }) => id === now).title,
    )}`
}

// ---- what becomes of which requirement

// isOf says whether a fault is about a requirement. OpenSpec's own words have no name apart: they say it, or the line.
const isOf = (delta) => ({ name, line, says }) => (name ? name === delta.name : line ? line >= delta.line && line <= delta.end : says.includes(`"${delta.name}"`))

function requirements(page, change) {
  const { desk } = page
  const stand = desk.stand(change)
  const faults = desk.faults(change)
  const { refused } = page
  const [first, ...rest] = blocksOf(change.why)
  const paths = new Set(change.specs.map(({ path }) => path))
  return html`
    ${refused?.name === change.name ? trouble(html`${refused.says} ${refused.fix}`, { title: 'OpenSpec did not archive it' }) : nothing}
    ${change.unread.map(({ path, why }) => trouble(why, { title: `${path} could not be read` }))}
    ${stand.key === 'archive' ? willWrite(page, change) : nothing}
    ${first ? html`<div class="lead">${said(first.text)}${rest.length ? link('Read on in its proposal', () => page.setTab('proposal.md')) : nothing}</div>` : nothing}
    ${faults.filter(({ path }) => !paths.has(path)).map(fault)}
    ${change.specs.map((one) => ofSpec(page, one, faults.filter(({ path }) => path === one.path), asksIn(page, change, one.spec)))}
    ${!change.specs.length ? html`<p class="fd-caption">${change.papers.length ? 'It changes no requirement so far: what becomes of one stands in specs/, in its folder.' : 'Nothing is written in its folder yet.'}</p>` : nothing}
    ${asksIn(page, change)}
    ${atWork(page, change)}`
}

function ofSpec(page, { spec: id, purpose, deltas }, faults, asks) {
  const spec = page.desk.spec(id)
  const loose = faults.filter((one) => !deltas.some((delta) => isOf(delta)(one)))
  return html`<section class="of-spec" aria-label=${id}>
    <header><h2>${spec ? link(id, () => page.open({ kind: 'spec', id }), { mono: true, tip: 'Open the spec' }) : html`<span class="mono">${id}</span>`}</h2><span>${spec ? saysOf(deltas) : `a new spec with ${plural(deltas.length, 'requirement')}`}</span></header>
    ${!spec && purpose ? html`<div class="purpose">${said(purpose)}</div>` : nothing}
    ${loose.map(fault)}
    ${deltas.map((delta) => requirement(delta, { delta, ...against(delta, spec), after: page.kept.after, faults: faults.filter(isOf(delta)) }))}
    ${asks}
  </section>`
}

// ---- its tasks

// whereFrom says whose ticks and tests these are: those of the run's branch, or those of the files here.
const whereFrom = (page, { run }, { where }) => (where === 'branch' ? html`on the ${link('branch of its run', () => page.openRun(run), { tip: 'Open the run' })}` : 'in the files here')

function taskList(page, change, work) {
  const now = work?.value?.change ?? change
  const { all, done } = now.count
  return html`${work?.trouble ? trouble(work.trouble.message, { title: 'How far the work is could not be read', again: () => page.refresh() }) : nothing}
    <p class="lead">${done === all ? `${all === 1 ? 'The one task is' : `All ${all} tasks are`} ticked` : done ? `${done} of ${all} tasks ${done === 1 ? 'is' : 'are'} ticked` : `None of ${plural(all, 'task')} is ticked yet`}${work?.value && done ? html` ${whereFrom(page, page.desk.stand(change), work.value)}` : nothing}.</p>
    ${tasks(now.tasks)}`
}

// ---- its tests

function tests(page, change, work) {
  if (!work?.value) return work?.trouble ? trouble(work.trouble.message, { title: 'The tests could not be looked for', again: () => page.refresh() }) : wait()
  const { desk } = page
  const stand = desk.stand(change)
  const all = proofOf(work.value.change, work.value.tests, desk.spec)
  // While its run works, a test that is lacking may still come.
  const ask = page.readOnly || !takesMore(stand.run) ? null : (rows) => page.askForTests(change, rows, stand.run)
  return html`<p class="lead">${all.have} of ${plural(all.all, 'scenario')} ${all.have === 1 ? 'has' : 'have'} a test with ${all.have === 1 ? 'its' : 'their'} name ${whereFrom(page, stand, work.value)}. Whether a test passes, the checks of the run say.</p>
    ${all.lacking.length > 1 && ask ? html`<div class="keys">${key(`Ask for the ${all.lacking.length} that are lacking`, () => ask(all.lacking), { icon: 'hammer', tip: 'Opens New run with the goal written' })}</div>` : nothing}
    ${proof(all, { ask })}`
}
