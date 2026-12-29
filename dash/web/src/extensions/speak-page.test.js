// The page of Speak from its own main.js: what a person writes on it, and how it gets to the script's file.
import { readFileSync } from 'node:fs'
import { beforeAll, beforeEach, expect, it, vi } from 'vitest'
import { line as lineOf, read } from '../../../extensions/speak/doc/script.js'
import { lineMenu, soundMenu } from '../../../extensions/speak/view/menu.js'
import { ago } from '../../../extensions/speak/view/words.js'
import '../../../internal/extensions/kit/controls.js'
import { $, $$, press, stage, until, words } from './page-app.js'
import { speakWorld } from './speak-world.js'

const kit = vi.hoisted(() => ({ forge: null }))
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({ get forge() { return kit.forge } }))

const TEXT = '# Welcome\n\nKenzie: Hello there.\n\nAmy: And hello to you.\n'
const app = {} // what the page told the app
let world, studio

beforeAll(async () => {
  stage('speak', readFileSync('../extensions/speak/index.html', 'utf8'))
  // A layout, as far as the page asks for one, and nothing to hear.
  vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
  HTMLMediaElement.prototype.load = () => {}
  world = speakWorld({ 'voice/welcome.md': TEXT })
  const { bridge } = world
  bridge.files.watch = async () => {}
  kit.forge = Object.assign(bridge, {
    hello: Promise.resolve({ read_only: false, context: { script: 'welcome.md' } }),
    state: { get: async () => ({ state: null }), set: async () => {} },
    panel: { set: async (fields) => void Object.assign(app, fields), actions: async () => {} },
    commands: { set: async () => {} },
    chat: { context: async () => ({ running: false }) },
    menu: async () => {},
  })
  await import('../../../extensions/speak/main.js')
  ;({ studio } = window)
})
beforeEach(async () => {
  world.put('voice/welcome.md', TEXT)
  await studio.reload()
  await studio.open('welcome.md')
  await until(() => expect(line()?.closest('.item').dataset.id).toBe(studio.script.items[0].id))
})

const line = () => $('#script .item[data-kind="line"] .text')
// write puts words into a line, as somebody does who types there.
const write = (el, text) => {
  el.focus()
  el.textContent = text
  el.dispatchEvent(new InputEvent('input', { bubbles: true, inputType: 'insertText' }))
}
const text = () => world.text('voice/welcome.md')

it('writes what was typed as soon as the hands go elsewhere, since the page may be gone a moment later', async () => {
  write(line(), 'Good morning.')
  await new Promise((done) => setTimeout(done, 50))
  expect(text()).toBe(TEXT) // the hands are still at it
  line().dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  await new Promise((done) => setTimeout(done, 50))
  expect(text()).toBe(TEXT.replace('Hello there.', 'Good morning.'))
})

it('says for as long as it lasts that the file did not get it, on every page, and marks the tab', async () => {
  const { write: writes } = world.bridge.files
  world.bridge.files.write = async () => Promise.reject(Object.assign(new Error('welcome.md could not be written: the disk is full'), { kind: 'unavailable' }))
  write(line(), 'Good evening.')
  line().dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  const says = 'welcome.md could not be written: the disk is full. What you wrote is kept here, and tried again.'
  await until(() => expect(words($('#owed'))).toBe(says))
  await until(() => expect(app).toMatchObject({ title: 'Welcome', dirty: true }))
  press($$('#left button').find((el) => words(el) === 'Pronunciations'))
  await until(() => expect([studio.place, words($('#owed'))]).toEqual(['words', says]))
  world.bridge.files.write = writes
  await studio.steps.owing[0].owed.again()
  await until(() => expect(app).toMatchObject({ title: 'Pronunciations', dirty: false }))
  expect([words($('#owed')), $('#owed').children.length, text(), world.toasts]).toEqual(['', 0, TEXT.replace('Hello there.', 'Good evening.'), []])
})

it('begins in a project whose folder was away once that is back, and goes on through its next absence', async () => {
  const away = { id: 'garden', name: 'Garden', root: '/home/ada/garden', missing: true }
  const { missing, ...there } = away
  await world.emit('project.changed', away)
  expect([missing, studio.loaded]).toEqual([true, false])
  await world.emit('project.changed', there)
  expect(studio.library?.scripts.map(({ path }) => path)).toContain('welcome.md')
  const { library } = studio
  await world.emit('project.changed', away)
  await world.emit('project.changed', there)
  expect(studio.library).toBe(library)
})

it('goes to a sound of the project that somebody came for, or to all of them, from any place', async () => {
  for (let i = 10; i < 26; i++) world.put(`assets/sounds/${i}.ogg`, new Uint8Array(100))
  await studio.reload()
  const seen = []
  Element.prototype.scrollIntoView = function () {
    seen.push(words(this).slice(0, 23))
  }
  const rows = () => $$('#sounds-title + .sounds > li')
  const on = () => rows().filter((el) => 'on' in el.dataset).map((el) => words($('b', el)))
  await world.emit('opened', { context: { sound: 'assets/sounds/12.ogg' } })
  expect([studio.place, rows().length, on(), seen.splice(0)]).toEqual(['home', 12, ['12.ogg'], [expect.stringMatching(/^12\.ogg/)]])
  expect(document.activeElement.getAttribute('aria-label')).toBe('Play 12.ogg')
  // One that is not among the first of them has all of them shown.
  await studio.open('welcome.md')
  await world.emit('opened', { context: { sound: 'assets/sounds/25.ogg' } })
  expect([rows().length, on(), document.activeElement.getAttribute('aria-label')]).toEqual([16, ['25.ogg'], 'Play 25.ogg'])
  seen.length = 0
  await world.emit('opened', { context: { sounds: true } })
  expect([seen, on()]).toEqual([['Sounds in the project'], ['25.ogg']])
})

