// writer.js: what shows of the Writer in what is read: what it asks, where the answer matters, and that it is at work; and
// what stands in place of a change that has no name yet.
import { html, nothing } from '../~kit/html.js'
import { lackOf } from '../desk/stands.js'
import { lower } from '../desk/words.js'
import { bare, key, link, tool } from './bits.js'
import { headRow, reading } from './head.js'
import { said } from './said.js'
import { first } from './writing.js'

// question is a line that waits for an answer. It leads to the chat, which has the answers to press.
const question = (page, ask, { question: words }) => html`<div class="asks">
  ${bare('hollow-red')}<p>This waits for your answer: ${link(lower(words), () => page.answer(ask), { tip: 'Answer it in the chat' })}</p>
  ${page.readOnly ? nothing : tool('x', 'Take the question away', () => page.leave(ask), { size: 14 })}
</div>`

// asksIn are the questions about a change that belong to one of its specs; those that name none, or one that the change
// does not touch, come last in the change.
export function asksIn(page, change, spec = null) {
  const own = new Set(change.specs.map((one) => one.spec))
  return page.desk.writer.asksOf(change.name).flatMap((ask) => ask.questions.filter((one) => (own.has(one.spec) ? one.spec : null) === spec).map((one) => question(page, ask, one)))
}

// atWork says that it writes, and what comes next, at the place where that will stand.
export const atWork = (page, change) => (page.desk.writer.on(change.name).works ? html`<div class="asks" data-works role="status">${bare('amber')}<p>The Writer is at work on it. ${lackOf(change)}</p></div>` : nothing)

// begunPane stands in place of a change that somebody asked for, until the Writer has given it a name.
export function begunPane(page, { talk, words }) {
  const { writer } = page.desk
  const asks = writer.asks.filter((ask) => ask.talk === talk && !ask.done)
  const works = writer.going.has(talk)
  const [state, says] = asks.length ? ['hollow-red', 'The Writer asks you something before it begins.'] : works ? ['amber', 'The Writer reads your specs and the code. The change shows here once it has a name.'] : ['off', 'The Writer has answered in the chat, and began no change so far.']
  return html`${headRow(page, 'scroll-text', 'A new change', key('Open the chat', () => page.chat('open', { talk }), { icon: 'sparkles', small: false }))}
    <div class="top"><h1>${first(words)}</h1><div class="top-line"><p>${bare(state)} ${says}</p></div></div>
    ${reading(html`<div class="lead">${said(words)}</div>${asks.flatMap((ask) => ask.questions.map((one) => question(page, ask, one)))}`)}`
}
