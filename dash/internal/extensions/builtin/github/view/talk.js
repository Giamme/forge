// talk.js: a pull request's or an issue's conversation: its description, what was said and done since, and the
// field to answer in.
import { html, nothing, repeat } from '../~kit/html.js'
import { asShown } from '../hub/shown.js'
import { aboutOf } from '../hub/suggest.js'
import { quoted, talkOf } from '../hub/talk.js'
import { cutTo, firstLine, plural } from '../hub/words.js'
import { commit, icon, key, label, tool, unread, wait, when, who } from './bits.js'
import { hunkOf } from './changes.js'
import { mergeBox } from './merge.js'
import { prose } from './prose.js'
import { writer } from './write.js'

const LONG = 40 // entries that show without asking

// editId is the id of the field in place of a text that is there.
export const editId = (id) => `editing-${String(id).replace(' ', '-')}`

export function talkPane(page, item) {
  const { me } = page.desk
  const entries = talkOf(item)
  const all = entries.length <= LONG || page.on(`all ${item.kind} ${item.number}`)
  const shown = all ? entries : entries.slice(-LONG + 10)
  const again = () => page.desk.load(item, { again: true })
  const since = page.looked.since(item)
  const fresh = since ? shown.filter((entry) => entry.at > since && entry.who !== me) : []
  return html`<div class="talk">
    ${shown.indexOf(fresh[0]) > 1 ? html`<button type="button" class="fd-key to-fresh" data-size="small" @click=${() => document.getElementById('fresh')?.scrollIntoView({ block: 'start', behavior: 'smooth' })}>${icon('arrow-down', 13)}${fresh.length} new since you looked</button>` : nothing}
    ${said(page, item, { id: `body-${item.number}`, who: item.author, at: item.created, body: item.body, likes: item.likes, mine: item.can?.write || item.mine, opening: true })}
    ${all ? earlier(page, item) : html`<button type="button" class="fd-key earlier" data-size="small" @click=${() => page.flag(`all ${item.kind} ${item.number}`, true)}>${icon('chevrons-up-down', 13)}Show the ${entries.length - shown.length} before</button>`}
    ${repeat(shown, (entry, i) => `${entry.what} ${entry.id ?? entry.at} ${entry.say ?? i}`, (entry) => html`${entry === fresh[0] ? html`<div class="fresh" id="fresh" role="separator"><span>New since you looked</span></div>` : nothing}${ENTRIES[entry.what](page, item, entry)}`)}
    ${item.events === null ? wait([40, 56], 'Reading what happened') : nothing}
    ${item.lacks.threads ? unread(page, item.lacks.threads, { title: 'What was said on its lines could not be read', again }) : item.lacks.events ? unread(page, item.lacks.events, { title: 'What happened to it could not be read', again }) : nothing}
    ${item.kind === 'pr' ? mergeBox(page, item) : nothing}
    ${answer(page, item)}
  </div>`
}

// earlier is the key for the part of a long conversation that was not read yet.
function earlier(page, item) {
  const { desk } = page
  if (!item.before.comments && !item.before.reviews) return nothing
  const rest = item.said - item.comments.length
  const { further } = desk.stateOf(item)
  return html`<button type="button" class="fd-key earlier" data-size="small" ?disabled=${further} @click=${() => desk.earlier(item)}>${icon('chevrons-up-down', 13)}${further ? 'Reading what was said before' : rest > 0 ? html`Show earlier comments, ${rest.toLocaleString('en')} before these` : 'Show what was said before'}</button>`
}

// ---- one thing that was said

function said(page, item, entry) {
  const { desk } = page
  const editing = page.editing[entry.id]
  const ticks = entry.opening && entry.mine && !desk.locked && ((event) => page.act('body', { number: String(item.number), body: event.detail.text }))
  if (entry.hidden && !page.on(`hidden ${entry.id}`)) return html`<div class="event"><span>${icon('eye-off', 14)}</span><p>A comment of <b>${entry.who}</b> is hidden: ${entry.hidden}. <button type="button" class="words" @click=${() => page.flag(`hidden ${entry.id}`, true)}>Show it</button></p></div>`
  const more = tool('ellipsis', 'More', (event) => sayMenu(page, item, entry, event.currentTarget), { size: 15 })
  const words = html`${editing ? editor(page, item, entry, editing) : entry.body.trim() ? prose(page, entry.body, { task: ticks || null }) : html`<p class="fd-caption">${entry.opening ? 'No description.' : 'No words.'}</p>`}
    ${entry.likes?.length ? html`<div class="likes">${entry.likes.map(({ sign, n }) => html`<span>${sign} ${n}</span>`)}</div>` : nothing}`
  // Who opened it, and when, stands over the page.
  if (entry.opening) return html`<article class="opening" id=${`say-${entry.id}`} aria-label="The description">${words}${editing ? nothing : more}</article>`
  return html`<article class="say" id=${`say-${entry.id}`}>
    ${who(entry.who)}
    <div>
      <header><b>${entry.who}</b><span>${when(entry.at)}</span>${entry.edited ? html`<span>edited</span>` : nothing}${entry.who === item.author ? html`<fd-badge>author</fd-badge>` : nothing}<span class="fd-spacer"></span>${editing ? nothing : more}</header>
      ${words}
    </div>
  </article>`
}

