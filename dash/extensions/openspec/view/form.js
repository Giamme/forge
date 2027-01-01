// form.js: a requirement as fields, what a new spec is for, and a paper as text: how they look while somebody changes them by
// hand (by-hand.js, typing.js), with what OpenSpec says of it, and what somebody else wrote there meanwhile.
import { html, live, nothing, repeat } from '../~kit/html.js'
import { against } from '../read/against.js'
import { plural, upper } from '../desk/words.js'
import { isRefused } from '../read/check.js'
import { doneOf, tasksOf } from '../read/tasks.js'
import { bare, icon, key, tool } from './bits.js'
import { fieldOf } from './caret.js'
import { calledPaper } from './papers.js'
import { badge, fault, requirement } from './requirement.js'
import { changed } from './said.js'

const WORDS = ['given', 'when', 'then', 'and', 'but']
const SHORT = 50 // letters that OpenSpec wants of a purpose at least

const field = (typing, id, { text, label, hint, rows = 1, look = '', wrong = false }) => html`<textarea id=${fieldOf(id)} class=${`fd-input fd-words ${look}`} data-field=${id} rows=${rows} aria-label=${label} placeholder=${hint ?? nothing} aria-invalid=${wrong || nothing} .value=${live(text)} @input=${({ target }) => typing.type(id, target.value)}></textarea>`
const lamp = (state, words, more = nothing) => html`<p class="hint">${bare(state)}<span>${words}</span>${more}</p>`

// keys are those of the whole form: what is typed in a field comes here first.
function keys(page, event) {
  const { typing } = page
  const isMod = event.ctrlKey || event.metaKey
  if (event.isComposing) return
  if (isMod && !event.altKey && (event.key === 'Enter' || event.key.toLowerCase() === 's')) page.saveForm()
  else if (event.key === 'Escape') page.leaveForm({ keep: true })
  else if (event.altKey && event.key === 'Enter' && event.target.closest('.line')) event.target.closest('.line').querySelector('button.word')?.click()
  else if (!event.target.dataset?.field || !typing.press(event, event.target.dataset.field)) return
  event.preventDefault()
  event.stopPropagation()
}
// The browser's own menu has Undo and Redo too.
function turned(typing, event) {
  if (!/^history(?:Undo|Redo)$/.test(event.inputType)) return
  event.preventDefault()
  typing.turnBack({ forth: event.inputType === 'historyRedo' })
}
const form = (page, { label, look = '', name }, inside) => html`<form id="by-hand" class=${`edits ${look}`} aria-label=${label} data-requirement=${name ?? nothing} @submit=${(event) => { event.preventDefault(); page.saveForm() }} @keydown=${(event) => keys(page, event)} @beforeinput=${(event) => turned(page.typing, event)}>${inside}</form>`

// foot has the keys that end it. says is what there is to say about it then.
const foot = (page, says = nothing) => html`<footer>
  <button type="submit" class="fd-key" data-size="small" data-variant="primary" data-keys="Ctrl Enter" ?disabled=${page.saving}>Save</button>
  ${key('Cancel', () => page.leaveForm(), { tip: 'Lets go of what you typed. Esc keeps it for later' })}
  ${tool('file-text', 'The file, beside this', () => page.openFile())}
  ${says}
</footer>`

// ---- what somebody else wrote there meanwhile, and what was typed here before

