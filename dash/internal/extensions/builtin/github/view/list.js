// list.js: the pane at the left: pull requests, issues or milestones, with what finds, narrows and orders them.
import { html, live, nothing, repeat } from '../~kit/html.js'
import { facets, GROUPS, only, SORTS, termText, textOf, withTerm, withTerms } from '../hub/filter.js'
import { clip, due, few, listed, plural } from '../hub/words.js'
import { checksLamp, icon, key, mark, news, people, titled, tool, unread, wait, when } from './bits.js'
import { NONE, pickTerms } from './facts.js'

const TITLES = { pr: 'Pull requests', issue: 'Issues', milestone: 'Milestones' }
const HINTS = { pr: 'Find, or author:june', issue: 'Find, or label:bug', milestone: 'Find a milestone' }

export function listPane(page) {
  const { desk } = page
  const { section } = desk
  const list = desk.lists[section]
  return html`${head(page)}
    <div class="sections"><fd-segmented label="What to list" .options=${Object.entries(TITLES).filter(([id]) => id !== 'issue' || desk.repo?.issues !== false).map(([value, title], i) => ({ value, title: desk.counts[value] ? `${title} ${few(desk.counts[value])}` : title, keys: String(i + 1) }))} .value=${live(section)} @change=${({ detail }) => page.show(detail.value)}></fd-segmented></div>
    <div class="find">
      <fd-search id="find" label=${`Find in the ${TITLES[section].toLowerCase()}`} placeholder=${HINTS[section]} .value=${live(list.text)} @input=${({ detail }) => (page.type(detail.value), page.names.look(fieldIn('find')))} @change=${() => page.found()} @keydown=${{ capture: true, handleEvent: (event) => page.finding(event) }} @focusout=${() => page.names.close()}></fd-search>
      ${section === 'milestone' ? nothing : tool('funnel', 'Narrow the list', (event) => narrow(page, event.currentTarget), { on: list.query.terms.length > 0, size: 14 })}
      ${section === 'milestone' ? nothing : tool('arrow-up-down', 'Order and groups', (event) => order(page, event.currentTarget), { size: 14 })}
    </div>
    ${narrowed(page, list)}
    ${rows(page, list)}`
}

const fieldIn = (id) => document.getElementById(id).querySelector('input')

function head(page) {
  const { desk } = page
  const { repo } = desk
  return html`<div class="fd-pane-head">
    <button type="button" class="repo" aria-haspopup="menu" @click=${(event) => page.repoMenu(event.currentTarget)}>${icon(repo?.hidden ? 'lock' : 'folder-git-2', 14)}<b>${repo ? repo.name : desk.project?.name ?? 'GitHub'}</b>${icon('chevrons-up-down', 13)}</button>
    ${repo?.archived ? html`<span class="pill" title=${desk.locked}>Archived</span>` : nothing}
    <span class="fd-spacer"></span>
    ${desk.busy ? html`<span class="turning" role="status" aria-label="Reading from GitHub">${icon('refresh-cw', 14)}</span>` : tool('refresh-cw', desk.at ? `Refresh (${agoOf(desk.at)})` : 'Refresh', () => desk.refresh(), { keys: 'R', size: 14, disabled: !desk.project })}
    ${desk.locked ? nothing : tool('plus', 'New', (event) => page.newMenu(event.currentTarget), { size: 16, disabled: !repo })}
  </div>`
}
const agoOf = (at) => (Date.now() - at < 60_000 ? 'read just now' : `read ${Math.round((Date.now() - at) / 60_000)} min ago`)

// ---- narrowing and ordering

const WAYS = {
  pr: [['Waits for my review', { key: 'review-requested', value: '@me' }, 'eye'], ['Mine', { key: 'author', value: '@me' }, 'user'], ['A check failed', { key: 'status', value: 'failure' }, 'circle-x'], ['Approved', { key: 'review', value: 'approved' }, 'circle-check'], ['Drafts', { key: 'is', value: 'draft' }, 'git-pull-request-draft']],
  issue: [['Mine to do', { key: 'assignee', value: '@me' }, 'user'], ['I opened it', { key: 'author', value: '@me' }, 'message'], ['Nobody has it', { key: 'no', value: 'assignee' }, 'circle-dashed'], ['No milestone', { key: 'no', value: 'milestone' }, 'milestone']],
}

const TERMS = [['label', 'Label', 'tag'], ['author', 'Author', 'user'], ['assignee', 'Assignee', 'users'], ['milestone', 'Milestone', 'milestone']]

