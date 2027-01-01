// spec.js: a spec as somebody reads it: what the project does now, which change made each requirement so, and which of its
// scenarios have a test.
import { html, nothing } from '../~kit/html.js'
import { calledBy, deltasOf, saysOf } from '../read/change.js'
import { dayOf, plural } from '../desk/words.js'
import { notCommitted } from './archiving.js'
import { bare, icon, key, lamp, link, onDay, pill, trouble, wait } from './bits.js'
import { fact, headRow, more, reading, tabs } from './head.js'
import { requirement } from './requirement.js'
import { blocksOf, inline, said } from './said.js'
import { itsFiles } from './side.js'

const SHORT = 180 // letters of a purpose that stand beside its state

// madeBy finds the change of the archive that touched a requirement last: {folder, name, at, kind}.
function madeBy(history, name) {
  for (const { folder, name: change, at, deltas } of history ?? []) {
    const delta = deltas.find((one) => one.name === name && one.kind !== 'removed')
    if (delta) return { folder, name: change, at, kind: delta.kind }
  }
  return null
}

export function specPane(page, spec) {
  const { desk } = page
  const { id } = spec
  const past = desk.history(id)
  const at = desk.changedAt(id)
  const tested = desk.tested(spec)
  const all = [{ id: 'what', title: 'Requirements', note: String(spec.requirements.length || '') }, ...(desk.ofSpec(id).past.length || !desk.whole ? [{ id: 'past', title: 'What changed it', note: String(past.value?.length ?? '') }] : [])]
  const now = all.some((one) => one.id === page.tab) ? page.tab : 'what'
  const blocks = blocksOf(spec.purpose)
  const left = page.leftOf((path) => path === `specs/${id}/spec.md`)
  const isShort = blocks.length === 1 && blocks[0].plain && blocks[0].text.length <= SHORT
  return html`${headRow(page, 'book-open', `specs/${id}/spec.md`, html`${page.hasMap ? key('See it on the map', () => page.openMap({ tab: 'specs' }), { icon: 'waypoints', small: false }) : nothing}${more(page, () => page.specEntries(spec))}`)}
    <div class="top">
      <h1>${id}</h1>
      ${at || isShort ? html`<div class="top-line">${at ? html`${pill(dayOf(at) === 'today' ? 'green' : 'off', html`Changed ${onDay(at)}`)}` : nothing}${isShort ? html`<p>${inline(blocks[0].text)}</p>` : nothing}</div>` : nothing}
    </div>
    ${tabs(page, all, now)}
    ${reading(
      now === 'past' ? whatChanged(page, past, id) : requirements(page, spec, { history: past.value, tests: tested.value, lead: !isShort && blocks.length > 0 }),
      html`${openOnes(page, spec, past.value)}${ofTests(spec, tested)}${itsFiles(page, 'Its file', `specs/${id}/spec.md`, left, () => (isNew(page, spec) ? page.commitArchived() : page.commit(left, `Spec: ${id}`)))}`,
      all.find((one) => one.id === now).title,
    )}`
}

// isNew says that an archive wrote it, and nobody committed that yet.
const isNew = (page, { id }) => !!page.archived?.files.includes(`specs/${id}/spec.md`)

function requirements(page, spec, { history, tests, lead }) {
  return html`${isNew(page, spec) ? notCommitted(page) : nothing}
    ${spec.trouble ? trouble(spec.trouble, { title: 'The file could not be read', again: () => page.refresh() }) : nothing}
    ${lead ? html`<div class="lead">${said(spec.purpose)}</div>` : nothing}
    ${spec.requirements.map((one) => requirement(one, { foot: foot(page, one, madeBy(history, one.name), tests) }))}
    ${!spec.requirements.length && !spec.trouble ? html`<p class="fd-caption">It has no requirement yet.</p>` : nothing}`
}

// testedOf says how many of some scenarios have a test.
const testedOf = (have, all) => (all === 1 ? `Its scenario has ${have ? 'a' : 'no'} test` : have === all ? `${all === 2 ? 'Both' : `All ${all}`} scenarios have a test` : have ? `${have} of ${all} scenarios ${have === 1 ? 'has' : 'have'} a test` : `${all === 2 ? 'Neither' : 'None'} of its ${all} scenarios has a test`)

// foot says which change made a requirement so, and how many of its scenarios have a test.
function foot(page, { scenarios }, made, tests) {
  const have = tests ? scenarios.filter(({ name }) => tests.get(name)?.length).length : 0
  const files = [...new Set(scenarios.flatMap(({ name }) => tests?.get(name)?.map(({ path }) => path) ?? []))]
  if (!made && !(tests && scenarios.length)) return nothing
  return html`<footer>
    ${made ? html`<span>${icon('scroll-text', 14)}<span>${link(calledBy(made.name), () => page.open({ kind: 'old', folder: made.folder }, { list: false }), { tip: 'Open the change that made it so' })}, ${onDay(made.at)}</span></span>` : nothing}
    ${tests && scenarios.length ? html`<span>${bare(have === scenarios.length ? 'green' : 'hollow-amber')}${testedOf(have, scenarios.length)}</span>` : nothing}
    ${files.length ? html`<span class="mono" title=${files.join('\n')}>${files[0]}${files.length > 1 ? ` and ${files.length - 1} more` : ''}</span>` : nothing}
  </footer>`
}

// whatChanged lists the changes of the archive that touched it.
function whatChanged(page, { value, trouble: failed }, id) {
  if (!value) return failed ? trouble(failed.message, { title: 'The archive could not be read', again: () => page.refresh() }) : wait()
  return html`<ul class="past" aria-label=${`What changed ${id}`}>${value.map(({ folder, name, at, deltas }) => html`<li>
    ${onDay(at)}<span>${link(calledBy(name), () => page.open({ kind: 'old', folder }, { list: false }), { tip: folder })}</span><span>${saysOf(deltas)}</span><small>${deltas.map((one) => one.name).join(', ')}</small>
  </li>`)}</ul>`
}

// ---- at the side

// openOnes are the open changes that touch it. One that has all of a requirement in it, and was written before that changed,
// would put the old words back.
function openOnes(page, spec, history) {
  const { desk } = page
  const open = desk.openOn(spec.id)
  if (!open.length) return nothing
  const isOlder = (change) => spec.at > change.at && deltasOf(change).filter(({ spec: id, kind }) => id === spec.id && kind === 'modified').find(({ name }) => (madeBy(history, name)?.at ?? 0) >= new Date(change.at).setHours(0, 0, 0, 0))
  return fact(open.length === 1 ? 'A change that touches it' : 'Changes that touch it', open.map((change) => {
    const late = isOlder(change)
    return html`<div class="line">${lamp(desk.stand(change))}<span>${link(change.title, () => page.open({ kind: 'change', name: change.name }, { list: false }))}</span></div>
      ${late ? html`<p>${late.name} changed ${dayOf(madeBy(history, late.name).at)}: what this change says of it is to be read again.</p>` : nothing}`
  }))
}

function ofTests({ requirements: all }, { value, trouble: failed }) {
  const names = all.flatMap(({ scenarios }) => scenarios.map(({ name }) => name))
  if (!names.length) return nothing
  const have = value ? names.filter((name) => value.get(name)?.length).length : 0
  return fact('Tests', failed ? html`<p>They could not be looked for: ${failed.message}</p>` : html`<div class="line">${bare(!value ? 'off' : have === names.length ? 'green' : 'hollow-amber')}<span>${value ? testedOf(have, names.length) : 'Looking for them'}</span></div>`)
}
