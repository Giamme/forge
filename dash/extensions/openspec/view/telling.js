// telling.js: what the page tells the panels beside it, and what it does for them. The page has all that is known of a change;
// a panel (with-page.js) shows what it hears over the bus, in this window alone, and says what is pressed there.
import { stateOf } from '../read/comments.js'
import { partsOf } from '../read/spec.js'
import { calledIn } from '../write/draft.js'
import { whereIs } from '../desk/where.js'

const MOST = 200_000 // letters of a file that goes to a panel

// saidOf are the comments on what is open, as their panel (beside.js) shows them.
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

// fileOf is the file that shows beside the page, for its panel (file.js): {change, path, paths, text}. While somebody changes it by
// hand, text is how it becomes, was how it is, and own the first and the last line of the requirement that they change.
function fileOf(page) {
  const { shown, thing: change, types } = page
  if (shown?.kind !== 'change' || !change) return { change: null }
  const { files: paths, filePath: path } = page
  const isTyped = types?.what.path === path
  const now = change.texts.get(path) ?? ''
  const text = isTyped ? page.comes.text : now
  const [one] = isTyped && types.draft.kind === 'requirement' ? partsOf(text).deltas.filter(({ name }) => name === calledIn(types.draft)) : []
  return {
    change: { name: change.name, title: change.title }, path, paths, text: text.length > MOST ? null : text,
    ...(isTyped && types.isTouched && { was: now.length > MOST ? '' : now }), ...(one && { own: [one.line, one.end] }),
  }
}

export class Telling {
  constructor(forge, page) {
    Object.assign(this, { forge, page, told: {} })
  }

  // tell has the panels know how it is now. Who has just come asks for it anew.
  tell({ anew = false } = {}) {
    const { page, told } = this
    const own = { project: page.desk.project?.id, readOnly: page.readOnly, writes: page.canWrite }
    for (const [topic, dataOf] of [['beside', saidOf], ['file', fileOf]]) {
      const data = { ...own, ...dataOf(page) }
      const text = JSON.stringify(data)
      if (!anew && text === told[topic]) continue
      told[topic] = text
      this.forge.bus.send({ topic, data, here: true }).catch(() => {}) // the page is closing
    }
  }

  // hear does what was pressed in a panel, and says what came of it: {ask, trouble} and what else there is to know.
  async hear({ does, ask, change, ...what }) {
    if (does === 'tell') return this.tell({ anew: true })
    const { page } = this
    const answer = (more) => this.forge.bus.send({ topic: 'did', data: { ask, ...more }, here: true }).catch(() => {})
    if (page.commented?.name !== change) return answer({ trouble: 'Another change is open by now.' })
    if (does === 'pick') return page.pickFile(what.path)
    try {
      return answer({ ...(await page.fromList(does, what)) })
    } catch (error) {
      return answer({ trouble: error.message })
    }
  }
}
