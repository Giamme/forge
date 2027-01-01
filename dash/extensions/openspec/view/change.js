// change.js: an open change as somebody reads it: where it stands, what becomes of which requirement, its papers, its tasks,
// and which test carries the name of which scenario.
import { html, live, nothing } from '../~kit/html.js'
import { against } from '../read/against.js'
import { deltasOf } from '../read/change.js'
import { isOf } from '../read/check.js'
import { proofOf } from '../desk/work.js'
import { plural, saysOf } from '../desk/words.js'
import { takesMore } from './app.js'
import { willWrite } from './archiving.js'
import { over } from './card.js'
import { icon, key, link, pill, tool, trouble, wait, when } from './bits.js'
import { paperForm, pencil, purposeForm, requirementForm, UNSAVED } from './form.js'
import { headRow, more, reading, steps, tabs } from './head.js'
import { calledPaper, paper, papersOf, tasks } from './papers.js'
import { proof } from './proof.js'
import { fault, folded, requirement } from './requirement.js'
import { blocksOf, said } from './said.js'
import { alsoOn, checked, inTheCode, itsFiles, itsRun } from './side.js'
import { isSince, paperSince, tasksSince, whatSince } from './since.js'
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

// saidKey opens what was said about it, with how much of that is not done.
function saidKey(page, change) {
  const { list, wrong } = page.desk.comments.of(change.name)
  const open = list.filter(({ done }) => !done).length
  if (page.readOnly && !list.length) return nothing
  return html`<button type="button" class="fd-tool said" aria-label=${open ? `Comments, ${open}` : 'Comments'} data-tip=${wrong ? 'The comments cannot be read' : open ? 'What was said about it' : list.length ? 'All that was said about it is done' : 'Mark words to say something about them'} @click=${() => page.openList(null)}>${icon('message-square-text')}${open ? html`<span>${open}</span>` : nothing}</button>`
}

// tabsOf are its tabs. The one for the tests comes once somebody works on it.
function tabsOf(page, change, work) {
  const { desk, types, newPapers } = page
  const count = desk.countOf(change)
  const all = work && (work.value ? proofOf(work.value.change, work.value.tests, desk.spec) : null)
  const typed = new Set(page.unsaved.map(({ kind, path }) => (kind === 'paper' ? page.tabFor(path) : 'what')))
  const begun = newPapers.map(page.tabFor)
  return [
    { id: 'what', title: 'Requirements', note: String(deltasOf(change).length || '') },
    ...[...papersOf(change), ...begun.filter((id) => id !== 'tasks')].map((path) => ({ id: path, title: calledPaper(path), tip: path })),
    ...(change.tracks.length || begun.includes('tasks') ? [{ id: 'tasks', title: 'Tasks', note: count.all ? `${count.done}/${count.all}` : '' }] : []),
    ...(work && (!all || all.all) ? [{ id: 'tests', title: 'Tests', note: all ? `${all.have}/${all.all}` : '', tip: 'Which scenario has a test with its name' }] : []),
  ].map((one) => (typed.has(one.id) && !(types && one.id === page.tab) ? { ...one, typed: UNSAVED } : one))
}