function sayMenu(page, item, entry, at) {
  const { desk, forge } = page
  const mine = (entry.opening ? entry.mine : entry.mine || desk.repo.helps) && !desk.locked
  const words = !!entry.body.trim()
  forge.menu(at, [
    words && !shut(page, item) && { title: 'Quote it in an answer', icon: 'message-square-text', run: () => page.quote(item, quoted(entry.body)) },
    words && { title: 'Copy its words', icon: 'copy', run: () => page.copy(entry.body) },
    { title: 'Copy the link', icon: 'link', run: () => page.copy(entry.url || item.url) },
    { title: 'Open on GitHub', icon: 'external-link', run: () => page.visit(entry.url || item.url) },
    { title: 'Ask the maintainer about it', icon: 'bot', run: () => page.ask(`About what ${entry.who} wrote on #${item.number}:\n\n${quoted(cutTo(asShown(entry.body).trim(), 4000))}`) },
    mine && null,
    mine && { title: entry.opening ? 'Edit the description' : 'Edit', icon: 'pencil', run: () => page.edit(entry.id, { text: entry.body, was: entry.body }) },
    mine && !entry.opening && { title: 'Delete', icon: 'trash', danger: true, run: () => page.act('comment-delete', { host: desk.repo.host, repo: desk.repo.slug, where: entry.thread ? 'pulls' : 'issues', comment: String(entry.number) }, 'The comment is gone') },
  ])
}

// editor is the field in place of a text that is there: text is what stands in it, was what it began with.
function editor(page, item, entry, { text, was }) {
  const { desk } = page
  const { id } = entry
  const save = async () => {
    const where = { host: desk.repo.host, repo: desk.repo.slug, where: entry.thread ? 'pulls' : 'issues', comment: String(entry.number) }
    const done = entry.opening ? await page.act('body', { number: String(item.number), body: text }, 'The description is changed') : await page.act('comment-edit', { ...where, body: text }, 'The comment is changed')
    if (done !== null) page.edit(id, null, item)
  }
  return writer(page, {
    id: editId(id),
    value: text,
    label: entry.opening ? 'The description' : 'The comment',
    typed: (next) => page.edit(id, { text: next, was }),
    send: save,
    leave: () => page.edit(id, null),
    was,
    note: entry.body.trim() === was.trim() ? nothing : html`<span class="fd-caption">Somebody changed it since you began. Yours takes its place.</span>`,
    keys: html`${key('Cancel', () => page.edit(id, null), { variant: 'ghost' })}${key('Save', save, { variant: 'primary', disabled: text === entry.body || (!entry.opening && !text.trim()), keys: 'Ctrl Enter' })}`,
  })
}

// ---- what happened

const past = (at) => html`<span class="past">${when(at)}</span>`
const line = (name, words, tone) => html`<div class="event" data-tone=${tone ?? nothing}><span>${icon(name, 14)}</span><p>${words}</p></div>`

const about = (page, one) => html`<button type="button" class="words" title=${one.away ? `${one.title}\nOpens on GitHub` : one.title} @click=${() => (one.away ? page.visit(one.url) : page.openNumber(one.number, one.pr ? 'pr' : 'issue'))}>${one.away}#${one.number} ${one.title}</button>`

function happened(page, _item, entry) {
  const labels = entry.labels ?? (entry.label ? [{ say: entry.say, label: entry.label }] : null)
  const groups = labels && ['added', 'took off'].map((say) => [say, labels.filter((one) => one.say === say)]).filter(([, own]) => own.length)
  return line(entry.icon, html`<b>${entry.who}</b> ${groups ? groups.map(([say, own], i) => html`${i ? ' and ' : ''}${say} ${own.map((one) => label(one.label))}`) : entry.say}${entry.from ? html` from <s>${entry.from}</s> to <b>${entry.to}</b>` : nothing}${entry.about ? html` ${/^closed/.test(entry.say) ? 'with ' : ''}${about(page, entry.about)}` : entry.sha ? html` in ${commit(entry.sha)}` : nothing}${past(entry.at)}`, entry.tone)
}

