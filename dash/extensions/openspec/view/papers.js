// papers.js: the other files of a change as they are read: its proposal and its design, and its tasks with those that are
// done.
import { html, nothing } from '../~kit/html.js'
import { fits } from '../read/ways.js'
import { upper } from '../desk/words.js'
import { icon } from './bits.js'
import { inline } from './said.js'

// calledPaper names a file as a tab does: Proposal of proposal.md.
export const calledPaper = (path) => upper(path.replace(/\.md$/, '').split('/').at(-1).replace(/[-_]+/g, ' '))

// papersOf are the files of a change that are read as text. Its tasks have a tab of their own.
export const papersOf = (change) => change.papers.filter((path) => !change.tracks.some((own) => fits(own, path)))

// paper is a file as it is written. Its first heading says what the page says already.
export const paper = (text) => html`<fd-markdown class="paper" .text=${text.replace(/^\ufeff?\s*# .*\n?/, '')}></fd-markdown>`

// tasks are the steps under their headings. at is the group somebody works in now, where that is known.
export const tasks = (groups, { small = false } = {}) => html`<div class="tasks" data-small=${small || nothing}>
  ${groups.map(({ title, tasks: own, path }, i) => html`<section>
    ${title || (i && groups[i - 1].path !== path) ? html`<h3>${title ? inline(title) : path}</h3>` : nothing}
    <ul>${own.map(({ n, text, done }) => html`<li data-done=${done || nothing}>${done ? icon('check', 14) : html`<i class="box"></i>`}<span class="fd-sr">${done ? 'Done:' : 'To do:'}</span><span class="mono">${n}</span><span>${inline(text)}</span></li>`)}</ul>
  </section>`)}
</div>`
