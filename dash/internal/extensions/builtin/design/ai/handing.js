// handing.js: what an AI hands to the person and takes from them: a place on the board brought before them, notes, the start of a
// run that they begin themselves, and the screens of a running app that they had taken.
import { nameIn } from '../doc/components.js'
import { goalFor } from '../doc/goal.js'
import { notesOf, pin, reply, update } from '../doc/notes.js'
import { called } from './words.js'

export function handing(desk, { shown }) {
  return {
    note({ board, note, frame, element, text, done = true }, call) {
      return desk.on(call, board, async (sheet) => {
        const draft = sheet.board.draft()
        if (note) {
          const one = notesOf(sheet.board).find((n) => n.id === note)
          if (!one) throw new Error(`There is no note ${note}: read with of "notes" lists them.`)
          if (one.answer || one.replies?.length) {
            reply(draft, note, { by: 'ai', text })
            update(draft, note, { done })
          } else update(draft, note, { answer: text, done })
          await sheet.commit(draft, `Answer a note on ${one.frame}`, [])
          return done ? 'Answered, and marked done.' : 'Answered; the note stays open.'
        }
        if (!frame) throw new Error('Say in note which one to answer, or in frame where to pin a new one.')
        const one = sheet.placed(draft, frame)
        const view = sheet.board.frame(one.id) ? await sheet.draw(one) : await sheet.seenIn(draft, one.id, (seen) => seen)
        const box = element ? view.box(sheet.key(view, one, element)) : null
        const id = pin(draft, { frame: one.id, x: box ? box.x + Math.min(24, box.width / 2) : 24, y: box ? box.y + Math.min(24, box.height / 2) : 24, text, by: 'ai' })
        await sheet.commit(draft, `Pin a note on ${one.title || one.id}`, [{ frame: one }])
        return `The note ${id} is on ${one.id}. The user answers it there.`
      })
    },

    show({ board, frame, element }, call) {
      return desk.on(call, board, async (sheet) => {
        if (element && !frame) throw new Error('Say which frame the element is in.')
        const one = frame ? sheet.frame(frame) : null
        const own = one && !sheet.board.frame(one.id) ? nameIn(one.file) : null
        if (own) throw new Error(`${own} has no frame on the canvas yet: component with do "show" puts one there.`)
        let what = one ? one.title || one.id : sheet.board.title
        if (element) {
          const view = await sheet.draw(one)
          what = `${called(view.page, sheet.keys(view, one, element))} in ${what}`
        }
        const { name } = sheet.board
        const context = { board: name, ...(one && { frame: one.id }), ...(element && { element }) }
        if (await shown(call, { project: sheet.project.id, by: sheet.by, title: `shows ${what}`, ...context })) return `The user has ${what} before them now.`
        await call.ui.open({ panel: 'design', document: name, tab: false, context })
        return 'The user has a key in the app that brings it before them.'
      })
    },

    // hand_off writes what a run is given and has the app offer it: the person reads it, and starts it or not.
    hand_off({ board, frames, words }, call) {
      return desk.on(call, board, async (sheet) => {
        if (!sheet.board.frames.length) throw new Error('The board has no frames to build.')
        const list = frames?.length ? frames.map((name) => sheet.frame(name, { placed: true })) : undefined
        const goal = [await goalFor(sheet.board, list), words?.trim()].filter(Boolean).join('\n\n')
        const { status } = (await call.ui.startRun({ goal })) ?? {}
        return `${status === 'opened' ? 'Start a run is open before the user, with the goal written' : 'The user has a key in the app that opens Start a run, with the goal written'}: ${list ? list.map(({ id }) => id).join(', ') : 'all screens'}, the tokens, the components with their files and the open notes. They read it and start the run; nothing runs yet.`
      })
    },
  }
}
