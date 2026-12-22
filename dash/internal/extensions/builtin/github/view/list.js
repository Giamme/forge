// list.js: the pane at the left: pull requests, issues or milestones, with what finds, narrows and orders them.
import { html, live, nothing, repeat } from '../~kit/html.js'
import { facets, GROUPS, SORTS, termText, textOf, withTerm } from '../hub/filter.js'
import { due, plural } from '../hub/words.js'
import { checksLamp, counted, icon, label, mark, people, tool, trouble, wait, when } from './bits.js'

const TITLES = { pr: 'Pull requests', issue: 'Issues', milestone: 'Milestones' }
const HINTS = { pr: 'Find, or author:june', issue: 'Find, or label:bug', milestone: 'Find a milestone' }

export function listPane(page) {
  const { desk } = page
  const { section } = desk
  const list = desk.lists[section]
  return html`${head(page)}
    <div class="sections"><fd-segmented label="What to list" .options=${Object.entries(TITLES).filter(([id]) => id !== 'issue' || desk.repo?.issues !== false).map(([value, title], i) => ({ value, title: desk.counts[value] ? `${title} ${desk.counts[value]}` : title, keys: String(i + 1) }))} .value=${live(section)} @change=${({ detail }) => page.show(detail.value)}></fd-segmented></div>
    <div class="find">
      <fd-search id="find" label=${`Find in the ${TITLES[section].toLowerCase()}`} placeholder=${HINTS[section]} .value=${live(list.text)} @input=${({ detail }) => page.type(detail.value)} @change=${() => desk.find()} @keydown=${(event) => page.finding(event)}></fd-search>
      ${section === 'milestone' ? nothing : tool('funnel', 'Narrow the list', (event) => narrow(page, event.currentTarget), { on: list.query.terms.length > 0, size: 14 })}
      ${section === 'milestone' ? nothing : tool('arrow-up-down', 'Order and groups', (event) => order(page, event.currentTarget), { size: 14 })}
    </div>
    ${narrowed(page, list)}
    ${rows(page, list)}`
}

function head(page) {
  const { desk } = page
  const { repo } = desk
  return html`<div class="fd-pane-head">
    <button type="button" class="repo" aria-haspopup="menu" @click=${(event) => page.repoMenu(event.currentTarget)}>${icon(repo?.hidden ? 'lock' : 'folder-git-2', 14)}<b>${repo ? repo.name : desk.project?.name ?? 'GitHub'}</b>${icon('chevrons-up-down', 13)}</button>
    <span class="fd-spacer"></span>
    ${desk.busy ? html`<span class="turning" role="status" aria-label="Reading from GitHub">${icon('refresh-cw', 14)}</span>` : tool('refresh-cw', desk.at ? `Refresh (${agoOf(desk.at)})` : 'Refresh', () => desk.refresh(), { keys: 'R', size: 14, disabled: !desk.project })}
    ${tool('plus', 'New', (event) => page.newMenu(event.currentTarget), { size: 16, disabled: !repo || desk.readOnly })}
  </div>`
}
const agoOf = (at) => (Date.now() - at < 60_000 ? 'read just now' : `read ${Math.round((Date.now() - at) / 60_000)} min ago`)

// ---- narrowing and ordering

const WAYS = {
  pr: [['Waits for my review', { key: 'review-requested', value: '@me' }, 'eye'], ['Mine', { key: 'author', value: '@me' }, 'user'], ['A check failed', { key: 'status', value: 'failure' }, 'circle-x'], ['Approved', { key: 'review', value: 'approved' }, 'circle-check'], ['Drafts', { key: 'is', value: 'draft' }, 'git-pull-request-draft']],
  issue: [['Mine to do', { key: 'assignee', value: '@me' }, 'user'], ['I opened it', { key: 'author', value: '@me' }, 'message'], ['Nobody has it', { key: 'no', value: 'assignee' }, 'circle-dashed'], ['No milestone', { key: 'no', value: 'milestone' }, 'milestone']],
}

