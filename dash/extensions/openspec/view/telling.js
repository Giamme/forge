// telling.js: what the page tells the panel beside it, and what it does for that. The page has all that is known of a change;
// the panel (beside.js) shows what it hears over the bus, in this window alone, and says what is pressed there.
import { stateOf } from '../read/comments.js'
import { whereIs } from '../desk/where.js'

// saidOf are the comments on what is open, as the panel shows them.
function saidOf(page) {
  const { desk, commented: change } = page
  if (!change) return { change: null, kind: page.shown?.kind ?? null }
  const { list, wrong } = desk.comments.of(change.name)
  const writer = desk.writer.on(change.name)
  const nameOf = (one) => (desk.comments.isYours(one) ? 'You' : one.by || (one.agent ? 'An AI' : 'Somebody'))
  return {
    change: { name: change.name, title: change.title },
    wrong,
    at: page.at,
    works: writer.works,
    asks: writer.asks.length > 0,
    talk: writer.talk,
    comments: list.map((one) => {
      const { n, words, requirement, text, at, sent, answers } = one
      const { path, line, how } = whereIs(one, change, desk.spec)
      const isYours = desk.comments.isYours(one)
      return {
        n, words, requirement, text, at, how, state: stateOf(one), place: `${path.replace(/^openspec\/changes\/[^/]+\//, '')}${line ? `:${line}` : ''}`,
        by: nameOf(one), isYours, edits: isYours && !answers.length, removes: isYours && !answers.length && !sent,
        answers: answers.map((answer) => ({ by: nameOf(answer), agent: answer.agent, at: answer.at, text: answer.text })),
      }
    }),
  }
}

export class Telling {
  constructor(forge, page) {
    Object.assign(this, { forge, page, told: '' })
  }

  // tell has the panel know how it is now. Who has just come asks for it anew.
  tell({ anew = false } = {}) {
    const { page, forge } = this
    const data = { project: page.desk.project?.id, readOnly: page.readOnly, writes: page.canWrite, ...saidOf(page) }
    const text = JSON.stringify(data)
    if (!anew && text === this.told) return
    this.told = text
    forge.bus.send({ topic: 'beside', data, here: true }).catch(() => {}) // the page is closing
  }

  // hear does what was pressed in the panel, and says what came of it: {ask, trouble} and what else there is to know.
  async hear({ does, ask, change, ...what }) {
    if (does === 'tell') return this.tell({ anew: true })
    const { page } = this
    const answer = (more) => this.forge.bus.send({ topic: 'did', data: { ask, ...more }, here: true }).catch(() => {})
    if (page.commented?.name !== change) return answer({ trouble: 'Another change is open by now.' })
    try {
      return answer({ ...(await page.fromList(does, what)) })
    } catch (error) {
      return answer({ trouble: error.message })
    }
  }
}
