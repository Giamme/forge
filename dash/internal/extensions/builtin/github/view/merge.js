// merge.js: what stands between an open pull request and its merge, and the key that does it; and the review a
// person gives.
import { html, live, nothing } from '../~kit/html.js'
import { openThreads, standOf } from '../hub/talk.js'
import { listed, plural } from '../hub/words.js'
import { icon, key, wait } from './bits.js'
import { writer } from './write.js'

const HOW = {
  squash: ['Squash and merge', 'All its commits become one'],
  merge: ['Merge', 'Its commits stay, with one more that joins them'],
  rebase: ['Rebase and merge', 'Its commits go on top, one by one'],
}

// standing is where a pull request stands, a line for each thing that counts: [{lamp, title, about, does}].
function standing(page, pull) {
  const { desk } = page
  const { lacks } = pull
  const by = (lamp) => pull.checks.filter((check) => check.lamp === lamp)
  const [failed, running, passed] = ['red', 'amber', 'green'].map(by)
  const review = standOf(pull)
  const open = openThreads(pull).length
  const checks = lacks.checks
    ? { lamp: 'amber', title: 'Its checks could not be read', about: lacks.checks.detail }
    : !pull.checks.length
    ? { lamp: 'off', title: 'No checks ran on it' }
    : failed.length
      ? { lamp: 'red', title: `${plural(failed.length, 'check')} of ${pull.checks.length} failed`, about: listed(failed.slice(0, 3).map(({ name }) => name)) }
      : running.length
        ? { lamp: 'amber', title: `${plural(running.length, 'check')} of ${pull.checks.length} still ${running.length === 1 ? 'runs' : 'run'}`, about: listed(running.slice(0, 3).map(({ name }) => name)) }
        : { lamp: 'green', title: passed.length === 1 ? 'The check passed' : `All ${passed.length} checks passed` }
  return [
    { ...review, about: lacks.threads ? 'The conversations on its lines could not be read' : open ? `${plural(open, 'conversation')} on its lines ${open === 1 ? 'is' : 'are'} still open` : '' },
    { ...checks, does: pull.checks.length ? ['See the checks', () => page.tab('checks')] : null },
    pull.conflict || pull.merge.able === 'CONFLICTING'
      ? { lamp: 'red', title: `It conflicts with ${pull.base}`, about: 'The same lines were changed there. They have to be brought together on its branch first.', does: ['Check it out in a terminal', () => page.checkout(pull)] }
      : pull.merge.able === 'UNKNOWN'
        ? { lamp: 'amber', title: 'GitHub is still looking for conflicts' }
        : pull.merge.state === 'BEHIND' || pull.can.update
          ? { lamp: 'hollow-amber', title: `${pull.base} has moved on since`, does: pull.can.update && !desk.readOnly ? ['Bring it up to date', () => page.act('pr-update', { number: String(pull.number) }, 'The branch is up to date')] : null }
          : { lamp: 'green', title: `No conflicts with ${pull.base}` },
  ]
}

// ready says that nothing stands between it and its merge, as far as the page knows.
export const ready = (page, pull) => !!pull.threads && !!pull.checks && pull.state === 'open' && !pull.auto && standing(page, pull).every(({ lamp }) => lamp === 'green' || lamp === 'off')

export async function mergeNow(page, pull) {
  const how = page.how ?? page.desk.repo.method
  const words = page.words?.number === pull.number && how !== 'rebase' ? page.words : null
  const done = await page.act(words ? 'pr-merge-words' : 'pr-merge', { number: String(pull.number), how, sha: pull.sha, ...(words && { subject: words.title, body: words.body }) }, `#${pull.number} is merged`)
  if (done !== null) page.reword(null)
}