const WHAT = { requirement: 'it', purpose: 'it', paper: 'this file' }
function news(page) {
  const { typing, comes: { met, by }, letGoOf } = page
  const who = by ? `The ${by}` : 'Somebody'
  const what = WHAT[typing.what.kind]
  if (met === 'both') return html`<div class="news">${lamp('amber', `${who} changed ${what} too meanwhile. Saving keeps both.`)}</div>`
  if (met === 'over') return html`<div class="news">${lamp('amber', `${who} changed the same words meanwhile. Saving puts yours in their place.`, key('Take theirs', () => page.beginAnew()))}</div>`
  if (met === 'gone') return html`<div class="news">${lamp('amber', typing.what.kind === 'paper' ? 'The file is gone meanwhile. Saving writes it again.' : `${who} took it out of the change meanwhile. Saving puts it back.`, key('Let it go', () => page.beginAnew()))}</div>`
  if (typing.isKept && typing.isTouched) return html`<div class="news">${lamp('off', 'You typed this before, and did not save it.', key('Begin anew', () => page.beginAnew()))}</div>`
  if (letGoOf?.key === typing.key && !typing.isTouched) return html`<div class="news">${lamp('off', 'What you typed here before can come back.', key('Bring it back', () => page.bringBack()))}</div>`
  return nothing
}
// theirs is how it stands now, where that is not what somebody types over.
function theirs(page) {
  const { met, row } = page.comes
  if (met !== 'over' || !row) return nothing
  if (!row.delta) return html`<section class="theirs"><h3>As it stands now</h3><div class="paper">${changed(row.was, row.now)}</div></section>`
  return html`<section class="theirs"><h3>As it stands now</h3>${requirement(row.delta, { delta: row.delta, old: row.old, scenarios: row.scenarios, held: true })}</section>`
}

// pencil is the key that opens the form for something: {kind, path, name}. Its name is what the key says to who does not see it.
export const pencil = (page, { kind = 'requirement', path, name = null }, called) => {
  if (page.readOnly) return nothing
  const isKept = page.hasDraft(path, { kind, name })
  return html`<button type="button" class="fd-tool pencil" aria-label=${`Change ${called} by hand`} data-tip=${isKept ? 'Go on with what you typed' : 'Change it by hand'} data-keys="E" ?data-kept=${isKept} @click=${() => page.edit({ kind, path, name })}>${icon('pencil', 14)}</button>`
}
// UNSAVED stands beside what has a draft.
export const UNSAVED = 'not saved yet'

// ---- a requirement

// says is what OpenSpec makes of it: [lamp, words]. What is only not there yet is nothing wrong.
const LACKS = { 'It says nothing yet': 'It still has to say what the system does', 'It has no scenario': 'It still needs a scenario' }
function says({ faults, delta }, { isNew }) {
  const wrong = faults.filter(isRefused)
  if (!delta && isNew) return ['', 'Nothing is written yet']
  if (wrong.length) return wrong.every((one) => LACKS[one.says]) ? ['', LACKS[wrong[0].says]] : ['red', 'OpenSpec would refuse it']
  return faults.length ? ['amber', 'OpenSpec takes it, with a warning'] : ['green', 'OpenSpec finds nothing wrong']
}

function textHint({ faults, delta }) {
  const [own] = faults.filter(({ of }) => of === 'text')
  if (!delta?.text) return lamp('', 'Say what the system SHALL do, in one to three sentences.')
  if (!own) return lamp('green', /\bMUST\b/.test(delta.text) && !/\bSHALL\b/.test(delta.text) ? 'It says what MUST be.' : 'It says what the system SHALL do.')
  return lamp('amber', /SHALL/.test(own.says) ? 'OpenSpec wants a SHALL or a MUST in it.' : `${own.says}.`)
}

