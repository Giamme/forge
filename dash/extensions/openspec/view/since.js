// since.js: a change as it is now, held against how it was when the comments on it were sent: what says something else
// since then is marked, and what is as it was goes in a line.
import { html, nothing } from '../~kit/html.js'
import { against } from '../read/against.js'
import { those } from '../read/comments.js'
import { ago, listed, upper } from '../desk/words.js'
import { link, when } from './bits.js'
import { pencil, UNSAVED } from './form.js'
import { calledPaper, papersOf, tasks, withoutTitle } from './papers.js'
import { fault, folded, requirement } from './requirement.js'
import { changed } from './said.js'

const sent = ({ at }) => html`you sent your comments, ${when(at, ago(at))}`

// whereElse are the other tabs that have something that is another: [{id, title}], and gone the papers that are no more.
function whereElse(change, since) {
  const there = papersOf(change).filter((path) => since.papers.includes(path)).map((id) => ({ id, title: calledPaper(id) }))
  return { there: [...there, ...(since.isTasks && change.count.all ? [{ id: 'tasks', title: 'Tasks' }] : [])], gone: since.papers.filter((path) => !change.papers.includes(path)) }
}
// isSince says whether a tab has something that is another since then.
export const isSince = (since, id) => !!since && (id === 'what' ? since.specs.some(({ rows, purpose }) => purpose || rows.some(({ how }) => how !== 'same')) : id === 'tasks' ? since.isTasks : since.papers.includes(id))

// whatSince is what becomes of which requirement. faultsOf(path) are those of a file, and isOf(delta) says which are of one.
export function whatSince(page, change, since, { faultsOf, isOf }) {
  const { there, gone } = whereElse(change, since)
  const is = isSince(since, 'what')
  const others = there.flatMap(({ id, title }, i) => [i ? (i === there.length - 1 ? ' and ' : ', ') : '', link(title, () => page.setTab(id))])
  return html`<p class="lead">${is ? html`This is what is different since ${sent(since)}.` : html`No requirement is different since ${sent(since)}.${there.length ? html` What is different is in ${others}.` : nothing}`}${gone.length ? ` ${upper(listed(gone))} ${gone.length === 1 ? 'is' : 'are'} gone.` : nothing}</p>
    ${since.specs.map((one) => ofSpec(page, change, one, { faults: faultsOf(one.path), isOf }))}`
}

function ofSpec(page, change, { spec: id, path, purpose, isNew, isGone, rows }, { faults, isOf }) {
  const spec = page.desk.spec(id)
  const n = rows.filter(({ how }) => how !== 'same').length
  const all = rows.length
  const says = isGone ? 'not in this change any more' : isNew ? 'in this change since then' : n ? `${n === all ? (n === 1 ? 'its requirement' : `all ${n} requirements`) : `${n} of ${all} requirements`} ${n === 1 ? 'is' : 'are'} different` : purpose ? 'its purpose is different' : 'as it was'
  const talked = new Set(those(page.desk.comments.of(change.name).list, 'open', 'sent', 'answered').filter(({ file }) => file === path).map(({ requirement: name }) => name))
  const isWhole = ({ delta }) => talked.has(delta.name) || talked.has(delta.was) || page.unfolded.has(delta.name)
  return html`<section class="of-spec" aria-label=${id}>
    <header><h2>${spec ? link(id, () => page.open({ kind: 'spec', id }), { mono: true, tip: 'Open the spec' }) : html`<span class="mono">${id}</span>`}</h2><span>${says}</span></header>
    ${purpose ? html`<div class="purpose" data-said=${path}>${changed(purpose.before, purpose.after)}</div>` : nothing}
    ${faults.filter((one) => !rows.some(({ delta }) => isOf(delta)(one))).map(fault)}
    ${rows.map((row) => {
      const { how, delta } = row
      const what = { path, name: delta.name }
      const isKept = page.hasDraft(path, what)
      const own = { delta, faults: faults.filter(isOf(delta)), said: path, does: pencil(page, what, `“${delta.name}”`) }
      if (how === 'gone') return folded(delta, { delta, note: 'This change says nothing of it any more', isGone: true })
      if (how === 'same' && !isWhole(row) && !isKept) return folded(delta, { delta, note: 'as it was', press: () => page.unfold(delta.name) })
      if (how === 'same') return requirement(delta, { ...own, old: delta, scenarios: delta.scenarios.map((one) => ({ ...one, how: 'same' })), held: true, note: isKept ? UNSAVED : 'as it was' })
      if (how === 'new') return requirement(delta, { ...own, ...against(delta, spec), note: isKept ? UNSAVED : 'new since then' })
      const isWritten = delta.kind === 'added' || delta.kind === 'modified'
      return requirement(delta, { ...own, ...(isWritten ? { old: row.old, scenarios: row.scenarios, held: true } : against(delta, spec)), note: isKept ? UNSAVED : row.old.name === delta.name ? '' : `it was “${row.old.name}” then` })
    })}
  </section>`
}

// paperSince is one of its papers.
export const paperSince = (change, since, path) => html`<div class="paper" data-said=${path}>${changed(withoutTitle(since.was.texts.get(path) ?? ''), withoutTitle(change.texts.get(path) ?? ''))}</div>`

// tasksSince are its steps.
export const tasksSince = (since) => html`<p class="lead">${since.isTasks ? html`This is what is different since ${sent(since)}.` : html`The tasks are as they were when ${sent(since)}.`}</p>${tasks(since.tasks, { said: true })}`
