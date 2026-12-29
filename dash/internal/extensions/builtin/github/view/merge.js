// merge.js: what stands between an open pull request and its merge, and the key that does it; and the review a
// person gives.
import { html, live, nothing } from '../~kit/html.js'
import { pullLine } from '../hub/behind.js'
import { held, silent, wayInto, waysInto } from '../hub/next.js'
import { placed, spanOf } from '../hub/places.js'
import { openThreads, standOf } from '../hub/talk.js'
import { clip, listed, partly, plural, whole } from '../hub/words.js'
import { icon, key, wait } from './bits.js'
import { writer } from './write.js'

const HOW = {
  squash: ['Squash and merge', 'All its commits become one'],
  merge: ['Merge commit', 'Its commits stay, with one more that joins them'],
  rebase: ['Rebase and merge', 'Its commits go on top, one by one'],
}

// some names the first three of many.
const some = (names) => listed(names.length > 4 ? [...names.slice(0, 3), `${names.length - 3} more`] : names)

// needs names some checks, and says whether the base branch takes a pull request without them.
function needs(base, checks) {
  const it = checks.length === 1 ? 'it' : 'them'
  const needed = checks.filter((check) => check.needed)
  return `${some(checks.map(({ name }) => name))}. ${base} ${needed.length ? `needs ${needed.length === checks.length ? it : some(needed.map(({ name }) => name))} to pass` : `does not need ${it}`}.`
}

// standing is where a pull request stands, a line for each thing that counts: [{lamp, title, about, does}]. Amber is for
// what is at work now; holds says of a line in any other colour but red that it is not merged like this.
function standing(page, pull) {
  const { desk } = page
  const { base, lacks, rules } = pull
  const by = (lamp) => pull.checks.filter((check) => check.lamp === lamp)
  const [failed, running, passed] = ['red', 'amber', 'green'].map(by)
  const review = standOf(pull)
  const quiet = silent(pull)
  const [first] = openThreads(pull)
  const open = openThreads(pull).length
  const talks = open ? `${plural(open, 'conversation')} on its lines ${open === 1 ? 'is' : 'are'} still open` : ''
  const checks = lacks.checks
    ? { lamp: 'hollow-amber', holds: true, title: 'Its checks could not be read', about: lacks.checks.detail }
    : !pull.checks.length
    ? { lamp: 'off', title: 'No checks ran on it' }
    : failed.length
      ? { lamp: 'red', title: `${partly(failed.length, pull.checks.length, 'check')} failed`, about: needs(base, failed) }
      : running.length
        ? { lamp: 'amber', title: `${partly(running.length, pull.checks.length, 'check')} still ${running.length === 1 ? 'runs' : 'run'}`, about: needs(base, running) }
        : passed.length
          ? { lamp: 'green', title: `${whole(passed.length, 'check')} passed` }
          : { lamp: 'off', title: 'Its checks were left out' }
  const lines = [
    { ...review, about: lacks.threads ? 'The conversations on its lines could not be read' : rules.threads ? '' : talks },
    rules.threads && open && { lamp: 'hollow-amber', holds: true, title: talks, about: `${base} needs ${open === 1 ? 'it' : 'them'} to be resolved.`, does: ['Go to the first', () => page.toThread(first)] },
    (pull.checks.length || !quiet.length) && { ...checks, does: pull.checks.length ? ['See the checks', () => page.tab('checks')] : null },
    quiet.length && { lamp: 'hollow-amber', holds: true, title: quiet.length === 1 ? `${quiet[0]} has not reported yet` : `${quiet.length} checks have not reported yet`, about: quiet.length === 1 ? `${base} needs it to pass.` : `${some(quiet)}. ${base} needs them to pass.` },
    pull.conflict || pull.merge.able === 'CONFLICTING'
      ? { lamp: 'red', title: `It conflicts with ${pull.base}`, about: 'The same lines were changed there. They have to be brought together on its branch first.', does: ['Check it out in a terminal', () => page.checkout(pull)] }
      : pull.moving
        ? { lamp: 'amber', title: `GitHub is bringing it up to date with ${base}` }
        : pull.merge.able === 'UNKNOWN'
          ? { lamp: 'amber', title: 'GitHub is still looking for conflicts' }
          : pull.merge.state === 'BEHIND' || pull.can.update
            ? { lamp: 'hollow-amber', holds: pull.merge.state === 'BEHIND', title: `${base} has moved on since`, about: pull.merge.state === 'BEHIND' ? `${base} needs it to be up to date.` : '', does: pull.can.update && !desk.locked ? ['Bring it up to date', () => desk.update(pull)] : null }
            : { lamp: 'green', title: `No conflicts with ${base}` },
  ].filter(Boolean)
  // GitHub knows more rules than are told here, such as signed commits. It says itself which one it is.
  const told = /^(review|changes)$/.test(pull.decision) || quiet.length || (rules.threads && open) || lacks.checks || lacks.threads || [...failed, ...running].some((check) => check.needed)
  if (pull.state === 'open' && pull.merge.state === 'BLOCKED' && !told) lines.push({ lamp: 'hollow-amber', holds: true, title: `A rule of ${base} holds it back`, about: 'GitHub shows which one.', does: ['See it on GitHub', () => page.visit(pull.url)] })
  return lines
}