export function changePane(page, change) {
  const { desk } = page
  const stand = desk.stand(change)
  const { types } = page // what somebody changes by hand now
  const main = types ? null : page.mainKey(change)
  const work = page.workOf(change)
  const since = page.how === 'since' && !types ? page.since : null
  const all = tabsOf(page, change, work).map((one) => (isSince(since, one.id) ? { ...one, dot: 'different since your comments' } : one))
  const now = all.some(({ id }) => id === page.tab) ? page.tab : 'what'
  const { ways } = page
  const how = ways.length > 1 && !types ? html`<fd-segmented class="how" label="How it is shown" .options=${ways} .value=${live(ways.some(({ value }) => value === page.how) ? page.how : 'what')} @change=${({ detail }) => page.turnTo(detail.value)}></fd-segmented>` : nothing
  const files = now === 'tasks' ? change.tracks : change.papers.includes(now) ? [now] : []
  const own = types ? nothing : html`${how}${files.map((path) => pencil(page, { kind: 'paper', path }, files.length > 1 ? path : calledPaper(path)))}`
  const others = page.unwritten.length ? tool('plus', 'Write another of its files', (event) => page.unwrittenMenu(event), { menu: true }) : nothing
  return html`${headRow(page, 'scroll-text', change.name, html`${back(page)}${saidKey(page, change)}${main ? keyed(main) : nothing}${more(page, () => page.changeEntries(change))}`)}
    <div class="top">
      <h1>${change.title}</h1>
      <div class="top-line">${pill(stand.lamp, stand.word)}<p>${stand.says} ${types ? typed(types, change) : stand.run ? nothing : html`Written ${when(change.at)}.`}</p></div>
    </div>
    ${steps(stand)}
    ${tabs(page, all, now, own, others)}
    ${reading(
      types?.what.kind === 'paper' ? paperForm(page) : { what: () => requirements(page, change, since), tasks: () => (isSince(since, now) ? tasksSince(since) : taskList(page, change, work)), tests: () => tests(page, change, work) }[now]?.() ?? (isSince(since, now) ? paperSince(change, since, now) : ofPaper(page, change, now)),
      html`${itsRun(page, desk.runsOf(change.name), stand.run)}
        ${alsoOn(page, change)}
        ${inTheCode(page, change)}
        ${checked(page, change)}
        ${itsFiles(page, 'Its folder', `changes/${change.name}`, page.leftOfChange(change), () => page.commit(page.leftOfChange(change), `Plan: ${change.title}`))}`,
      all.find(({ id }) => id === now).title,
      over(page),
    )}`
}

// typed says what somebody changes by hand.
function typed({ what: { kind, name, path } }, change) {
  if (kind === 'requirement' && !name) return 'You are writing a new requirement.'
  if (kind === 'paper' && !change.texts.has(path)) return `You are writing ${path}.`
  return `You are changing ${kind === 'paper' ? path : kind === 'purpose' ? 'what the spec is for' : `“${name}”`} by hand.`
}

// ofPaper is a file as it is written. Of one that is not there yet, somebody typed something.
function ofPaper(page, change, path) {
  if (change.texts.has(path)) return paper(change.texts.get(path), path)
  return kept(page, 'You began to write this file, and did not save it.', { kind: 'paper', path })
}

// kept stands for what somebody began to write, and did not save.
const kept = (page, says, what) => html`<div class="kept" data-path=${what.path}>${icon('pencil', 14)}<p>${says}</p>${key('Go on with it', () => page.edit({ ...what, name: null }))}${key('Let go of it', () => page.letGoOfNew(what), { variant: 'ghost' })}</div>`
const keptNew = (page, path, isAlone = false) => kept(page, `You began a new requirement ${isAlone ? `in ${path.split('/').slice(1, -1).join('/')}` : 'here'}, and did not save it.`, { kind: 'requirement', path })
const oneMore = (page) => (page.canType ? html`<div class="add">${key('Add a requirement', () => page.addOne(), { icon: 'plus', variant: 'ghost', tip: 'A new one, or one of a spec that is to say something else' })}</div>` : nothing)

// ---- what becomes of which requirement

function requirements(page, change, since) {
  const { desk } = page
  const stand = desk.stand(change)
  const faults = desk.faults(change)
  const { refused } = page
  if (since) {
    return html`${whatSince(page, change, since, { faultsOf: (path) => faults.filter((one) => one.path === path), isOf })}
      ${page.newIn.map((path) => keptNew(page, path, true))}${oneMore(page)}
      ${change.specs.map(({ spec }) => asksIn(page, change, spec))}${asksIn(page, change)}
      ${atWork(page, change)}`
  }
  const { types } = page
  const [first, ...rest] = types ? [] : blocksOf(change.why)
  const paths = new Set(change.specs.map(({ path }) => path))
  // Where somebody begins a requirement, its spec is there before the file says anything of it.
  const begun = [...new Set([...(types ? [types.what.path] : []), ...page.newIn])].filter((path) => !paths.has(path))
  const specs = [...change.specs, ...begun.map((path) => ({ spec: path.split('/').slice(1, -1).join('/'), path, purpose: '', deltas: [] }))]
  return html`
    ${refused?.name === change.name ? trouble(html`${refused.says} ${refused.fix}`, { title: 'OpenSpec did not archive it' }) : nothing}
    ${change.unread.map(({ path, why }) => trouble(why, { title: `${path} could not be read` }))}
    ${stand.key === 'archive' && !types ? willWrite(page, change) : nothing}
    ${first ? html`<div class="lead" data-said="proposal.md" data-part>${said(first.text)}${rest.length ? link('Read on in its proposal', () => page.setTab('proposal.md')) : nothing}</div>` : nothing}
    ${faults.filter(({ path }) => !paths.has(path)).map(fault)}
    ${specs.map((one) => ofSpec(page, one, faults.filter(({ path }) => path === one.path), asksIn(page, change, one.spec)))}
    ${!specs.length ? html`<p class="fd-caption">${change.papers.length ? 'It changes no requirement so far: what becomes of one stands in specs/, in its folder.' : 'Nothing is written in its folder yet.'}</p>` : nothing}
    ${types ? nothing : oneMore(page)}
    ${asksIn(page, change)}
    ${atWork(page, change)}`
}

