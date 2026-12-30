// history.js: the steps of a board, for an AI: who did what, what became another of it since, element by element, and back to how
// it was. An AI takes its own steps back at once; for those of a person it asks them.
import { between } from '../doc/between.js'
import { isAside } from '../doc/board.js'
import { backTo, doneOf, touchedBy } from '../doc/past.js'
import { cut, framesOf, said } from './told.js'
import { clip, count, quoted } from './words.js'

const MOST = 20 // steps in a list
const LINES = 60 // of what became another

const whoSay = (by, me) => (by === 'You' ? 'the user' : by === me ? 'you' : by || 'somebody')
const timeSay = (when) => {
  const [date, now] = [new Date(when), new Date()]
  const time = `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`
  return date.toDateString() === now.toDateString() ? time : `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')} ${time}`
}
// whereSay is what the files of a step are to an AI: the frames of their pages, and what else they are.
const whereSay = (sheet, paths) => [...new Set(paths.map((path) => (/\.html$/.test(path) ? framesOf(sheet, path) : path === 'board.json' ? 'the frames on the canvas' : path === 'comments.json' ? 'notes' : path)))].join(', ')

// becameSay is what became another of some files between two states of a board: was and now answer what a file said in each.
function becameSay(sheet, paths, was, now, most = LINES) {
  const lines = []
  let left = 0
  for (const path of paths) {
    const list = between(path, was(path), now(path))
    if (!list.length) continue
    const room = Math.max(0, most - lines.length)
    left += Math.max(0, list.length - room)
    if (!room) continue
    const where = /\.html$/.test(path) ? framesOf(sheet, path) : ''
    if (where) lines.push(`On ${where}:`)
    lines.push(...list.slice(0, room).map(({ about, says }) => `- ${about}: ${says}`))
  }
  return [...lines, left ? `… and ${count(left, 'thing')} more: say frame for those of one.` : '']
}

