// The look of the project where a person takes it: in the form of a new board and of a new design system, in "Bring in tokens", and
// "Look again" once the project's files say something else. What is found and how is design-project.test.js.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { newBoard } from '../../../internal/extensions/builtin/design/doc/begin.js'
import { bringTokens, followTokens } from '../../../internal/extensions/builtin/design/view/bring.js'
import { Studio } from '../../../internal/extensions/builtin/design/view/studio.js'
import { begin } from '../../../internal/extensions/builtin/design/view/system.js'
import { Tokens } from '../../../internal/extensions/builtin/design/view/tokens.js'
import '../../../internal/extensions/kit/controls.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'

const observer = () => vi.stubGlobal('IntersectionObserver', class { observe() {} unobserve() {} }) // jsdom has none
observer()
const { Boards } = await import('../../../internal/extensions/builtin/design/view/boards.js')

const APP = `@import "tailwindcss";
@theme {
  --color-brand: #0f766e;
  --color-ink: #111827;
  --radius-card: 14px;
}
`
const OLD = ':root { --old: 1px; --older: 2px; }\n'
let project
let studio
let went
const dialog = () => document.querySelector('dialog.ask')
const until = (what) => vi.waitFor(() => expect(what()).toBeTruthy())
const press = (inside, words) => [...inside.querySelectorAll('button')].find((key) => key.textContent.includes(words)).click()
const send = async () => {
  dialog().querySelector('form').dispatchEvent(new Event('submit', { cancelable: true }))
  await until(() => !dialog())
}
const type = (field, value) => Object.assign(field, { value }).dispatchEvent(new Event('input'))
const rows = () => Object.fromEntries([...dialog().querySelectorAll('.coming')].map((one) => [one.querySelector('b').textContent, one.querySelector('input').checked]))

async function start(files) {
  project = fakeBridge(files, { rooted: true })
  const { bridge } = project
  studio = new Studio({ ...bridge, act: async () => {}, ui: { ...bridge.ui, toast: vi.fn(async () => {}) } })
  studio.project = { id: 'shop', name: 'Shop' }
  went = []
  await studio.list()
}