function narrow(page, at) {
  const { desk } = page
  const { section } = desk
  const list = desk.lists[section]
  const has = (term) => list.query.terms.some((one) => one.key === term.key && one.value.toLowerCase() === term.value.toLowerCase())
  // now are the values a key has in what is typed. no:label is one of them too: none.
  const now = (key) => [...list.query.terms.filter((one) => one.key === key && !one.not).map(({ value }) => value), ...(has({ key: 'no', value: key }) ? [NONE] : [])]
  const pick = (key) => () => {
    const put = (values) => {
      const none = values.includes(NONE)
      const query = withTerms({ ...list.query, terms: list.query.terms.filter((one) => one.key !== 'no' || one.value.toLowerCase() !== key) }, key, none ? [] : values)
      page.type(textOf(none ? withTerm(query, { key: 'no', value: key }) : query))
    }
    pickTerms(page, at, key, { picked: now(key), me: desk.me, authors: facets(desk.openOf(section), 'author').map(({ value }) => value), done: (one) => put(one?.picked ?? (one ? [one] : [])) })
  }
  page.forge.menu(at, [
    ...WAYS[section].map(([title, term, name]) => ({ title, icon: name, checked: has(term), run: () => page.type(textOf(withTerm(list.query, term))) })),
    null,
    ...TERMS.map(([key, title, name]) => ({ title: now(key).length ? `${title}: ${clip(listed(now(key)).replace(NONE, 'none').replace('@me', 'me'), 40)}` : title, icon: name, checked: now(key).length > 0, run: pick(key) })),
    null,
    ...['open', 'closed'].map((state) => ({ title: state === 'open' ? 'Open ones' : section === 'pr' ? 'Closed and merged ones' : 'Closed ones', checked: list.state === state, run: () => page.state(state) })),
    list.text ? null : false,
    list.text ? { title: 'Show all again', icon: 'x', run: () => page.type('') } : false,
  ])
}

function order(page, at) {
  const { section } = page.desk
  const list = page.desk.lists[section]
  const set = (part) => () => page.order(part)
  page.forge.menu(at, [
    ...Object.entries(SORTS).map(([sort, title]) => ({ title, checked: list.sort === sort, run: set({ sort }) })),
    null,
    ...Object.entries(GROUPS[section]).map(([group, title]) => ({ title: group === 'none' ? title : `In groups: ${title.toLowerCase()}`, checked: list.group === group, run: set({ group }) })),
  ])
}

// narrowed shows what narrows the list, each part with a key that takes it out.
function narrowed(page, list) {
  const { terms } = list.query
  if (list.kind === 'milestone' ? list.state === 'open' : !terms.length && list.state === 'open') return nothing
  const chip = (title, press) => html`<button type="button" class="chip" aria-label=${`Without ${title}`} @click=${press}>${title}${icon('x', 12)}</button>`
  return html`<div class="chips">
    ${list.state === 'closed' ? chip('closed', () => page.state('open')) : nothing}
    ${list.kind === 'milestone' ? nothing : terms.map((term) => chip(termText(term), () => page.type(textOf({ ...list.query, terms: list.query.terms.filter((one) => one !== term) }))))}
  </div>`
}

// ---- the rows

function rows(page, list) {
  const { desk } = page
  const { groups, count } = desk.rows()
  const { page: read, busy } = list
  const part = !!read?.next && !list.isFound // there are more than were read
  if (!read) {
    if (list.trouble) return unread(page, list.trouble, { title: 'The list could not be read', again: () => desk.need() })
    return html`<div class="fd-scroll">${[0, 1, 2, 3, 4, 5].map((i) => html`<div class="row" data-wait>${wait([84 - i * 7, 46 + ((i * 13) % 20)], 'Reading the list')}</div>`)}</div>`
  }
  const current = desk.shown && !desk.shown.form ? desk.shown : null
  const active = page.inOrder().some((item) => isAt(item, current)) ? `row-${current.kind}-${current.number}` : nothing
  return html`<div class="fd-scroll">
    ${count ? html`<div class="rows" id="rows" role="listbox" tabindex="0" aria-label=${TITLES[list.kind]} aria-activedescendant=${active} aria-busy=${busy ? 'true' : 'false'} @keydown=${(event) => page.move(event)}>${grouped(page, list, groups, current, part)}</div>` : none(page, list)}
    ${foot(page, list, count)}
  </div>`
}

// What waits for this person was looked for in all of the repository; of the other groups there may be more.
const grouped = (page, list, groups, current, part) =>
  repeat(groups, (group) => group.id, (group) => {
    const shut = !!group.title && !!page.kept.folded[`${list.kind} ${group.id}`]
    return html`<div role="group" aria-label=${group.title || TITLES[list.kind]}>
      ${group.title ? html`<div class="group" role="presentation" ?data-shut=${shut} @click=${() => page.fold(`${list.kind} ${group.id}`)}>${icon(shut ? 'chevron-right' : 'chevron-down', 13)}${group.lamp ? html`<fd-lamp state=${group.lamp} decorative></fd-lamp>` : nothing}<b>${group.title}</b><span class="n">${group.items.length}${part && group.id !== 'you' ? '+' : ''}</span></div>` : nothing}
      ${shut ? nothing : repeat(group.items, (item) => item.number, (item) => row(page, item, current))}
    </div>`
  })