function narrow(page, at) {
  const { desk } = page
  const { section } = desk
  const list = desk.lists[section]
  const has = (term) => list.query.terms.some((one) => one.key === term.key && one.value.toLowerCase() === term.value.toLowerCase())
  const put = (term, single) => page.type(textOf(withTerm(list.query, term, { single })))
  const items = list.page?.items ?? []
  const menu = (key, title, name, single) => {
    const all = facets(items, key).slice(0, 40)
    return { title, icon: name, disabled: !all.length, items: all.map(({ value, n }) => ({ title: `${value}  ${n}`, checked: has({ key, value }), run: () => put({ key, value }, single) })) }
  }
  page.forge.menu(at, [
    ...WAYS[section].map(([title, term, name]) => ({ title, icon: name, checked: has(term), run: () => put(term) })),
    null,
    menu('label', 'Label', 'tag', false),
    menu('author', 'Author', 'user', true),
    menu('assignee', 'Assignee', 'users', true),
    menu('milestone', 'Milestone', 'milestone', true),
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
  if (!read) {
    if (list.trouble) return trouble(list.trouble, { title: 'The list could not be read', again: () => desk.need() })
    return html`<div class="fd-scroll">${[0, 1, 2, 3, 4, 5].map((i) => html`<div class="row" data-wait>${wait([84 - i * 7, 46 + ((i * 13) % 20)], 'Reading the list')}</div>`)}</div>`
  }
  const current = desk.shown && !desk.shown.form ? desk.shown : null
  const active = page.inOrder().some((item) => isAt(item, current)) ? `row-${current.kind}-${current.number}` : nothing
  return html`<div class="fd-scroll">
    ${count ? html`<div class="rows" id="rows" role="listbox" tabindex="0" aria-label=${TITLES[list.kind]} aria-activedescendant=${active} aria-busy=${busy ? 'true' : 'false'} @keydown=${(event) => page.move(event)}>${grouped(page, list, groups, current)}</div>` : none(page, list)}
    ${foot(page, list, count)}
  </div>`
}

const grouped = (page, list, groups, current) =>
  repeat(groups, (group) => group.id, (group) => {
    const shut = !!group.title && !!page.kept.folded[`${list.kind} ${group.id}`]
    return html`<div role="group" aria-label=${group.title || TITLES[list.kind]}>
      ${group.title ? html`<div class="group" role="presentation" ?data-shut=${shut} @click=${() => page.fold(`${list.kind} ${group.id}`)}>${icon(shut ? 'chevron-right' : 'chevron-down', 13)}${group.lamp ? html`<fd-lamp state=${group.lamp} decorative></fd-lamp>` : nothing}<b>${group.title}</b>${counted(group.items.length)}</div>` : nothing}
      ${shut ? nothing : repeat(group.items, (item) => item.number, (item) => row(page, item, current))}
    </div>`
  })

const isAt = (item, current) => !!current && current.kind === item.kind && current.number === item.number

function row(page, item, current) {
  const at = isAt(item, current)
  return html`<div class="row" id=${`row-${item.kind}-${item.number}`} role="option" aria-selected=${at} @click=${() => page.open(item)} @contextmenu=${(event) => page.itemMenu(event, item)}>${item.kind === 'milestone' ? milestoneRow(item) : itemRow(page, item)}</div>`
}

function itemRow(page, item) {
  const wrote = page.desk.hasDraft(item)
  return html`${mark(item)}
    <div class="row-title"><b>${item.title}</b>${item.kind === 'pr' ? checksLamp(item.state === 'merged' ? 'off' : item.lamp) : nothing}</div>
    <div class="row-meta">
      <span class="row-by">#${item.number} · ${item.author} · ${when(item.at)}</span>
      ${wrote ? html`<span class="wrote" title="You wrote something and did not send it">${icon('pencil', 12)}</span>` : nothing}
      ${item.talks ? html`<span class="talks" title=${plural(item.talks, 'comment')}>${icon('message', 12)}${item.talks}</span>` : nothing}
      ${item.kind === 'issue' ? people(item.people, 2) : nothing}
    </div>
    ${item.labels.length ? html`<div class="row-labels">${item.labels.slice(0, 4).map(label)}${item.labels.length > 4 ? html`<span class="label">+${item.labels.length - 4}</span>` : nothing}</div>` : nothing}`
}

function milestoneRow(item) {
  const all = item.open + item.done
  const late = item.state === 'open' && / late$/.test(due(item.due))
  return html`${mark(item)}
    <div class="row-title"><b>${item.title}</b><span class="row-by" ?data-late=${late}>${item.state === 'closed' ? 'done' : due(item.due) || 'no day set'}</span></div>
    <div class="row-meta"><span class="bar" role="img" aria-label=${`${item.done} of ${all} done`}><i style=${`width:${all ? (item.done / all) * 100 : 0}%`}></i></span><span class="row-by">${item.done} of ${all}</span></div>`
}

function none(page, list) {
  const { desk } = page
  const what = TITLES[list.kind].toLowerCase()
  if (list.kind === 'milestone') return html`<fd-empty heading=${list.text ? 'No milestone has these words' : `No ${list.state} milestones`} description=${list.text || list.state === 'closed' ? '' : 'A milestone gathers what is to be done by a day.'}></fd-empty>`
  if (!list.text.trim()) return html`<fd-empty heading=${`No ${list.state === 'open' ? 'open' : 'closed'} ${what}`} description=${list.state === 'open' ? (list.kind === 'pr' ? 'Nothing waits to be merged.' : 'Nothing is left to do.') : ''}></fd-empty>`
  return html`<div class="none"><fd-empty heading="Nothing here fits" description=${list.page === list.found ? 'GitHub found nothing either.' : 'This looked through the titles, people and labels that were read.'}></fd-empty>${list.page === list.found ? nothing : html`<button type="button" class="fd-key" data-size="small" ?disabled=${list.busy} @click=${() => desk.find()}>${icon('search', 13)}Ask GitHub’s own search</button>`}</div>`
}

function foot(page, list, count) {
  const { desk } = page
  const { page: read } = list
  const found = read === list.found
  if (list.trouble) return trouble(list.trouble, { title: 'No more could be read', again: () => (found || !list.text ? desk.more() : desk.find()) })
  if (read.next) return html`<div class="foot"><button type="button" class="fd-key" data-variant="ghost" data-size="small" ?disabled=${list.busy} @click=${() => desk.more()}>${list.busy ? 'Reading' : `Show more of the ${read.total.toLocaleString('en')}`}</button></div>`
  if (list.kind !== 'milestone' && list.text.trim() && !found && count) return html`<div class="foot"><button type="button" class="fd-key" data-variant="ghost" data-size="small" ?disabled=${list.busy} data-keys="Enter" @click=${() => desk.find()}>${icon('search', 13)}Look in the texts too</button></div>`
  return found ? html`<p class="foot fd-caption">What GitHub’s search found</p>` : nothing
}