it('makes one new script of a double click, and has its name written over at once', async () => {
  const button = $('#left button[aria-label="New script"]')
  press(button)
  press(button)
  await until(() => expect(studio.doc.path).toBe('new-script.md'))
  await new Promise((done) => setTimeout(done, 50))
  expect(world.paths().filter((path) => path.includes('new-script'))).toEqual(['voice/new-script.md'])
})

it('copies what lines say, each with who says it, and nothing of one that says nothing', async () => {
  const copy = vi.fn(async () => {})
  const script = read('# Tour\n\nKenzie: Welcome to\nthe shop.\n\nOwen: Hello!\n')
  script.items.push(lineOf('', 'Owen'))
  const studio = { script, model: {}, bridge: { ui: { copy } } }
  const entry = (...ids) => lineMenu(studio, ids, '', {}).find((one) => one?.title === 'Copy')
  const [host, guest, silent] = script.items.filter(({ kind }) => kind === 'line').map(({ id }) => id)
  await entry(host, silent, guest).run()
  expect(copy).toHaveBeenCalledWith({ text: 'Kenzie: Welcome to\nthe shop.\n\nOwen: Hello!' })
  expect([entry(host).disabled, entry(silent).disabled]).toEqual([false, true])
})

it('gives one line of several to somebody else, and leaves the others with who says them', () => {
  const script = read('# Tour\n\nKenzie: One.\n\nKenzie: Two.\n\nKenzie: Three.\n\nOwen: Four.\n')
  const studio = { script, model: {}, edit: (what, change) => change(script) }
  const says = () => script.items.filter(({ kind }) => kind === 'line').map(({ who }) => who)
  const said = (...ids) => lineMenu(studio, ids, '', {}).find((one) => one?.title === 'Said by').items
  const [one, two, three, four] = script.items.filter(({ kind }) => kind === 'line').map(({ id }) => id)
  said(two).find((entry) => entry?.title === 'Somebody else').run()
  const [, other] = says()
  expect(says()).toEqual(['Kenzie', other, 'Kenzie', 'Owen'])
  expect(['Kenzie', 'Owen']).not.toContain(other)
  // Several that are picked all go to one more.
  said(three, four).find((entry) => entry?.title === 'Somebody else').run()
  const [, , third] = says()
  expect(says()).toEqual(['Kenzie', other, third, third])
  said(one).find((entry) => entry?.title === other).run()
  expect(says()).toEqual([other, other, third, third])
  expect(said(one).map((entry) => entry && [entry.title, entry.checked])).toEqual([[other, true], [third, false], null, ['Somebody else', undefined]])
})

it('says how long ago a sound was made so that nobody takes it for how long it is', () => {
  const now = Date.now()
  expect([0, 3 * 60_000, 5 * 3_600_000, 50 * 3_600_000].map((past) => ago(now - past, now))).toEqual(['just now', '3 min ago', '5 h ago', '2 d ago'])
})

it('cuts a line that says nothing without touching the clipboard', async () => {
  studio.edit('Add a line', (script) => void script.items.push(lineOf('', 'Kenzie')))
  const setData = vi.fn()
  const cut = async (n) => {
    document.activeElement.blur()
    getSelection().removeAllRanges()
    studio.picked = new Set([studio.script.items[n].id])
    document.dispatchEvent(Object.assign(new Event('cut', { bubbles: true, cancelable: true }), { clipboardData: { setData } }))
    await new Promise((done) => setTimeout(done, 20))
    return studio.script.items.length
  }
  expect([await cut(2), setData.mock.calls]).toEqual([2, []])
  expect([await cut(1), setData.mock.calls]).toEqual([1, [['text/plain', 'Amy: And hello to you.']]])
})

it('saves a copy of a sound, and none of one that is not there any more', async () => {
  const save = vi.fn(async () => ({ path: 'welcome.wav' }))
  const { run } = soundMenu({ tape: {}, bridge: { ui: { save } } }, { name: 'welcome.wav', path: 'voice/welcome.wav', href: '~project/voice/welcome.wav' }, {}).find((one) => one?.title === 'Save a copy')
  const answers = vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(new Response('404 page not found', { status: 404 })).mockResolvedValueOnce(new Response('RIFF'))
  await expect(run()).rejects.toThrow('welcome.wav is not there any more')
  expect(save).not.toHaveBeenCalled()
  await run()
  expect(save.mock.calls.map(([{ name, data }]) => [name, data.size])).toEqual([['welcome.wav', 4]])
  answers.mockRestore()
})