const isAt = (item, current) => !!current && current.kind === item.kind && current.number === item.number

function row(page, item, current) {
  const at = isAt(item, current)
  return html`<div class="row" id=${`row-${item.kind}-${item.number}`} role="option" aria-selected=${at} @click=${() => page.open(item)} @contextmenu=${(event) => page.itemMenu(event, item)}>${item.kind === 'milestone' ? milestoneRow(item) : itemRow(page, item)}</div>`
}

const FEW = 3 // labels of a row, which has one line for them

function itemRow(page, item) {
  const wrote = page.desk.hasDraft(item)
  return html`${mark(item)}
    <div class="row-title">${titled(item.title)}${item.kind === 'pr' ? checksLamp(item.state === 'merged' ? 'off' : item.lamp) : nothing}</div>
    <div class="row-meta">
      <span class="row-by">#${item.number} · ${item.author} · ${when(item.at)}</span>
      ${page.looked.isNews(item) ? news() : nothing}
      ${wrote ? html`<span class="wrote" title="You wrote something and did not send it">${icon('pencil', 12)}</span>` : nothing}
      ${item.talks ? html`<span class="talks" title=${plural(item.talks, 'comment')}>${icon('message', 12)}${item.talks}</span>` : nothing}
      ${item.kind === 'issue' ? people(item.people, 2) : nothing}
    </div>
    ${item.labels.length ? html`<div class="row-labels" title=${item.labels.map(({ name }) => name).join(', ')}>${item.labels.slice(0, FEW).map(({ name, color }) => html`<span><i style=${`background:#${color}`}></i>${name}</span>`)}${item.labels.length > FEW ? html`<em>+${item.labels.length - FEW}</em>` : nothing}</div>` : nothing}`
}

function milestoneRow(item) {
  const all = item.open + item.done
  const late = item.state === 'open' && / late$/.test(due(item.due))
  return html`${mark(item)}
    <div class="row-title">${titled(item.title)}<span class="row-by" ?data-late=${late}>${item.state === 'closed' ? 'done' : due(item.due) || 'no day set'}</span></div>
    <div class="row-meta"><span class="bar" role="img" aria-label=${`${item.done} of ${all} done`}><i style=${`width:${all ? (item.done / all) * 100 : 0}%`}></i></span><span class="row-by">${item.done} of ${all}</span></div>`
}

function none(page, list) {
  const { desk } = page
  const what = TITLES[list.kind].toLowerCase()
  const { query } = list
  if (list.kind === 'milestone') return html`<fd-empty heading=${list.text ? 'No milestone has these words' : `No ${list.state} milestones`} description=${list.text || list.state === 'closed' ? '' : 'A milestone gathers what is to be done by a day.'}></fd-empty>`
  if (!list.text.trim()) return html`<fd-empty heading=${`No ${list.state === 'open' ? 'open' : 'closed'} ${what}`} description=${list.state === 'open' ? (list.kind === 'pr' ? 'Nothing waits to be merged.' : 'Nothing is left to do.') : ''}></fd-empty>`
  if (list.busy) return html`<div class="row" data-wait>${wait([70, 44], 'Looking on GitHub')}</div>`
  if (desk.away()) return html`<div class="none"><fd-empty heading="That is another repository" description=${`The address is about ${desk.away()}.`}></fd-empty>${key('Show all again', () => page.type(''))}</div>`
  return html`<div class="none"><fd-empty heading="Nothing here fits" description=${list.isFound ? 'GitHub’s search found nothing either.' : 'This looked through the titles, people and labels that were read.'}></fd-empty>
    <div class="keys">${only(query) === null ? nothing : key(`Open #${query.number}`, () => page.found(), { icon: 'arrow-right' })}${list.isFound ? nothing : key('Look in the texts too', () => desk.find(), { icon: 'search' })}</div></div>`
}

function foot(page, list, count) {
  const { desk } = page
  const { page: read, isFound } = list
  const typed = list.kind !== 'milestone' && !!list.text.trim()
  if (list.trouble) return unread(page, list.trouble, { title: typed ? 'GitHub’s search did not answer' : 'No more could be read', again: () => (typed && !isFound ? desk.find() : desk.more()) })
  if (!count) return nothing
  if (list.busy && (typed || read.next)) return html`<p class="foot fd-caption" role="status">${typed && !isFound ? 'Looking on GitHub' : 'Reading'}</p>`
  if (typed && !isFound) return html`<div class="foot">${key('Look in the texts too', () => desk.find(), { icon: 'search', variant: 'ghost', keys: 'Enter' })}</div>`
  if (read.next) return html`<div class="foot">${key(`Show more of the ${read.total.toLocaleString('en')}`, () => desk.more(), { variant: 'ghost' })}</div>`
  return isFound ? html`<p class="foot fd-caption">All that GitHub’s search found</p>` : nothing
}