// asked is how the person merges, and what they write for the commit. A rebase makes none, and a queue writes its own.
// What they picked may be from another repository or another branch, which has other ways.
function asked(page, pull) {
  const how = wayInto(pull, page.desk.repo, page.how)
  const words = how === 'rebase' || pull.queue ? null : page.words
  return { how, words, nameless: !!words && !words.title.trim() }
}

// ready says that nothing stands between it and its merge, as far as the page knows.
export const ready = (page, pull) => !!pull.threads && !!pull.checks && pull.state === 'open' && !pull.auto && pull.queue !== 'in' && !held(pull) && !asked(page, pull).nameless && standing(page, pull).every(({ lamp }) => lamp === 'green' || lamp === 'off')

// merge has GitHub merge it, or later do so by itself. Later is for one that GitHub holds back: gh merges any other at
// once, whatever it is asked.
export async function merge(page, pull, { later = false } = {}) {
  const { how, words } = asked(page, pull)
  const done = await page.act(`pr-merge${later ? '-later' : ''}${words ? '-words' : ''}`, { number: String(pull.number), how, sha: pull.sha, ...(words && { subject: words.title, body: words.body }) }, later ? `GitHub merges #${pull.number} when it is ready` : `#${pull.number} ${pull.queue ? 'goes into the queue' : 'is merged'}`)
  if (done !== null) page.reword(null, pull)
}

