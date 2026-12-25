// The kit's tabs.js: a page that is open for one document alone, and which of an extension's pages the person came to last.
import { beforeEach, expect, it, vi } from 'vitest'
import { html, render } from '../../../internal/extensions/kit/html.js'
import { cameLast, openTab, Tab } from '../../../internal/extensions/kit/tabs.js'
import { fakeBridge } from './fake-bridge.js'

const title = (name) => name.split('/').at(-1)
const step = (...files) => ({ files })
let lab, there, shown, names, tab

beforeEach(() => {
  lab = fakeBridge()
  there = new Set(['boards/landing', 'boards/pricing'])
  shown = []
  names = () => []
  tab = new Tab(lab.bridge, 'boards/landing', {
    panel: 'design',
    title,
    all: 'All boards',
    find: (name) => there.has(name),
    open: async (name, more) => {
      if (name === 'boards/broken') throw new Error('Its file does not read')
      shown.push(more ? [name, more] : name)
    },
    names: (name) => names(name),
    draw: () => render(tab.page(), document.body),
  })
  render(null, document.body)
})
const said = () => [document.querySelector('fd-empty')?.getAttribute('heading'), document.querySelector('fd-empty')?.getAttribute('description')]

it('shows what it is for, and opens any other in a tab of its own', async () => {
  await tab.show()
  expect([shown, tab.empty, tab.is('boards/landing'), tab.is('boards/pricing')]).toEqual([['boards/landing'], null, true, false])
  expect(await tab.other('boards/pricing')).toBeNull()
  await openTab(lab.bridge, { panel: 'design', title }, 'boards/landing')
  await openTab(lab.bridge, { panel: 'design', title }, 'boards/pricing', { left: 300 }, { put: ['logo.svg'] })
  await tab.home()
  await tab.home({ make: 'words' })
  expect(lab.opened).toEqual([
    { panel: 'design', document: 'boards/pricing', title: 'pricing' },
    { panel: 'design', document: 'boards/landing', title: 'landing' },
    { panel: 'design', document: 'boards/pricing', title: 'pricing', context: { look: { left: 300 }, put: ['logo.svg'] } },
    { panel: 'design', context: { home: true } },
    { panel: 'design', context: { make: 'words' } },
  ])
  // What the page is opened to show of it goes along.
  await tab.show({ frame: 'hero' })
  expect(shown.at(-1)).toEqual(['boards/landing', { frame: 'hero' }])
})

it('goes along with a new name, says when there is none any more, and has it again', async () => {
  there = new Set(['boards/start'])
  names = (name) => (name === 'boards/landing' ? ['boards/gone', 'boards/start'] : [])
  await tab.show()
  expect([shown, tab.name]).toEqual([['boards/start'], 'boards/start'])
  there.clear()
  await tab.show()
  expect(said()).toEqual(['start is not there any more', 'It was deleted, or moved to another place. Undo brings back what was deleted here.'])
  document.querySelector('fd-empty button').click()
  expect([document.querySelector('fd-empty button').textContent, lab.opened]).toEqual(['All boards', [{ panel: 'design', context: { home: true } }]])
  there.add('boards/start')
  await tab.show()
  expect([shown.length, tab.empty]).toEqual([2, null])
  // A folder that is gone says so itself.
  tab.on.why = () => 'The project’s folder is not there'
  tab.lost()
  expect(said()[1]).toBe('The project’s folder is not there')
  render(tab.page(false, html`<button type="button">Put it back</button>`), document.body)
  expect([...document.querySelectorAll('fd-empty button')].map((one) => one.textContent)).toEqual(['Put it back', 'All boards'])
})

it('says why something does not open, and that it is being read', async () => {
  there.add('boards/broken')
  tab.name = 'boards/broken'
  await tab.show()
  expect(said()).toEqual(['broken does not open', 'Its file does not read'])
  tab.empty = null
  render(tab.page(true), document.body)
  expect(said()[0]).toBe('Reading broken')
  render(tab.page(), document.body)
  expect(said()[0]).toBeUndefined()
})

it('knows the steps that are about it', () => {
  expect(tab.own(step({ path: 'boards/pricing/board.json' }, { path: 'boards/landing/hero.html' }))).toBe(true)
  expect(tab.own(step({ path: 'boards/start', from: 'boards/landing' }))).toBe(true)
  expect(tab.own(step({ path: 'boards/landing-2/hero.html' }))).toBe(false)
})

it('tells which page the person came to last', () => {
  const [here, sent] = [vi.fn(), vi.spyOn(lab.bridge.bus, 'send')]
  cameLast(lab.bridge, { visible: true }, here)
  expect([here.mock.calls, sent.mock.calls]).toEqual([[[true]], [[{ topic: 'kit.came' }]]])
  lab.emit('bus.message', { topic: 'kit.came' }) // another page of the extension
  lab.emit('bus.message', { topic: 'done' })
  expect(here.mock.calls).toEqual([[true], [false]])
  window.dispatchEvent(new Event('focus'))
  expect(here).toHaveBeenLastCalledWith(true)
  lab.emit('visible.changed', { visible: false })
  expect(here).toHaveBeenCalledTimes(3)
  lab.emit('visible.changed', { visible: true })
  expect([here.mock.calls.length, sent.mock.calls.length]).toEqual([4, 3])
  // Another one comes into sight beside it, which keeps the keyboard: what is pressed there says where they are.
  const press = (name) => window.dispatchEvent(new Event(name))
  press('keydown')
  expect(here).toHaveBeenCalledTimes(4)
  for (const name of ['keydown', 'pointerdown']) {
    lab.emit('bus.message', { topic: 'kit.came' })
    press(name)
    press(name)
    expect(here.mock.calls.slice(-2)).toEqual([[false], [true]])
  }
  expect(sent).toHaveBeenCalledTimes(5)
  // One that starts behind another tab is not where they are.
  const behind = vi.fn()
  cameLast(lab.bridge, { visible: false }, behind)
  expect([behind.mock.calls, sent.mock.calls.length]).toEqual([[[false]], 5])
})

it('has the page that they came to last say again what is open, when the one that they left writes that late', () => {
  const [here, sent] = [vi.fn(), vi.spyOn(lab.bridge.bus, 'send')]
  cameLast(lab.bridge, { visible: true }, here, 'picked')
  const written = (key) => lab.emit('store.changed', { key, scope: 'project' })
  written('steps')
  expect(here.mock.calls).toEqual([[true]])
  written('picked')
  expect([here.mock.calls, sent.mock.calls.length]).toEqual([[[true], [true]], 2]) // the other one hears once more that it was left
  lab.emit('bus.message', { topic: 'kit.came' })
  written('picked')
  expect(here.mock.calls).toEqual([[true], [true], [false]])
})