export function pasting(desk, { ask }) {
  // stepIn finds a step that is done by what an AI calls it.
  function stepIn(sheet, id) {
    const done = doneOf(sheet.board)
    const i = id === 'mine' ? done.findLastIndex(({ by }) => by === sheet.by) : done.findIndex((step) => step.id === id)
    if (i >= 0) return { done, i }
    throw new Error(id === 'mine' ? 'You have made no step on this board yet.' : `There is no step ${id} that is done: history lists them.`)
  }

  // reads answers what a file said when n steps were done.
  function reads(sheet, n) {
    const draft = sheet.board.draft()
    const lost = backTo(draft, n)
    return { said: (path) => draft.text(path), lost }
  }

  const only = (sheet, paths, frame) => {
    if (!frame) return paths.filter((path) => !isAside(path))
    const { file } = sheet.frame(frame)
    return paths.filter((path) => path === file)
  }

  const DO = {
    list(sheet, { since, step, frame }) {
      const { board } = sheet
      if (since) {
        const { done, i } = stepIn(sheet, since)
        const later = done.slice(i + 1)
        if (!later.length) return since === 'mine' ? 'Nothing changed since your last step.' : 'Nothing changed since that step.'
        const { said: was, lost } = reads(sheet, i + 1)
        const paths = only(sheet, touchedBy(later), frame)
        const lines = becameSay(sheet, paths, was, (path) => board.text(path))
        return cut(said(
          `Since ${since === 'mine' ? 'your last step, ' : ''}“${done[i].title}”: ${[...Map.groupBy(later, ({ by }) => by)].map(([by, steps]) => `${count(steps.length, 'step')} by ${whoSay(by, sheet.by)}`).join(', ')}${frame ? `, here for ${frame} alone` : ''}. What is another by them:`,
          lines.filter(Boolean).length ? lines : 'Nothing: one took back what the other did.',
          lost.length ? `Not to be told, for somebody else wrote there too: ${whereSay(sheet, lost)}.` : '',
        ), 'Say frame for one alone.')
      }
      if (step) {
        const { done, i } = stepIn(sheet, step)
        const [was, now] = [reads(sheet, i), reads(sheet, i + 1)]
        return cut(said(`“${done[i].title}”, by ${whoSay(done[i].by, sheet.by)}, ${timeSay(done[i].when)}:`, becameSay(sheet, only(sheet, touchedBy([done[i]]), frame), was.said, now.said), assetsSay([done[i]])), 'Say frame for one alone.')
      }
      const { list, at } = board.steps
      if (!list.length) return 'Nothing was done on this board yet that the app knows of.'
      const file = frame ? sheet.frame(frame).file : null
      const all = list.map((one, i) => ({ ...one, isDone: i < at })).filter((one) => !file || one.files.some(({ path }) => path === file))
      const lines = all.slice(-MOST).reverse().map((one) => `- ${one.id} ${quoted(one.title, 80)}, ${whoSay(one.by, sheet.by)}, ${timeSay(one.when)}${one.isDone ? '' : ', taken back'}: ${clip(whereSay(sheet, one.files.filter(({ asset }) => !asset).map(({ path }) => path)) || 'pictures', 120)}`)
      return said(`The ${lines.length < all.length ? `last ${lines.length} of ${all.length} steps` : 'steps'}${file ? ` that changed ${frame}` : ''}, the newest first:`, lines, 'step tells what one changed, since all that came after one; do "to" goes back to one, and do "restore" has some frames be as they were then.')
    },

    async undo(sheet, { steps = 1 }) {
      const done = []
      while (done.length < steps) {
        const last = sheet.board.undoes
        if (!last || last.by !== sheet.by) {
          if (done.length) break
          throw new Error(last ? `The last step, ${quoted(last.title)}, is ${last.by === 'You' ? 'the user\'s' : `${last.by}'s`}, not yours: only they take it back. do "to" asks them.` : 'There is nothing to undo.')
        }
        await sheet.board.undo()
        done.push(last.title)
      }
      return turned(sheet, `Undo ${done.length > 1 ? count(done.length, 'step') : done[0]}`, `Undone: ${done.map((title) => quoted(title)).join(', ')}.`)
    },

    async redo(sheet, { steps = 1 }) {
      const done = []
      while (done.length < steps && sheet.board.redoes?.by === sheet.by) {
        const next = sheet.board.redoes
        await sheet.board.redo()
        done.push(next.title)
      }
      if (!done.length) throw new Error(sheet.board.redoes ? `The step to do again, ${quoted(sheet.board.redoes.title)}, is not yours.` : 'There is nothing to do again.')
      return turned(sheet, `Redo ${done.length > 1 ? count(done.length, 'step') : done[0]}`, `Done again: ${done.map((title) => quoted(title)).join(', ')}.`)
    },

    async to(sheet, { step }, call) {
      if (!step) throw new Error('Say in step which one is to be the last that is done.')
      const { done, i } = stepIn(sheet, step)
      const away = done.slice(i + 1)
      if (!away.length) return 'That is the last step already.'
      const theirs = away.filter(({ by }) => by !== sheet.by)
      if (theirs.length) {
        const yes = await ask(call, {
          project: sheet.project.id,
          title: `Take back ${count(away.length, 'step')} of ${sheet.board.title}?`,
          text: `${sheet.by} asks to go back to “${done[i].title}”. ${count(theirs.length, 'step is', 'steps are')} not its own: ${theirs.slice(-4).map(({ title }) => `“${title}”`).join(', ')}${theirs.length > 4 ? ' and more' : ''}. Redo brings them back.`,
          confirm: 'Take them back',
        })
        if (!yes) return 'The user said no: the board stays as it is.'
      }
      const back = []
      await sheet.board.goTo(i + 1, ({ title }) => back.push(title))
      return turned(sheet, `Back to ${done[i].title}`, `The board is as it was after “${done[i].title}”: ${count(back.length, 'step')} taken back. do "redo" does ${theirs.length ? 'your own' : 'them'} again.`)
    },

    // restore has some frames say again what they did, in a step of its own: what came after stays everywhere else.
    async restore(sheet, { step, frames, title }) {
      if (!step || !frames?.length) throw new Error('Say in step when they were as they are to be, and in frames which.')
      const { done, i } = stepIn(sheet, step)
      const { board } = sheet
      const { said: was, lost } = reads(sheet, i + 1)
      const then = JSON.parse(was('board.json') ?? '{}').frames ?? []
      const draft = board.draft()
      const touched = []
      for (const name of frames) {
        const now = board.frame(name) ?? board.frames.find((one) => one.title === name)
        const own = now ? then.find(({ id }) => id === now.id) : then.find(({ id, title: words }) => id === name || words === name)
        if (!own) throw new Error(`${name} was not there after “${done[i].title}”.`)
        if (lost.includes(own.file)) throw new Error(`${own.id} cannot be read back: somebody wrote in ${own.file} at the same place since.`)
        const page = now && board.page(now.file)
        if (page) sheet.mind(page, [page.body.key], { whole: true })
        const text = was(own.file)
        if (text === null) throw new Error(`${own.id} had no page then.`)
        if (draft.text(own.file) !== text) draft.write(own.file, text)
        if (now) draft.set(now.id, { title: own.title, width: own.width, height: own.height, note: own.note, ...(now.file !== own.file && { file: own.file }) })
        else draft.addFrame(own)
        touched.push({ frame: { id: own.id } })
      }
      const isDone = await sheet.commit(draft, title ?? `${touched.map(({ frame }) => frame.id).join(', ')} as before`, touched)
      if (!isDone) return 'Nothing changed: they are as they were then.'
      return `${touched.map(({ frame }) => frame.id).join(', ')} ${touched.length > 1 ? 'are' : 'is'} as after “${done[i].title}” again, in a step of its own. Tokens and shared sheets stay as they are now.`
    },
  }

  const turned = (sheet, title, says) => {
    sheet.turned = true
    sheet.tell(title)
    return says
  }

  return {
    history: (input, call) =>
      desk.on(call, input.board, (sheet) => {
        if (call.tries && /^(undo|redo|to)$/.test(input.do ?? '')) throw new Error('Steps are not tried: compare shows a frame beside how it was.')
        return DO[input.do ?? 'list'](sheet, input, call)
      }),
  }
}

const assetsSay = (steps) => {
  const all = steps.flatMap(({ files }) => files.filter(({ asset }) => asset))
  return all.length ? `Pictures and fonts: ${all.map(({ path, gone }) => `${path}${gone ? ' gone' : ''}`).join(', ')}.` : ''
}
