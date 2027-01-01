// writer.js: what shows of the Writer in what is read: what it asks, where the answer matters, and that it is at work; and
// what stands in place of a change that has no name yet.
import { html, nothing } from '../~kit/html.js'
import { lackOf, unnamedStand } from '../desk/stands.js'
import { lower } from '../desk/words.js'
import { bare, key, link, pill, tool } from './bits.js'
import { headRow, reading, steps } from './head.js'
import { said } from './said.js'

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

// begunPane stands in place of a change that somebody asked for, until the Writer has given it a name. It looks as the
// change will, so that nothing jumps then.
export function begunPane(page, { talk, words }) {
  const one = page.desk.writer.unnamed({ talk, words })
  const { asks } = one
  const stand = unnamedStand(one)
  const open = key(asks.length ? 'Answer it' : 'Open the chat', () => page.chat('open', { talk }), { icon: asks.length ? 'message-circle' : 'sparkles', variant: asks.length ? 'primary' : undefined, small: false, id: 'main-key' })
  return html`${headRow(page, 'scroll-text', 'no name yet', open)}
    <div class="top"><h1>A new change</h1><div class="top-line">${pill(stand.lamp, stand.word)}<p>${stand.says}</p></div></div>
    ${steps(stand)}
    ${reading(html`<section class="in-words"><h2>In your words</h2><div class="lead">${said(words)}</div></section>${asks.flatMap((ask) => ask.questions.map((one) => question(page, ask, one)))}`)}`
}
