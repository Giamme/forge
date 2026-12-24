// Which board shows: an answer that comes late takes nobody away from where they went since.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newBoard } from '../../../internal/extensions/builtin/design/doc/begin.js'
import { Studio } from '../../../internal/extensions/builtin/design/view/studio.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'

// jsdom has none: the list makes its own as it is loaded, and its pictures one once they are in the page.
const observer = () => vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} })
observer()
const { Boards } = await import('../../../internal/extensions/builtin/design/view/boards.js')

let project
let studio
let slow // what the disk waits for before it answers

beforeEach(async () => {
  observer()
  serveFiles()
  slow = null
  project = fakeBridge({})
  const { bridge } = project
  for (const title of ['Tea', 'Coffee']) await newBoard(bridge, { title, about: '', frame: { title: 'Home', width: 390, height: 844 } })
  const held = (method) => async (...of) => {
    const wait = slow
    const answer = await method(...of)
    await wait
    return answer
  }
  const files = { ...bridge.files, read: held(bridge.files.read), list: held(bridge.files.list) }
  studio = new Studio({ ...bridge, files, act: async () => {} })
  studio.project = { id: 'shop' }
})
afterEach(() => vi.unstubAllGlobals())

// late has the disk take its time over work, while the person does something else, for which it is quick.
async function late(work, meanwhile) {
  let answer
  slow = new Promise((done) => (answer = done))
  const done = work()
  slow = null
  await meanwhile()
  answer()
  return done
}

it('is the one asked for last, whichever is read first', async () => {
  expect(await late(() => studio.open('tea'), () => studio.open('coffee'))).toBe(null)
  expect(studio.board.name).toBe('coffee')
  expect((await studio.open('tea')).name).toBe('tea')
  expect(studio.board.name).toBe('tea')
})

it('is none once the person went back to all boards', async () => {
  await late(() => studio.open('tea'), () => studio.close())
  expect(studio.board).toBe(null)
})

it('is a new one by a form that opens once, and by none where nothing can be changed', async () => {
  HTMLDialogElement.prototype.showModal = function () { this.open = true } // jsdom has none
  const boards = new Boards(studio, document.createElement('div'), { open: () => {} })
  await studio.list()
  const forms = () => document.querySelectorAll('dialog.ask')
  boards.ask()
  boards.ask()
  expect(forms()).toHaveLength(1)
  expect(document.activeElement).toBe(forms()[0].querySelector('input'))
  forms()[0].dispatchEvent(new Event('close'))
  expect(forms()).toHaveLength(0)
  studio.readOnly = true
  studio.bridge.ui.toast = vi.fn(async () => {})
  boards.ask()
  expect(forms()).toHaveLength(0)
  expect(studio.bridge.ui.toast).toHaveBeenCalledWith({ title: 'The app runs read-only: nothing can be changed', lamp: 'red' })
})

it('shows no list for a moment before one opens', async () => {
  const boards = new Boards(studio, document.createElement('div'), { open: () => {} })
  studio.opening = true
  await studio.list()
  boards.draw()
  expect(boards.el.textContent.trim()).toBe('')
  studio.opening = false
  boards.draw()
  expect(boards.el.textContent).toContain('Coffee')
})

it('has the keyboard for who comes back from it to all boards, and takes it from no other page', async () => {
  const boards = new Boards(studio, document.body.appendChild(document.createElement('div')), { open: () => {} })
  const has = vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  const at = () => document.activeElement.getAttribute('aria-label')
  await studio.list()
  boards.draw()
  expect(at()).toBe(null)
  const visits = async (name) => {
    await studio.open(name)
    boards.draw()
    studio.close()
    boards.draw()
    const back = at()
    document.activeElement.blur()
    return back
  }
  expect(await visits('tea')).toBe('Open Tea')
  boards.draw() // and only once
  expect(at()).toBe(null)
  has.mockReturnValue(false) // the person writes in the app's chat, and an AI goes to all boards
  expect(await visits('coffee')).toBe(null)
  has.mockRestore()
  boards.el.remove()
})

it('leaves the list to the project that is picked', async () => {
  const names = () => studio.boards.map((board) => board.name).sort()
  await late(
    () => studio.list(),
    async () => {
      studio.project = { id: 'garden' }
      await newBoard(studio.bridge, { title: 'Seeds', about: '', frame: { title: 'Home', width: 390, height: 844 } })
      await studio.list()
    },
  )
  expect(names()).toEqual(['coffee', 'seeds', 'tea'])
  await studio.list()
  expect(names()).toEqual(['coffee', 'seeds', 'tea'])
})

