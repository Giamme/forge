// old.js: a change of the archive, as it was when it went in.
import { html, nothing } from '../~kit/html.js'
import { calledBy, deltasOf, saysOf } from '../read/change.js'
import { sizeOf } from '../desk/stands.js'
import { upper } from '../desk/words.js'
import { notCommitted } from './archiving.js'
import { bare, link, onDay, trouble, wait } from './bits.js'
import { fact, headRow, more, reading, tabs } from './head.js'
import { calledPaper, paper, papersOf, tasks } from './papers.js'
import { requirement } from './requirement.js'
import { said } from './said.js'
import { itsFiles, itsRun } from './side.js'

export function oldPane(page, old) {
  const { desk } = page
  const { folder, name, at } = old
  const { value: change, trouble: failed } = desk.old(folder)
  const all = [
    { id: 'what', title: 'Requirements', note: String((change && deltasOf(change).length) || '') },
    ...(change ? papersOf(change).map((path) => ({ id: path, title: calledPaper(path), tip: path })) : []),
    ...(change?.count.all ? [{ id: 'tasks', title: 'Tasks', note: `${change.count.done}/${change.count.all}` }] : []),
  ]
  const now = all.some(({ id }) => id === page.tab) ? page.tab : 'what'
  const left = page.leftOf((path) => path.startsWith(`changes/archive/${folder}/`))
  const body = () => {
    if (!change) return failed ? trouble(failed.message, { title: 'Its files could not be read', again: () => page.refresh() }) : wait()
    if (now === 'what') return html`${left.length ? notCommitted(page) : nothing}${change.why ? html`<div class="lead">${said(change.why)}</div>` : nothing}${change.specs.map((one) => ofSpec(page, one))}`
    return now === 'tasks' ? tasks(change.tasks) : paper(change.texts.get(now) ?? '')
  }
  return html`${headRow(page, 'archive', `changes/archive/${folder}`, more(page, () => page.oldEntries(old)))}
    <div class="top">
      <h1>${change?.title ?? calledBy(name)}</h1>
      <div class="top-line"><span class="pill">${bare('green')}Archived ${onDay(at)}</span>${change ? html`<p>${upper(sizeOf(change)) || 'It changed no requirement'}.</p>` : nothing}</div>
    </div>
    ${tabs(page, all, now)}
    ${reading(body(), html`${itsRun(page, desk.runsOf(name))}
      ${old.specs.length ? fact(old.specs.length === 1 ? 'The spec it changed' : 'The specs it changed', old.specs.map((id) => html`<div class="line">${desk.spec(id) ? link(id, () => page.open({ kind: 'spec', id }, { list: false }), { mono: true }) : html`<span class="mono">${id}</span><small>gone since</small>`}</div>`)) : nothing}
      ${itsFiles(page, 'Its folder', `changes/archive/${folder}`, left, `Archive ${name}`)}`, all.find(({ id }) => id === now).title)}`
}

const ofSpec = (page, { spec: id, deltas }) => html`<section class="of-spec" aria-label=${id}>
  <header><h2>${page.desk.spec(id) ? link(id, () => page.open({ kind: 'spec', id }, { list: false }), { mono: true, tip: 'Open the spec as it is now' }) : html`<span class="mono">${id}</span>`}</h2><span>${saysOf(deltas)}</span></header>
  ${deltas.map((delta) => requirement(delta, { delta }))}
</section>`