function ofSpec(page, { spec: id, path, purpose, deltas }, faults, asks) {
  const spec = page.desk.spec(id)
  const { types } = page
  const here = types?.what.path === path ? types.what : null
  const isHere = ({ name }) => here?.kind === 'requirement' && here.name === name
  const loose = faults.filter((one) => !deltas.some((delta) => isOf(delta)(one)))
  return html`<section class="of-spec" aria-label=${id}>
    <header><h2>${spec ? link(id, () => page.open({ kind: 'spec', id }), { mono: true, tip: 'Open the spec' }) : html`<span class="mono">${id}</span>`}</h2><span>${!deltas.length ? (spec ? nothing : 'a new spec') : spec ? saysOf(deltas) : `a new spec with ${plural(deltas.length, 'requirement')}`}</span></header>
    ${here?.kind === 'purpose' ? purposeForm(page, id) : !spec && purpose ? html`<div class="purpose" data-said=${path}>${said(purpose)}${types ? nothing : pencil(page, { kind: 'purpose', path }, `what ${id} is for`)}</div>` : nothing}
    ${loose.map(fault)}
    ${deltas.map((delta) => {
      if (isHere(delta)) return requirementForm(page, spec)
      if (types && !page.unfolded.has(delta.name)) return folded(delta, { delta, press: () => page.unfold(delta.name) })
      const what = { path, name: delta.name }
      return requirement(delta, { delta, ...against(delta, spec), after: page.how === 'after', faults: faults.filter(isOf(delta)), said: path, does: pencil(page, what, `“${delta.name}”`), note: page.hasDraft(path, what) ? UNSAVED : '' })
    })}
    ${here?.kind === 'requirement' && !deltas.some(isHere) ? requirementForm(page, spec) : nothing}
    ${!types && page.newIn.includes(path) ? keptNew(page, path) : nothing}
    ${asks}
  </section>`
}

// ---- its tasks

// whereFrom says whose ticks and tests these are: those of the run's branch, or those of the files here.
const whereFrom = (page, { run }, { where }) => (where === 'branch' ? html`on the ${link('branch of its run', () => page.openRun(run), { tip: 'Open the run' })}` : 'in the files here')

function taskList(page, change, work) {
  const isAway = work?.value?.where === 'branch'
  const now = isAway ? work.value.change : change
  const { all, done } = now.count
  if (!all) return change.tracks.length ? html`<p class="lead">Nothing in it can be ticked yet.</p>${paper(change.texts.get(change.tracks[0]), change.tracks[0])}` : ofPaper(page, change, page.newPapers.find((path) => page.tabFor(path) === 'tasks'))
  return html`${work?.trouble ? trouble(work.trouble.message, { title: 'How far the work is could not be read', again: () => page.refresh() }) : nothing}
    <p class="lead">${done === all ? `${all === 1 ? 'The one task is' : `All ${all} tasks are`} ticked` : done ? `${done} of ${all} tasks ${done === 1 ? 'is' : 'are'} ticked` : `None of ${plural(all, 'task')} is ticked yet`}${work?.value && done ? html` ${whereFrom(page, page.desk.stand(change), work.value)}` : nothing}.</p>
    ${tasks(now.tasks, { said: true, tick: page.canType && !isAway ? (path, task) => page.tick(path, task) : null })}`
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
