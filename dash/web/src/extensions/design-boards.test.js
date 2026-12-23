// Which board shows: an answer that comes late takes nobody away from where they went since.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { newBoard } from '../../../internal/extensions/builtin/design/doc/begin.js'
import { Studio } from '../../../internal/extensions/builtin/design/view/studio.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'

vi.stubGlobal('IntersectionObserver', class { observe() {} }) // jsdom has none, and the list makes its own at once
const { Boards } = await import('../../../internal/extensions/builtin/design/view/boards.js')

let studio
let slow // what the disk waits for before it answers

beforeEach(async () => {
  serveFiles()
  slow = null
  const { bridge } = fakeBridge({})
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