beforeEach(() => {
  observer()
  serveFiles()
  vi.stubGlobal('CSS', { ...globalThis.CSS, supports: (_, value) => /^(#|rgb|hsl|oklch|color)/.test(value) })
  HTMLDialogElement.prototype.showModal = function () { this.open = true }
  HTMLDialogElement.prototype.close = function () { this.dispatchEvent(new Event('close')) }
})
afterEach(() => {
  studio.close()
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('a new board', () => {
  const ask = async (title) => {
    new Boards(studio, document.createElement('div'), { open: async (name) => went.push(name) }).ask()
    type(dialog().querySelector('input'), title)
  }
  const tokens = () => project.text(`design/boards/${went[0]}/tokens.css`)

  it('begins with the look of the project, and names the file that it is from', async () => {
    await start({ 'src/app.css': APP })
    await ask('Checkout')
    await until(() => dialog().querySelector('.look'))
    expect(dialog().querySelector('.look').textContent).toContain('src/app.css')
    await send()
    expect(went).toEqual(['checkout'])
    expect(tokens()).toContain('--color-brand: #0f766e;')
  })
  it('says what of the project it cannot say', async () => {
    await start({ 'src/_variables.scss': '$brand: #0f766e;\n$ink: #111827;\n$odd: map-get($all, odd);\n' })
    await ask('Checkout')
    await until(() => dialog().querySelector('.look'))
    await send()
    expect(tokens()).toContain('--brand: #0f766e;')
    expect(studio.bridge.ui.toast.mock.lastCall[0].description).toContain('$odd')
  })
  it('has the set of every board where that is off, or where the project says none', async () => {
    await start({ 'src/app.css': APP })
    await ask('Checkout')
    await until(() => dialog().querySelector('.look'))
    dialog().querySelector('.look fd-switch').dispatchEvent(new CustomEvent('change', { detail: { value: false } }))
    await send()
    expect(tokens()).not.toContain('--color-brand')
    await start({ 'README.md': '# Shop' })
    await ask('Checkout')
    await until(() => !dialog().querySelector('[role="status"]'))
    expect(dialog().querySelector('.look')).toBeNull()
    await send()
    expect(tokens()).toContain('--accent')
  })
})

it('gives a new design system the look of the project', async () => {
  await start({ 'src/app.css': APP })
  begin(studio, async (name) => went.push(name))
  await until(() => dialog().querySelector('.look'))
  await send()
  expect(went).toEqual(['design/system'])
  expect(project.text('design/system/tokens.css')).toContain('--color-brand: #0f766e;')
  expect(JSON.parse(project.text('design/system/board.json')).name).toBe('Design system')
})

describe('on a board', () => {
  let el
  beforeEach(async () => {
    await start({ 'src/app.css': APP, 'src/legacy/old.css': OLD })
    await studio.open(await newBoard(project.bridge, { title: 'Tea', system: false }))
    studio.canvas = { el: document.createElement('div'), viewOf: () => null, usesOf: () => null, show() {}, look() {}, back() {} }
    el = document.body.appendChild(document.createElement('div'))
    const pane = new Tokens(studio, el)
    const mine = studio
    studio.paint = () => mine.board && pane.draw()
    studio.now()
  })
  const said = () => (studio.now(), el.textContent.includes('From this project: src/app.css.'))
  const takeAll = async () => {
    await bringTokens(studio)
    await until(() => dialog().querySelector('.coming'))
    await send()
  }

  it('"Bring in tokens" opens with what the project says, and another file is a press away', async () => {
    await bringTokens(studio)
    await until(() => dialog().querySelector('.coming'))
    const files = () => [...dialog().querySelectorAll('.found label')].map((one) => [one.querySelector('b').textContent, one.querySelector('input').checked])
    expect(files()).toEqual([['src/app.css', true], ['src/legacy/old.css', false]])
    expect(Object.keys(rows())).toEqual(['color-brand', 'color-ink', 'radius-card'])
    dialog().querySelectorAll('.found input')[1].click()
    await until(() => rows().old)
    dialog().querySelectorAll('.found input')[0].click()
    await until(() => !('color-brand' in rows()))
    expect(rows()).toEqual({ old: true, older: true })
    press(dialog(), 'Paste them instead')
    expect(dialog().querySelector('textarea')).toBeTruthy()
    expect(dialog().querySelector('.coming')).toBeNull()
  })
  it('it asks for them where the project says none', async () => {
    for (const path of ['src/app.css', 'src/legacy/old.css']) project.put(path, '')
    await bringTokens(studio)
    await until(() => dialog().querySelector('textarea'))
  })
  it('"Look again" has what is new, another or gone since, in one step that can be taken back', async () => {
    expect(said()).toBe(false)
    await takeAll()
    await until(said)
    await followTokens(studio)
    expect(dialog()).toBeNull()
    expect(studio.bridge.ui.toast.mock.lastCall[0].title).toBe('Nothing new in the project')
    project.put('src/app.css', APP.replace('#0f766e', '#be123c').replace('  --radius-card: 14px;\n', '  --radius-field: 6px;\n'))
    press(el, 'Look again')
    await until(dialog)
    expect(rows()).toEqual({ 'color-brand': true, 'radius-field': true, 'radius-card': true })
    const before = studio.board.text('tokens.css')
    const { at } = studio.board.steps
    await send()
    expect(studio.board.text('tokens.css')).toMatch(/--color-brand: #be123c;[^]*--radius-field: 6px;/)
    expect(studio.board.text('tokens.css')).not.toContain('--radius-card')
    expect(studio.board.steps.at).toBe(at + 1)
    await studio.board.undo()
    expect(studio.board.text('tokens.css')).toBe(before)
    expect(said()).toBe(true)
    await studio.board.undo() // and the step that took them first
    await vi.waitFor(() => expect(said()).toBe(false))
    await studio.board.redo()
    await vi.waitFor(() => expect(said()).toBe(true))
  })
  it('forgets where they are from once the step that took them is taken back', async () => {
    await takeAll()
    await until(said)
    await studio.board.undo()
    await vi.waitFor(() => expect(said()).toBe(false))
  })
})