it('gets another name, whether it is open or not, and keeps its folder', async () => {
  const said = []
  const ui = { ...studio.bridge.ui, prompt: async () => ({ value: said.shift() }) }
  studio.bridge = { ...studio.bridge, ui }
  const boards = new Boards(studio, document.createElement('div'), { open: () => {} })
  const rename = async (name, to) => {
    said.push(to)
    await studio.list()
    await boards.rename(studio.boards.find((board) => board.name === name))
  }
  await studio.open('tea')
  await rename('tea', '  Green tea ')
  expect(studio.board.title).toBe('Green tea')
  await rename('coffee', 'Long coffee')
  await rename('coffee', ' ')
  await rename('coffee', undefined) // the person said no
  expect(studio.boards.map(({ name, title }) => `${name}: ${title}`).sort()).toEqual(['coffee: Long coffee', 'tea: Green tea'])
  expect(await studio.undo()).toBeTruthy()
  expect(studio.board.title).toBe('Tea')
})

it('is told to the AI’s tools at once, so that one that asks in the same moment works on that', async () => {
  const before = async () => (await project.bridge.store.get({ key: 'picked', scope: 'project' })).value
  await studio.open('tea')
  expect(await before()).toEqual({ board: 'tea', items: [] })
  await studio.open('coffee')
  expect(await before()).toEqual({ board: 'coffee', items: [] })
  studio.close()
  expect(await before()).toBeUndefined()
})

describe('whose folder goes while it is open', () => {
  const away = () => project.bridge.files.remove({ path: 'tea' })
  const page = () => {
    const boards = new Boards(studio, document.createElement('div'), { open: (name) => studio.open(name) })
    boards.draw()
    return boards.el
  }
  // follow has the page look at the folder, and the moment go by after which it looks again.
  const follow = async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    const done = studio.follow()
    await vi.advanceTimersByTimeAsync(1000)
    vi.useRealTimers()
    return done
  }
  beforeEach(async () => {
    project.put('tea/assets/cup.png', new Uint8Array([1]))
    await studio.list()
    await studio.open('tea')
    studio.onback = vi.fn()
  })

  it('stays where it is while git writes it anew', async () => {
    const { trash } = await away()
    const followed = follow()
    await project.bridge.files.restore({ path: 'tea', trash })
    await followed
    expect(studio.board.name).toBe('tea')
    expect(studio.lost).toBe(null)
  })
  it('closes, says so, and opens again once it is back', async () => {
    const { trash } = await away()
    await follow()
    expect(studio.board).toBe(null)
    expect(page().textContent).toContain('The folder of Tea is gone: it was deleted, or another branch is checked out.')
    expect(page().querySelectorAll('article')).toHaveLength(1)
    await project.bridge.files.restore({ path: 'tea', trash })
    await studio.list()
    expect(studio.onback).toHaveBeenCalledWith('tea')
    expect(studio.lost).toBe(null)
  })
  it('leaves a person alone who went to another board meanwhile', async () => {
    const { trash } = await away()
    await follow()
    await studio.open('coffee')
    await project.bridge.files.restore({ path: 'tea', trash })
    await studio.list()
    expect(studio.onback).not.toHaveBeenCalled()
  })
  it('is not written in part by a change or an undo, and can be put back as it was held', async () => {
    const { board } = studio
    await board.change('Say what it is about', 'You', (draft) => draft.set(null, { about: 'For who drinks tea' }))
    await away()
    await expect(board.change('Rename', 'You', (draft) => draft.set(null, { name: 'Green tea' }))).rejects.toThrow('tea has no board.json')
    await expect(board.undo()).rejects.toThrow('tea has no board.json')
    expect(project.paths().filter((path) => path.startsWith('tea/'))).toEqual([])
    await follow()
    studio.bridge.ui.toast = vi.fn(async () => {})
    page().querySelector('.gone button').click()
    await vi.waitFor(() => expect(studio.bridge.ui.toast).toHaveBeenCalled())
    expect(studio.bridge.ui.toast.mock.calls[0][0].title).toBe('Green tea is back without assets/cup.png')
    expect(studio.board.title).toBe('Green tea')
    expect(studio.board.frames).toHaveLength(1)
    expect((await studio.undo()).title).toBe('Say what it is about')
  })
})
