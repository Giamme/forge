// home.js: what shows before anything is picked: what waits for this person, what can be merged, what forge's runs
// finished that nobody opened a pull request for, and how the milestones stand.
import { html, nothing } from '../~kit/html.js'
import { stageOf, waitsForMe, whyOf } from '../hub/next.js'
import { runState, workOf } from '../hub/ties.js'
import { due, listed, plural } from '../hub/words.js'
import { checksLamp, headRow, icon, key, mark, news, titled, tool, wait, when } from './bits.js'

const MOST = 5

export function homePane(page) {
  const { desk } = page
  const { repo, lists, me, lone } = desk
  if (!repo) return html`${headRow(page, html`<b>${desk.project?.name ?? 'GitHub'}</b>`)}<div class="home"><div class="grid"><div>${part('What waits for you', 0, wait([70, 50, 62], 'Reading the repository'))}</div><div>${part('Milestones', 0, wait([48, 60]))}${part('Just changed', 0, wait([64, 48, 70]))}</div></div></div>`
  const read = !!lists.pr.open
  const [pulls, issues] = [desk.openOf('pr'), desk.openOf('issue')]
  const yours = waitsForMe({ pulls, issues, me })
  const others = pulls.filter((pull) => stageOf(pull, me) === 'ready' && pull.author !== me)
  const stones = (lists.milestone.open?.items ?? []).slice(0, MOST)
  const fresh = [...pulls, ...issues].sort((a, b) => b.at.localeCompare(a.at)).slice(0, MOST + 1)
  return html`${headRow(page, html`<b>${repo.slug}</b>${repo.about ? html`<span class="about">${repo.about}</span>` : nothing}`, tool('external-link', 'Open it on GitHub', () => page.visit(repo.url), { size: 14 }))}
  <div class="home" tabindex="0" role="region" aria-label="Overview"><div class="grid">
    <div>
      ${part('What waits for you', yours.length && `${yours.length}${desk.waits.more ? '+' : ''}`, !read ? wait([70, 50, 62]) : yours.length ? rows(page, yours) : html`<p class="quiet">${icon('circle-check', 16)}Nothing waits for you.</p>`, yours.length > MOST + 1 ? [page.on('home all') ? 'Show fewer' : `Show all ${yours.length}`, (event) => page.unfold(event, 'home all', !page.on('home all'))] : null)}
      ${others.length ? part('Ready to merge', `${others.length}${lists.pr.open?.next ? '+' : ''}`, rows(page, others.map((item) => ({ item, why: listed(whyOf(item, me)) })))) : nothing}
      ${lone.length ? part('Runs without a pull request', lone.length, lone.slice(0, MOST).map((run) => finished(page, run))) : nothing}
    </div>
    <div>
      ${stones.length ? part('Milestones', 0, stones.map((one) => stone(page, one))) : nothing}
      ${fresh.length ? part('Just changed', 0, rows(page, fresh.map((item) => ({ item, why: null })))) : read ? nothing : part('Just changed', 0, wait([64, 48, 70]))}
    </div>
  </div></div>`
}

const part = (title, n, body, more = null) => html`<section><h2>${title}${n ? html`<span class="n">${n}</span>` : nothing}</h2>${body}${more ? html`<button type="button" class="words more" @click=${more[1]}>${more[0]}</button>` : nothing}</section>`

const rows = (page, all) => (page.on('home all') ? all : all.slice(0, MOST + 1)).map(({ item, why }) => html`<button type="button" class="todo" @click=${() => page.open(item)}>${mark(item)}<span class="words">${titled(item.title)}<span>#${item.number} · ${item.author} · ${why ?? when(item.at)}</span></span>${page.looked.isNews(item) ? news() : nothing}${item.kind === 'pr' ? checksLamp(item.lamp) : nothing}</button>`)

function finished(page, run) {
  const { title, done, all } = runState(run)
  return html`<div class="todo"><fd-lamp state="green" decorative></fd-lamp><button type="button" class="words" title=${`Its work is on ${workOf(run)}`} @click=${() => page.showRun(run)}><b>${title}</b><span>finished ${when(new Date((run.updated ?? 0) * 1000).toISOString())}, ${done} of ${all} tasks done</span></button>${page.desk.readOnly ? nothing : key('Open one', () => page.fromRun(run), { icon: 'git-pull-request-create' })}</div>`
}

function stone(page, one) {
  const all = one.open + one.done
  return html`<button type="button" class="todo stone" @click=${() => page.open(one)}><span class="words">${titled(one.title)}<span>${due(one.due) || `${plural(one.open, 'thing')} left`}</span></span><span class="bar" role="img" aria-label=${`${one.done} of ${all} done`}><i style=${`width:${all ? (one.done / all) * 100 : 0}%`}></i></span><em>${one.done}/${all}</em></button>`
}
