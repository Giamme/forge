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

// tasks are the steps under their headings. small is for a narrow column beside something else. how says what became of one
// since an earlier time (read/since.js).
export const tasks = (groups, { small = false, said = false } = {}) => html`<div class="tasks" data-small=${small || nothing}>
  ${groups.map(({ title, tasks: own, path }, i) => html`<section data-said=${said ? path : nothing}>
    ${title || (i && groups[i - 1].path !== path) ? html`<h3>${title ? inline(title) : path}</h3>` : nothing}
    <ul>${own.map((one) => html`<li data-done=${one.done || nothing} data-how=${one.how ?? nothing}>${one.done ? icon('check', 14) : html`<i class="box"></i>`}<span class="aloud">${SINCE[one.how] ?? ''}${one.done ? 'Done:' : 'To do:'}</span><span class="mono" data-aside>${one.n}</span><span>${words(one)}</span></li>`)}</ul>
  </section>`)}
</div>`