export function mergeBox(page, pull) {
  const { desk } = page
  const number = String(pull.number)
  if (pull.state === 'merged') return after(page, pull)
  if (pull.state === 'closed') return nothing
  if (!pull.threads || !pull.checks) return html`<div class="say"><span></span><div>${wait([40, 52, 36], 'Reading where it stands')}</div></div>`
  const lines = standing(page, pull)
  const red = lines.some(({ lamp }) => lamp === 'red')
  const how = page.how ?? desk.repo.method
  const words = page.words?.number === pull.number ? page.words : null
  const may = desk.repo.writes && !desk.readOnly
  const later = () => page.act('pr-merge-later', { number, how }, `GitHub merges #${number} when it is ready`)
  return html`<div class="say" id="merge"><span class="spot">${icon('git-merge', 15)}</span><section class="stand" tabindex="-1" aria-label="Where it stands">
    <ul>${lines.map(({ lamp, title, about, does }) => html`<li><fd-lamp state=${lamp} decorative></fd-lamp><div><b>${title}</b>${about ? html`<span>${about}</span>` : nothing}</div>${does ? key(does[0], does[1], { variant: 'ghost' }) : nothing}</li>`)}</ul>
    ${!may ? html`<footer class="fd-caption">${desk.readOnly ? 'The app was started to look only.' : 'Someone who may write to the repository merges it.'}</footer>` : pull.state === 'draft' ? html`<footer><span class="fd-caption">It is a draft: nobody is asked to review it yet.</span><span class="fd-spacer"></span>${key('Ready for review', () => page.act('pr-ready', { number }, 'It is ready for review'), { variant: 'primary' })}</footer>` : pull.auto ? html`<footer><span class="fd-caption">GitHub merges it when the checks have passed and the reviews are there.</span><span class="fd-spacer"></span>${key('Do not', () => page.act('pr-merge-not', { number }, `#${number} waits for you again`))}</footer>` : html`
      ${words ? html`<div class="reword"><input id="reword" aria-label="The title of the commit" .value=${live(words.title)} @input=${(event) => page.reword({ ...words, title: event.target.value })} /><textarea aria-label="The text of the commit" rows="4" .value=${live(words.body)} @input=${(event) => page.reword({ ...words, body: event.target.value })}></textarea></div>` : nothing}
      <footer>
        <button type="button" class="fd-key" data-size="small" data-variant="ghost" aria-haspopup="menu" @click=${(event) => methods(page, pull, how, event.currentTarget)}>${HOW[how][0]}${icon('chevron-down', 13)}</button>
        <span class="fd-spacer"></span>
        ${lines.some(({ lamp }) => lamp === 'amber' || lamp === 'hollow-amber') && !red ? key('Merge when ready', later, { tip: 'GitHub merges it when the checks have passed and the reviews are there' }) : nothing}
        ${key(pull.queue === 'has' ? 'Put it in the queue' : 'Merge', () => mergeNow(page, pull), { icon: 'git-merge', variant: red ? undefined : 'primary', disabled: pull.conflict || pull.queue === 'in' || (!!words && !words.title.trim()) })}
      </footer>`}
  </section></div>`
}

function methods(page, pull, how, at) {
  const words = page.words?.number === pull.number
  page.forge.menu(at, [
    ...page.desk.repo.methods.map((one) => ({ title: `${HOW[one][0]}: ${HOW[one][1].toLowerCase()}`, checked: one === how, run: () => page.choose({ how: one }) })),
    null,
    { title: words ? 'Let GitHub write the commit' : 'Write the commit yourself', icon: 'pencil', disabled: how === 'rebase', run: () => page.reword(words ? null : { number: pull.number, title: pull.words?.title || `${pull.title} (#${pull.number})`, body: pull.words?.body ?? '' }, 'reword') },
  ])
}

// after is what is left to do once it is merged.
function after(page, pull) {
  const { desk } = page
  const gone = pull.events?.some(({ say }) => say === 'deleted the branch')
  if (gone || pull.fork || !desk.repo.writes || desk.readOnly || pull.events === null || pull.lacks.events) return nothing
  return html`<div class="say"><span class="spot">${icon('git-branch', 15)}</span><section class="stand"><footer><span class="fd-caption">Its branch <code>${pull.head}</code> is still on GitHub.</span><span class="fd-spacer"></span>${key('Delete the branch', () => page.act('branch-delete', { host: desk.repo.host, repo: desk.repo.slug, branch: pull.head.split('/').map(encodeURIComponent).join('/') }, 'The branch is gone'), { icon: 'trash' })}</footer></section></div>`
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
  const { mine } = pull
  const chosen = mine ? 'COMMENT' : verdict
  const set = (part) => {
    desk.drafts.set(String(pull.number), { review: { text, verdict, by, ...part } })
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
    ${mine ? html`<p class="fd-caption">It is your own, so you can only comment on it.</p>` : html`<fd-segmented label="What you think of it" .options=${VERDICTS} .value=${live(chosen)} @change=${({ detail }) => set({ verdict: detail.value })}></fd-segmented>`}
    ${writer(page, { id: 'review', value: text, label: 'What you want to say about all of it', placeholder: chosen === 'APPROVE' ? 'Anything to say with it?' : 'What do you think of it?', small: true, typed: (next) => set({ text: next, by: null }), send })}
    <footer>
      ${by ? html`<span class="fd-caption">${icon('bot', 13)} Written by ${by}. Read it first.</span>` : own.length ? html`<button type="button" class="words" @click=${() => (page.closeReview(), page.tab('changes'))}>With ${plural(own.length, 'comment')} on its lines</button>` : html`<span class="fd-caption">Press the number of a line in the changes to say something about it.</span>`}
      <span class="fd-spacer"></span>
      ${key('Send the review', send, { variant: 'primary', disabled: empty || wordless, keys: 'Ctrl Enter' })}
    </footer>`
}
