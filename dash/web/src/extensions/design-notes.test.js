// The notes on a board say who wrote them: what git calls the person, for everybody who has the project.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { notesOf } from '../../../internal/extensions/builtin/design/doc/notes.js'
import { Notes } from '../../../internal/extensions/builtin/design/view/notes.js'

const NOTE = { id: 'n1', frame: 'home', x: 1, y: 2, text: 'Larger', by: 'person', name: 'Ada', replies: [{ by: 'person', name: 'Kim', text: 'Yes' }, { by: 'person', text: 'Before names' }, { by: 'ai', text: 'Done' }] }
let texts
let studio
let act

const until = (work) => vi.waitFor(work, { interval: 5 })
beforeEach(() => {
  texts = new Map([['comments.json', JSON.stringify({ forge_design_comments: 1, comments: [NOTE] })]])
  act = vi.fn(async () => ({ code: 0, stdout: 'Kim\n' }))
  const board = { text: (path) => texts.get(path) ?? null, frame: (id) => ({ id, title: 'Home' }) }
  studio = { board, note: 'n1', project: { id: 'harbour' }, own: { act }, attempt: (work) => work(), act: (_title, work) => work({ ...board, edit: (path, edits) => texts.set(path, edits.reduceRight((text, { start, end, text: to }) => text.slice(0, start) + to + text.slice(end), texts.get(path))), write: (path, text) => texts.set(path, text) }) }
})
afterEach(() => document.body.replaceChildren())

function open() {
  const [el, popover] = [document.body.appendChild(document.createElement('div')), Object.assign(document.body.appendChild(document.createElement('div')), { close: () => {} })]
  const notes = new Notes(studio, el, popover)
  studio.draw = () => (notes.draw(), notes.thread())
  studio.draw()
  return { notes, names: () => [...popover.querySelectorAll('.said b')].map((b) => b.textContent) }
}

describe('a note', () => {
  it('names its author, and calls the person themselves you', async () => {
    const { names } = open()
    await until(() => expect(names()).toEqual(['Ada', 'You', 'You', 'Designer']))
    expect(act).toHaveBeenCalledOnce()
  })

  it('is signed with what git calls the person', async () => {
    const { notes, names } = open()
    await until(() => expect(names()[1]).toBe('You'))
    notes.words = 'And bolder'
    notes.post()
    expect(notesOf(studio.board)[0].replies.at(-1)).toMatchObject({ by: 'person', name: 'Kim', text: 'And bolder' })
  })

  it('says nothing of a name where there is no git', async () => {
    act.mockRejectedValue(new Error('git is not installed here'))
    const { notes } = open()
    notes.words = 'And bolder'
    notes.post()
    expect(notesOf(studio.board)[0].replies.at(-1)).not.toHaveProperty('name')
  })
})
