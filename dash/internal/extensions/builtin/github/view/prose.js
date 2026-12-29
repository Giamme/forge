// prose.js: what people wrote, as it reads: Markdown with the page's pictures and references. In a comment on lines a
// suggestion shows as the change it would make to them.
import { html, nothing } from '../~kit/html.js'
import { changeOf, partsOf } from '../hub/suggest.js'
import { icon, tool } from './bits.js'
import { fewLines, langOf } from './code.js'

// prose draws a text. task hears a box of a list that was ticked. on answers the lines a comment is about, as
// { path, from, lines }.
export function prose(page, body, { task = null, on = null } = {}) {
  const read = (text) => html`<fd-markdown comment ?tasks=${!!task} .picture=${page.picture} .reference=${page.reference} .link=${page.link} .text=${text} @task=${task ?? nothing}></fd-markdown>`
  return on ? partsOf(body).map(({ text, lines }) => (lines ? suggested(page, lines, on()) : read(text))) : read(body)
}

const suggested = (page, lines, about) => html`<figure class="suggested">
  <figcaption>${icon('file-diff', 13)}Suggested change<span class="fd-spacer"></span>${lines.length ? tool('copy', 'Copy the new lines', () => page.copy(lines.join('\n')), { size: 13 }) : nothing}</figcaption>
  ${fewLines(changeOf(about.lines, lines, about.from), langOf(about.path), 'What it would change')}
</figure>`
