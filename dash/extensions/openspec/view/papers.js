// papers.js: the other files of a change as they are read: its proposal and its design, and its tasks with those that are
// done.
import { html, nothing } from '../~kit/html.js'
import { fits } from '../read/ways.js'
import { upper } from '../desk/words.js'
import { icon } from './bits.js'
import { inline, marked } from './said.js'

// calledPaper names a file as a tab does: Proposal of proposal.md.
export const calledPaper = (path) => upper(path.replace(/\.md$/, '').split('/').at(-1).replace(/[-_]+/g, ' '))

// papersOf are the files of a change that are read as text. Its tasks have a tab of their own.
export const papersOf = (change) => change.papers.filter((path) => !change.tracks.some((own) => fits(own, path)))

// withoutTitle is a file without its first heading, which says what the page says already.
export const withoutTitle = (text) => text.replace(/^\ufeff?\s*# .*\n?/, '')
// paper is a file as it is written. path is where it stands in the change, for a comment on its words.
export const paper = (text, path) => html`<fd-markdown class="paper" data-said=${path ?? nothing} .text=${withoutTitle(text)}></fd-markdown>`

const SINCE = { new: 'New, ', other: 'Changed, ', gone: 'Gone, ' }
const words = ({ how, text, was }) => (how === 'new' ? html`<ins>${inline(text)}</ins>` : how === 'gone' ? html`<del>${inline(text)}</del>` : how === 'other' ? marked(was, text) : inline(text))

// box is the one before a task. With tick(task) a press turns it: it is one stop of Tab for all of them, and the arrows go
// from one to the next.
const box = (one, tick, isFirst) => {
  if (!tick) return one.done ? icon('check', 14) : html`<i class="box"></i>`
  return html`<button type="button" class="tick" role="checkbox" aria-checked=${one.done} aria-label=${[one.n, one.text].filter(Boolean).join(' ')} tabindex=${isFirst ? 0 : -1} @click=${() => tick(one)}>${one.done ? icon('check', 13) : nothing}</button>`
}
function upAndDown(event) {
  const by = { ArrowDown: 1, ArrowUp: -1, Home: -Infinity, End: Infinity }[event.key]
  const own = event.target.closest('.tick')
  if (!by || !own) return
  event.preventDefault()
  const all = [...event.currentTarget.querySelectorAll('.tick')]
  const to = all[Math.max(0, Math.min(all.length - 1, all.indexOf(own) + by))]
  for (const one of all) one.tabIndex = one === to ? 0 : -1
  to.focus()
}

// tasks are the steps under their headings. small is for a narrow column beside something else. how says what became of one
// since an earlier time (read/since.js). tick(path, task) turns the box of one.
export const tasks = (groups, { small = false, said = false, tick = null } = {}) => html`<div class="tasks" data-small=${small || nothing} @keydown=${tick ? upAndDown : nothing}>
  ${groups.map(({ title, tasks: own, path }, i) => html`<section data-said=${said ? path : nothing}>
    ${title || (i && groups[i - 1].path !== path) ? html`<h3>${title ? inline(title) : path}</h3>` : nothing}
    <ul>${own.map((one, j) => html`<li data-done=${one.done || nothing} data-how=${one.how ?? nothing}>${box(one, tick && ((task) => tick(path, task)), !i && !j)}<span class="aloud">${SINCE[one.how] ?? ''}${one.done ? 'Done:' : 'To do:'}</span><span class="mono" data-aside>${one.n}</span><span>${words(one)}</span></li>`)}</ul>
  </section>`)}
</div>`