export function mergeBox(page, pull) {
  const { desk } = page
  const number = String(pull.number)
  if (pull.state === 'merged') return after(page, pull)
  if (pull.state === 'closed') return nothing
  if (!pull.threads || !pull.checks) return html`<div class="say"><span></span><div>${wait([40, 52, 36], 'Reading where it stands')}</div></div>`
  const lines = standing(page, pull)
  const red = lines.some(({ lamp }) => lamp === 'red')
  const waits = lines.some(({ lamp, holds }) => holds || lamp === 'amber')
  const stopped = held(pull)
  const { how, words, nameless } = asked(page, pull)
  const may = desk.repo.writes && !desk.readOnly
  return html`<div class="say" id="merge"><span class="spot">${icon('git-merge', 15)}</span><section class="stand" tabindex="-1" aria-label="Where it stands">
    <ul>${lines.map(({ lamp, title, about, does }) => html`<li><fd-lamp state=${lamp} decorative></fd-lamp><div><b>${title}</b>${about ? html`<span>${about}</span>` : nothing}</div>${does ? key(does[0], does[1], { variant: 'ghost' }) : nothing}</li>`)}</ul>
    ${!may ? html`<footer class="fd-caption">${desk.locked ?? 'Someone who may write to the repository merges it.'}</footer>` : pull.state === 'draft' ? html`<footer><span class="fd-caption">It is a draft: nobody is asked to review it yet.</span><span class="fd-spacer"></span>${key('Ready for review', () => page.act('pr-ready', { number }, 'It is ready for review'), { variant: 'primary' })}</footer>` : pull.auto ? html`<footer><span class="fd-caption">GitHub merges it once nothing holds it back.</span><span class="fd-spacer"></span>${key('Do not', () => page.act('pr-merge-not', { number }, `#${number} waits for you again`))}</footer>` : pull.queue === 'in' ? html`<footer class="fd-caption">It is in the queue. GitHub merges it when its turn comes.</footer>` : html`
      ${words ? html`<div class="reword"><input id="reword" aria-label="The title of the commit" .value=${live(words.title)} @input=${(event) => page.reword({ ...words, title: event.target.value })} /><textarea aria-label="The text of the commit" rows="4" .value=${live(words.body)} @input=${(event) => page.reword({ ...words, body: event.target.value })}></textarea></div>` : nothing}
      <footer>
        ${pull.queue ? html`<span class="fd-caption">The queue of ${pull.base} says how it is merged.</span>` : html`<button type="button" class="fd-key" data-size="small" data-variant="ghost" aria-haspopup="menu" @click=${(event) => methods(page, pull, how, event.currentTarget)}>${HOW[how][0]}${icon('chevron-down', 13)}</button>`}
        <span class="fd-spacer"></span>
        ${stopped && pull.can.later ? key('Merge when ready', () => merge(page, pull, { later: true }), { tip: 'GitHub merges it once nothing holds it back', variant: red ? undefined : 'primary', disabled: nameless }) : nothing}
        ${key(pull.queue ? 'Put it in the queue' : 'Merge', () => merge(page, pull), { icon: 'git-merge', variant: red || waits || stopped ? undefined : 'primary', disabled: stopped || pull.conflict || nameless })}
      </footer>`}
  </section></div>`
}

function methods(page, pull, how, at) {
  const { words } = page
  const { repo } = page.desk
  const ways = waysInto(pull, repo)
  const own = { title: pull.words?.title || `${pull.title} (#${pull.number})`, body: pull.words?.body ?? '' }
  page.menu(at, [
    ...repo.methods.map((one) => (ways.includes(one) ? { title: `${HOW[one][0]}: ${HOW[one][1].toLowerCase()}`, checked: one === how, run: () => page.choose({ how: one }) } : { title: clip(`${HOW[one][0]}: not into ${pull.base}`, 80), disabled: true })),
    null,
    { title: words ? 'Let GitHub write the commit' : 'Write the commit yourself', icon: 'pencil', disabled: how === 'rebase', run: () => page.reword(words ? null : { ...own, was: `${own.title}\n${own.body}` }, pull) },
  ])
}

// after is what is left to do once it is merged: what it brought is not in the project's own folder yet, and its branch is
// still there.
function after(page, pull) {
  const { desk } = page
  const own = page.behind.branch(desk.gh, pull)
  const gone = pull.events?.some(({ say }) => say === 'deleted the branch')
  const rests = !(gone || pull.fork || !desk.repo.writes || desk.readOnly || pull.events === null || pull.lacks.events)
  if (!own && !rests) return nothing
  return html`<div class="say" id="merged"><span class="spot">${icon('git-merge', 15)}</span><section class="stand">
    ${own ? html`<ul><li><fd-lamp state="hollow-amber" decorative></fd-lamp><div><b>Your own ${own.name} does not have it yet</b><span>A run that starts now would not see it.</span></div>${pullLine(own) && !desk.readOnly ? key('Bring it up to date', () => page.bring(own), { variant: 'primary', tip: 'Opens a terminal with the line typed: read it, and press Enter' }) : nothing}</li></ul>` : nothing}
    ${rests ? html`<footer><span class="fd-caption">Its branch <code>${pull.head}</code> is still on GitHub.</span><span class="fd-spacer"></span>${key('Delete the branch', () => page.act('branch-delete', { host: desk.repo.host, repo: desk.repo.slug, branch: pull.head.split('/').map(encodeURIComponent).join('/') }, 'The branch is gone'), { icon: 'trash' })}</footer>` : nothing}
  </section></div>`
}