function pushed(page, item, { who: by, at, commits }) {
  const open = commits.length <= 6 || page.on(`commits ${commits[0].sha}`)
  return html`<div class="event"><span>${icon('git-commit-horizontal', 14)}</span><div>
    <p><b>${by}</b> pushed ${plural(commits.length, 'commit')}${past(at)}</p>
    <ul class="pushed">${(open ? commits : commits.slice(-5)).map((one) => html`<li><button type="button" class="words" title="See what it changes" @click=${() => page.commit(one.sha)}>${one.title}</button>${commit(one.sha)}</li>`)}</ul>
    ${open ? nothing : html`<button type="button" class="words" @click=${() => page.flag(`commits ${commits[0].sha}`, true)}>and ${commits.length - 5} before</button>`}
  </div></div>`
}

const VERDICTS = { approved: ['circle-check', 'approved the changes', 'open'], changes: ['circle-x', 'asked for changes', 'closed'], comment: ['eye', 'looked at the changes', null], dismissed: ['circle-slash', 'gave a verdict that was set aside', null] }

function reviewed(page, item, entry) {
  const [name, words, tone] = VERDICTS[entry.state] ?? VERDICTS.comment
  if (!entry.body.trim() && !entry.threads.length) return line(name, html`<b>${entry.who}</b> ${words}${past(entry.at)}`, tone)
  return html`<article class="say">
    ${who(entry.who)}
    <div>
      <header><b>${entry.who}</b><span class="verdict" data-tone=${tone ?? nothing}>${icon(name, 14)}${words}</span><span>${when(entry.at)}</span></header>
      ${entry.body.trim() ? prose(page, entry.body) : nothing}
      ${entry.threads.length ? html`<div class="review">${entry.threads.map((one) => thread(page, item, one))}</div>` : nothing}
    </div>
  </article>`
}

// ---- a conversation on a line

export function thread(page, item, one, { inline = false } = {}) {
  const { desk } = page
  const id = `thread ${one.id}`
  const open = page.on(id) !== !one.done // what is resolved starts folded
  const draft = desk.drafts.get(id)
  const on = one.whole || one.side === 'old' ? null : () => aboutOf(one) // GitHub takes a suggestion for lines that are there
  const where = one.whole ? 'the whole file' : one.old ? `line ${one.was}, in an older version` : one.from && one.from !== one.line ? `lines ${one.from} to ${one.line}` : `line ${one.line}`
  const send = async () => {
    const body = desk.drafts.get(id).text?.trim()
    if (!body) return
    const done = await page.act('thread-reply', { host: desk.repo.host, repo: desk.repo.slug, number: String(item.number), comment: String(one.comments[0].number), body }, 'The answer is sent')
    if (done !== null) leave()
  }
  const leave = () => (desk.drafts.drop(id), page.flag(`reply ${one.id}`, false))
  const settle = () => page.act(one.done ? 'thread-reopen' : 'thread-resolve', { host: desk.repo.host, thread: one.id }, one.done ? 'The conversation is open again' : 'The conversation is resolved')
  return html`<section class="thread" id=${inline ? nothing : `thread-${one.id}`} aria-label=${`A conversation on ${one.path}`} ?data-done=${one.done}>
    <header>
      <button type="button" class="fold" aria-expanded=${open} aria-label=${open ? 'Fold the conversation' : 'Open the conversation'} @click=${() => page.flag(id, !page.on(id))}>${icon(open ? 'chevron-down' : 'chevron-right', 14)}</button>
      ${inline ? html`<b>${one.done ? 'Resolved' : 'A conversation'}</b>` : html`<button type="button" class="words path" title="See it in the changes" @click=${() => page.toLine(one)}>${one.path}</button>`}
      <span>${where}</span><span class="fd-spacer"></span>
      ${one.done ? html`<span class="settled">${icon('check', 13)}resolved by ${one.by ?? 'someone'}</span>` : nothing}
    </header>
    ${open ? html`
      ${inline ? nothing : hunkOf(one)}
      ${one.comments.map((comment) => answered(page, item, { ...comment, id: `line ${comment.number}`, thread: true, on }))}
      ${one.more ? html`<p class="fd-caption one">${key(`${plural(one.more, 'answer')} more on GitHub`, () => page.visit(one.comments[0].url), { variant: 'ghost', icon: 'external-link' })}</p>` : nothing}
      ${desk.locked ? nothing : html`<footer>
        ${page.on(`reply ${one.id}`) || draft.text
          ? writer(page, { id: `reply-${one.id}`, value: draft.text ?? '', label: 'Your answer', placeholder: 'Your answer', small: true, on: one.old ? null : on, typed: (next) => (desk.drafts.set(id, { text: next }), page.draw()), send, leave, keys: html`${key('Cancel', leave, { variant: 'ghost' })}${key('Answer', send, { variant: 'primary', disabled: !draft.text?.trim(), keys: 'Ctrl Enter' })}` })
          : html`${one.can.reply ? key('Answer', () => page.flag(`reply ${one.id}`, true, `reply-${one.id}`), { icon: 'message' }) : nothing}${(one.done ? one.can.reopen : one.can.close) ? key(one.done ? 'Reopen' : 'Resolve', settle, { icon: one.done ? 'undo' : 'check', variant: 'ghost' }) : nothing}`}
      </footer>`}` : html`<p class="fd-caption one">${one.comments[0]?.who}: ${firstLine(one.comments[0]?.body)}</p>`}
  </section>`
}