function wordMenu(page, { currentTarget }, one, step) {
  const { typing } = page
  page.menu(currentTarget, [
    ...WORDS.map((word) => ({ title: upper(word), checked: step.word === word, run: () => typing.say(step.id, word) })),
    null,
    { title: 'Move up', icon: 'arrow-up', keys: 'Alt Up', disabled: !typing.canMove(step.id, -1), run: () => typing.move(step.id, -1) },
    { title: 'Move down', icon: 'arrow-down', keys: 'Alt Down', disabled: !typing.canMove(step.id, 1), run: () => typing.move(step.id, 1) },
    { title: 'A step after it', icon: 'plus', run: () => typing.addStep(one.id, step.id) },
    null,
    { title: 'Take it out', icon: 'trash', run: () => typing.takeOut(step.id) },
  ])
}
function caseMenu(page, { currentTarget }, one) {
  const { typing } = page
  page.menu(currentTarget, [
    { title: 'Move up', icon: 'arrow-up', keys: 'Alt Up', disabled: !typing.canMove(one.id, -1), run: () => typing.move(one.id, -1) },
    { title: 'Move down', icon: 'arrow-down', keys: 'Alt Down', disabled: !typing.canMove(one.id, 1), run: () => typing.move(one.id, 1) },
    null,
    { title: 'Take it out', icon: 'trash', run: () => typing.takeOut(one.id) },
  ])
}
const out = (typing, id, title) => html`<button type="button" class="fd-tool out" tabindex="-1" aria-label=${title} data-tip=${title} @click=${() => typing.takeOut(id)}>${icon('x', 14)}</button>`

const aCase = (page, one, n) => {
  const { typing } = page
  const called = one.name.trim() ? `“${one.name.trim()}”` : `scenario ${n + 1}`
  return html`<div class="case" role="group" aria-label=${upper(called)}>
    <div class="line"><button type="button" class="word" tabindex="-1" aria-haspopup="menu" data-tip="Move it, or take it out" data-keys="Alt Enter" @click=${(event) => caseMenu(page, event, one)}>Scenario</button>${field(typing, one.id, { text: one.name, label: `The name of ${called}`, hint: 'The case, in a few words', look: 'case-name' })}${out(typing, one.id, 'Take this scenario out')}</div>
    ${one.more || (!one.steps.length && typing.draft.first.cases.some(({ id, more }) => id === one.id && more)) ? html`<div class="line"><span class="word">Says</span>${field(typing, `${one.id}.more`, { text: one.more, label: `What ${called} says` })}</div>` : nothing}
    ${repeat(one.steps, ({ id }) => id, (step) => html`<div class="line"><button type="button" class="word" tabindex="-1" aria-haspopup="menu" aria-label=${`${upper(step.word)}: another word, or move it`} data-tip="Another word, or move it" data-keys="Alt Enter" @click=${(event) => wordMenu(page, event, one, step)}>${upper(step.word)}</button>${field(typing, step.id, { text: step.text, label: `${upper(step.word)}, in ${called}`, hint: { given: 'What is so before', when: 'What happens', then: 'What one sees' }[step.word] })}${out(typing, step.id, 'Take this step out')}</div>`)}
    <div class="line"><span></span><button type="button" class="fd-key add-step" data-size="small" data-variant="ghost" data-tip="Enter does that too" @click=${() => typing.addStep(one.id)}>${icon('plus', 13)}Add a step</button></div>
  </div>`
}

