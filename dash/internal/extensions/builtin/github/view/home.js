// home.js: what shows before anything is picked: what waits for this person, what can be merged, what forge's runs
// finished that nobody opened a pull request for, and how the milestones stand.
import { html, nothing } from '../~kit/html.js'
import { allKnown, stageOf, waitsForMe, whyOf } from '../hub/next.js'
import { runState, workOf } from '../hub/ties.js'
import { due, listed, plural } from '../hub/words.js'
import { checksLamp, headRow, icon, key, mark, news, titled, tool, unread, wait, when } from './bits.js'

const MOST = 5

export function homePane(page) {
  const { desk } = page
  const { repo, lists, me, lone, waits } = desk
  if (!repo) return html`${headRow(page, html`<b>${desk.project?.name ?? 'GitHub'}</b>`)}<div class="home"><div class="grid"><div>${part('What waits for you', 0, wait([70, 50, 62], 'Reading the repository'))}</div><div>${part('Milestones', 0, wait([48, 60]))}${part('Just changed', 0, wait([64, 48, 70]))}</div></div></div>`
  const read = !!lists.pr.open
  const [pulls, issues] = [desk.openOf('pr'), desk.openOf('issue')]
  const yours = waitsForMe({ pulls, issues, me })
  // In a large repository what waits may stand far down the lists: nobody can say that nothing does before GitHub has looked.
  const known = allKnown(waits, repo.issues ? [lists.pr.open, lists.issue.open] : [lists.pr.open])
  const none = () => {
    if (known) return html`<p class="quiet">${icon('circle-check', 16)}Nothing waits for you.</p>`
    return waits.wrong && !desk.busy ? unread(page, waits.wrong, { title: 'It could not be looked for', again: () => desk.refresh() }) : wait([70, 50, 62])
  }
  const others = pulls.filter((pull) => stageOf(pull, me) === 'ready' && pull.author !== me)
  const stones = (lists.milestone.open?.items ?? []).slice(0, MOST)
  const fresh = [...pulls, ...issues].sort((a, b) => b.at.localeCompare(a.at)).slice(0, MOST + 1)
  return html`${headRow(page, html`<b>${repo.slug}</b>${repo.about ? html`<span class="about">${repo.about}</span>` : nothing}`, tool('external-link', 'Open it on GitHub', () => page.visit(repo.url), { size: 14 }))}
  <div class="home" tabindex="0" role="region" aria-label="Overview"><div class="grid">
    <div>
      ${read && yours.length ? some(page, 'yours', 'What waits for you', yours, (one) => row(page, one), waits.more || !known) : part('What waits for you', 0, read ? none() : wait([70, 50, 62]))}
      ${others.length ? some(page, 'ready', 'Ready to merge', others, (item) => row(page, { item, why: listed(whyOf(item, me)) }), lists.pr.open?.next) : nothing}
      ${lone.length ? some(page, 'lone', 'Runs without a pull request', lone, (run) => finished(page, run)) : nothing}
    </div>
    <div>
      ${stones.length ? part('Milestones', 0, stones.map((one) => stone(page, one))) : nothing}
      ${fresh.length ? part('Just changed', 0, fresh.map((item) => row(page, { item, why: null }))) : read ? nothing : part('Just changed', 0, wait([64, 48, 70]))}
    </div>
  </div></div>`
}

const part = (title, n, body, more = null) => html`<section><h2>${title}${n ? html`<span class="n">${n}</span>` : nothing}</h2>${body}${more ? html`<button type="button" class="words more" @click=${more[1]}>${more[0]}</button>` : nothing}</section>`

// some is a part with the first rows of a list, and a key for the others. further: there may be more than were read.
function some(page, id, title, all, draw, further = false) {
  const whole = page.on(`home ${id}`)
  const folds = all.length > MOST + 1
  return part(title, `${all.length}${further ? '+' : ''}`, (folds && !whole ? all.slice(0, MOST + 1) : all).map(draw), folds ? [whole ? 'Show fewer' : `Show all ${all.length}`, (event) => page.unfold(event, `home ${id}`, !whole)] : null)
}

const row = (page, { item, why }) => html`<button type="button" class="todo" @click=${() => page.open(item)}>${mark(item)}<span class="words">${titled(item.title)}<span>#${item.number} · ${item.author} · ${why ?? when(item.at)}</span></span>${page.looked.isNews(item) ? news() : nothing}${item.kind === 'pr' ? checksLamp(item.lamp) : nothing}</button>`

function finished(page, run) {
  const { title, done, all } = runState(run)
  return html`<div class="todo"><fd-lamp state="green" decorative></fd-lamp><button type="button" class="words" title=${`Its work is on ${workOf(run)}`} @click=${() => page.showRun(run)}><b>${title}</b><span>finished ${when(new Date((run.updated ?? 0) * 1000).toISOString())}, ${done} of ${all} tasks done</span></button>${page.desk.locked || !page.desk.repo.writes ? nothing : key('Open one', () => page.fromRun(run), { icon: 'git-pull-request-create' })}</div>`
}

function stone(page, one) {
  const all = one.open + one.done
  return html`<button type="button" class="todo stone" @click=${() => page.open(one)}><span class="words">${titled(one.title)}<span>${due(one.due) || `${plural(one.open, 'thing')} left`}</span></span><span class="bar" role="img" aria-label=${`${one.done} of ${all} done`}><i style=${`width:${all ? (one.done / all) * 100 : 0}%`}></i></span><em>${one.done}/${all}</em></button>`
}