const answered = (page, item, entry) => html`<div class="answer">${who(entry.who, { small: true })}<div>${page.editing[entry.id]
  ? editor(page, item, entry, page.editing[entry.id])
  : html`<header><b>${entry.who}</b><span>${when(entry.at)}</span><span class="fd-spacer"></span>${tool('ellipsis', 'More', (event) => sayMenu(page, item, entry, event.currentTarget), { size: 14 })}</header>${prose(page, entry.body, { on: entry.on })}`}</div></div>`

const ENTRIES = {
  comment: said,
  event: happened,
  commits: pushed,
  review: reviewed,
  threads: (page, item, entry) => html`<div class="say"><span></span><div class="review">${entry.threads.map((one) => thread(page, item, one))}</div></div>`,
}

// ---- the answer

// shut says why the person can say nothing more there, where that is so.
const shut = ({ desk }, item) => desk.locked ?? (item.locked && !desk.repo.writes ? 'Its conversation is locked: only those who may write to the repository can answer.' : null)

function answer(page, item) {
  const { desk } = page
  if (shut(page, item)) return html`<p class="fd-caption locked">${shut(page, item)}</p>`
  const { text: value = '', by } = desk.draftOf(item)
  const words = value.trim()
  const noun = item.kind
  const number = String(item.number)
  const ended = item.state !== 'open' && item.state !== 'draft'
  const may = item.can?.write || item.mine
  const sent = (done) => done !== null && desk.drafts.drop(number, { text: '', by: null }).then(() => page.draw())
  const send = async () => words && sent(await page.act('comment', { noun, number, body: words }, 'The comment is sent'))
  const close = async (reason = 'completed') => sent(await page.act(noun === 'pr' ? 'pr-close' : 'issue-close', noun === 'pr' ? { number, comment: words } : { number, reason, comment: words }, 'It is closed'))
  const reopen = () => page.act('reopen', { noun, number }, 'It is open again')
  const keys = html`
    ${!may || item.state === 'merged' ? nothing : ended ? key('Reopen', reopen, { variant: 'ghost' }) : noun === 'pr' ? key(words ? 'Close with this comment' : 'Close', () => close(), { variant: 'ghost' }) : key(words ? 'Close with this comment' : 'Close', (event) => page.forge.menu(event, [{ title: 'As done', icon: 'circle-check', run: () => close('completed') }, { title: 'As not planned', icon: 'circle-slash', run: () => close('not planned') }]), { variant: 'ghost', menu: true })}
    ${key('Comment', send, { variant: 'primary', disabled: !words, keys: 'Ctrl Enter' })}`
  return html`<div class="say" id="answer">${desk.me ? who(desk.me) : html`<span></span>`}${writer(page, {
    id: 'comment',
    value,
    label: `A comment on #${number}`,
    placeholder: 'What do you want to say? @ names a person, # an issue.',
    typed: (next) => {
      desk.drafts.set(number, { text: next, by: null })
      page.draw()
    },
    send,
    keys,
    note: by ? html`<span class="fd-caption">${icon('bot', 13)} Written by ${by}. Read it before you send it.</span>` : html`${key('Write it with the maintainer', () => page.ask(`Write an answer for #${number} (${item.title}) as a draft in the page.`), { icon: 'bot', variant: 'ghost' })}`,
  })}</div>`
}