// ---- the review a person gives

const VERDICTS = [
  { value: 'COMMENT', title: 'Only comment' },
  { value: 'APPROVE', title: 'Approve' },
  { value: 'REQUEST_CHANGES', title: 'Ask for changes' },
]

export function reviewBox(page, pull) {
  const { desk } = page
  const { review, lines: own = [] } = desk.draftOf(pull)
  const { text = '', verdict = 'COMMENT', by = null } = review ?? {}
  const only = pull.mine ? 'It is your own' : pull.state === 'merged' || pull.state === 'closed' ? `It is ${pull.state} already` : null
  const chosen = only ? 'COMMENT' : verdict
  const files = own.length ? desk.changes(pull).files : null
  const lost = own.filter((one) => files && placed(files, one).lost).length
  const writing = page.writing?.text.trim() ? page.whereIs(page.writing) : null
  const set = (part) => {
    desk.drafts.set(String(pull.number), { review: { text: '', verdict: 'COMMENT', by: null, ...desk.draftOf(pull).review, ...part } })
    page.draw()
  }
  const empty = !own.length && !text.trim() && chosen !== 'APPROVE'
  const wordless = chosen === 'REQUEST_CHANGES' && !text.trim() && !own.length
  const send = async () => {
    if (empty || wordless) return
    const done = await page.review(pull, { verdict: chosen, text, lines: own })
    if (done !== null) page.closeReview()
  }
  return html`<h2>Your review of #${pull.number}</h2>
    ${only ? html`<p class="fd-caption">${only}, so you can only comment on it.</p>` : html`<fd-segmented label="What you think of it" .options=${VERDICTS} .value=${live(chosen)} @change=${({ detail }) => set({ verdict: detail.value })}></fd-segmented>`}
    ${writer(page, { id: 'review', value: text, label: 'What you want to say about all of it', placeholder: chosen === 'APPROVE' ? 'Anything to say with it?' : 'What do you think of it?', small: true, typed: (next) => set({ text: next, by: null }), send })}
    ${lost ? html`<p class="notice">${icon('alert', 14)}<span>${lost === 1 ? '1 comment is on a line that is not in the changes any more. It goes into your words.' : `${lost} comments are on lines that are not in the changes any more. They go into your words.`}</span></p>` : nothing}
    ${writing ? html`<p class="notice">${icon('pencil', 14)}<span>What you typed on ${spanOf(writing)} of ${writing.path.split('/').at(-1)} is not in it yet.</span>${key('Add it', () => (page.addLine(), page.write(null, { stays: true })))}</p>` : nothing}
    <footer>
      ${by ? html`<span class="fd-caption">${icon('bot', 13)} Written by ${by}. Read it first.</span>` : own.length ? html`<button type="button" class="words" @click=${() => (page.closeReview(), page.tab('changes'))}>${own.length > lost ? `With ${plural(own.length - lost, 'comment')} on its lines` : `See ${lost === 1 ? 'it' : 'them'} in the changes`}</button>` : html`<span class="fd-caption">Press the number of a line in the changes to say something about it.</span>`}
      <span class="fd-spacer"></span>
      ${key('Send the review', send, { variant: 'primary', disabled: empty || wordless, keys: 'Ctrl Enter' })}
    </footer>`
}