// requirementForm is the card with the fields. spec is the spec as it is now, or null for a new one.
export function requirementForm(page, spec) {
  const { typing, comes } = page
  const { draft, form: has, what } = typing
  const isNew = draft.of === null
  const isIn = page.thing.specs.some(({ path, deltas }) => path === what.path && deltas.some(({ name }) => name === what.name))
  const isOld = !!draft.old && !!spec?.requirements.some(({ name }) => name === draft.old)
  const [state, words] = says(comes, { isNew })
  const wrong = has.goes ? [] : comes.faults.filter((one) => one.of !== 'text' && !LACKS[one.says])
  const back = (names) => typing.putBack(against(comes.delta, spec).old.scenarios.filter(({ name }) => names.includes(name)))
  const kind = comes.delta ? badge(comes.delta) : badge({ kind: has.goes ? 'removed' : isNew ? 'added' : 'modified' })
  return form(page, { label: isNew ? 'A new requirement' : `Change “${draft.of}” by hand`, look: 'req', name: draft.of ?? '' }, html`
    ${'purpose' in has ? html`<div class="says for-spec">${field(typing, 'purpose', { text: has.purpose, label: 'What the new spec is for', hint: 'What this new spec is for, in one or two sentences', rows: 2 })}${purposeHint(has.purpose)}</div>` : nothing}
    <header>${has.goes ? html`<h3><del>${draft.old}</del></h3>` : field(typing, 'name', { text: has.name, label: 'Its name', hint: 'The name of the requirement', look: 'name', wrong: typing.lacks === 'name' })}${kind}</header>
    ${typing.lacks === 'name' ? html`<div class="news">${lamp('amber', 'It needs a name first.')}</div>` : nothing}
    ${news(page)}
    ${isOld ? html`<div class="turns"><fd-segmented label="What becomes of it" .options=${[{ value: 'stays', title: 'It says something else' }, { value: 'goes', title: 'It goes' }]} .value=${live(has.goes ? 'goes' : 'stays')} @change=${({ detail }) => typing.goes(detail.value === 'goes')}></fd-segmented></div>` : nothing}
    ${has.goes ? whyGone(typing) : html`
      <div class="says">${field(typing, 'text', { text: has.text, label: 'What it says', hint: 'The system SHALL …', rows: 2 })}${textHint(comes)}</div>
      ${repeat(has.cases, ({ id }) => id, (one, n) => aCase(page, one, n))}
      <div class="case-add">${key('Add a scenario', () => typing.addCase(), { icon: 'plus' })}</div>`}
    ${wrong.length ? html`<div class="wrong">${wrong.map((one) => html`<div>${fault(one)}${one.drops ? key('Put it back', () => back(one.drops)) : nothing}</div>`)}</div>` : nothing}
    ${foot(page, lamp(state, words))}
    ${theirs(page)}
    ${isIn ? html`<div class="away">${tool('trash', 'Take it out of this change', () => page.drop(what))}</div>` : nothing}`)
}
const whyGone = (typing) => html`<div class="case">
  <div class="line"><span class="word">Reason</span>${field(typing, 'reason', { text: typing.form.reason, label: 'Why it goes', hint: 'Why it goes' })}</div>
  <div class="line"><span class="word">Instead</span>${field(typing, 'migration', { text: typing.form.migration, label: 'What those who relied on it do instead', hint: 'What those who relied on it do instead' })}</div>
</div>`

// ---- what a spec is for, and a paper

function purposeHint(text) {
  const { length } = text.trim()
  return length && length < SHORT ? lamp('amber', `OpenSpec wants ${SHORT} letters at least. It has ${length}.`) : nothing
}
export function purposeForm(page, id) {
  const { typing } = page
  return form(page, { label: `What ${id} is for`, look: 'of-purpose' }, html`${news(page)}
    <div class="says">${field(typing, 'text', { text: typing.form.text, label: `What ${id} is for`, hint: 'What this spec is for, in one or two sentences', rows: 2 })}</div>
    ${foot(page, purposeHint(typing.form.text))}
    ${theirs(page)}`)
}

export function paperForm(page) {
  const { typing } = page
  const { path } = typing.what
  const { all, done } = doneOf(tasksOf(typing.form.text))
  // The boxes of its tasks count as OpenSpec counts them, so that one sees whether it takes them for such.
  const tells = page.tabFor(path) !== 'tasks' ? html`<p class="hint mono">${path}</p>` : all ? lamp('', `${plural(all, 'task')}, ${done ? `${done} ticked` : 'none ticked'}`) : lamp('', 'A task is a line with a box: - [ ] 1.1 What is done')
  return form(page, { label: `${calledPaper(path)} as text`, look: 'of-paper' }, html`${news(page)}
    ${field(typing, 'text', { text: typing.form.text, label: `${calledPaper(path)} as text`, rows: 14, look: 'mono' })}
    ${foot(page, tells)}
    ${theirs(page)}`)
}
