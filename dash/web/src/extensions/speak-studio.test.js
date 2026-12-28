// What Speak's page shows, when the project's files answer late: a person who went on stays where they went.
import { describe, expect, it, onTestFinished, vi } from 'vitest'
import { length, line } from '../../../extensions/speak/doc/script.js'
import { Studio } from '../../../extensions/speak/view/studio.js'
import { speakWorld } from './speak-world.js'

const SHOP = { id: 'shop', name: 'Shop', root: '/home/ada/shop' }
const FILES = {
  'voice/welcome.md': '# Welcome\n\nKenzie: Hello there.\n',
  'docs/brewing.md': '# Brewing\n\nPour the water slowly.\n',
}

async function opened() {
  const world = speakWorld(FILES)
  const studio = new Studio(world.bridge, { engine: world.engine })
  await studio.start(SHOP)
  return { world, studio }
}

// late holds one method of the project's files back until it is let go.
function late(world, method) {
  const { files } = world.bridge
  const answer = files[method]
  let go
  const held = new Promise((done) => (go = done))
  files[method] = async (what) => (await held, answer(what))
  return () => {
    files[method] = answer
    go()
  }
}

describe('a person who goes on before the answer comes', () => {
  const WAYS = [
    ['opens a script', 'read', (studio) => studio.open('welcome.md')],
    ['listens to a document', 'read', (studio) => studio.read('docs/brewing.md')],
    ['begins a script', 'write', (studio) => studio.make()],
    ['copies one', 'write', (studio) => studio.copy(studio.library.scripts[0])],
  ]
  it.each(WAYS)('%s, and stays where they went', async (_, method, does) => {
    const { world, studio } = await opened()
    const go = late(world, method)
    const did = does(studio)
    studio.go('words')
    go()
    await did
    expect([studio.place, studio.doc, studio.reading]).toEqual(['words', null, null])
    // What was written is there all the same.
    expect(studio.library.scripts).toHaveLength(method === 'write' ? 2 : 1)
  })

  it.each(WAYS)('%s, and has another project by then', async (_, method, does) => {
    const { world, studio } = await opened()
    const go = late(world, method)
    const did = does(studio)
    const next = studio.start({ ...SHOP, id: 'other' })
    go()
    await Promise.all([did, next])
    expect([studio.place, studio.doc, studio.reading]).toEqual(['home', null, null])
  })

  it('keeps what is read aloud as a script, and is not taken to it', async () => {
    const { world, studio } = await opened()
    await studio.read('docs/brewing.md')
    const go = late(world, 'write')
    const did = studio.keep()
    studio.go('aloud')
    go()
    expect(await did).toBe(false)
    expect([studio.place, world.text('voice/brewing.md')]).toEqual(['aloud', '# Brewing\n\nKenzie: Pour the water slowly.\n'])
  })
})

it('takes each press of undo and redo in its turn, also those that come before the last is written', async () => {
  const { world, studio } = await opened()
  await studio.open('welcome.md')
  const text = () => world.text('voice/welcome.md').split('\n').at(-2)
  for (const said of ['Good morning.', 'Good evening.']) {
    studio.edit('Edit the line', (script) => (script.items[0].text = said))
    await studio.doc.flush()
  }
  const go = late(world, 'write')
  const pressed = [true, true, false].map((undo) => studio.back(undo)) // Ctrl Z, Ctrl Z, Ctrl Shift Z
  go()
  await Promise.all(pressed)
  expect([text(), studio.doc.script.items[0].text]).toEqual(['Kenzie: Good morning.', 'Good morning.'])
  await studio.back(false)
  expect(text()).toBe('Kenzie: Good evening.')
})

it('takes a step back in the script where undo was pressed, also when another is open by its turn', async () => {
  const { world, studio } = await opened()
  world.put('voice/closing.md', '# Closing\n\nOwen: We close at six.\n')
  await studio.reload()
  for (const [name, words] of [['closing', 'We close at eight.'], ['welcome', 'Good morning.'], ['welcome', 'Good evening.']]) {
    await studio.open(`${name}.md`)
    studio.edit('Edit the line', (script) => (script.items[0].text = words))
    await studio.doc.flush()
  }
  const go = late(world, 'write')
  const pressed = [studio.back(), studio.back()]
  await studio.open('closing.md')
  go()
  await Promise.all(pressed)
  expect([world.text('voice/welcome.md'), world.text('voice/closing.md')]).toEqual([FILES['voice/welcome.md'], '# Closing\n\nOwen: We close at eight.\n'])
  expect([studio.doc.path, studio.hands]).toEqual(['closing.md', null])
})

it('leaves another project alone that is picked before the turn of a press has come', async () => {
  const { world, studio } = await opened()
  await studio.open('welcome.md')
  studio.edit('Edit the line', (script) => (script.items[0].text = 'Good morning.'))
  await studio.doc.flush()
  const go = late(world, 'write')
  const pressed = [studio.back(), studio.remove(studio.library.scripts[0])]
  await studio.start({ ...SHOP, id: 'other' })
  go()
  await Promise.all(pressed)
  expect([world.has('voice/welcome.md'), world.toasts]).toEqual([true, []])
})

it('says in one line that lasts why a file did not get what was written, wherever the person is, and not in notices', async () => {
  vi.useFakeTimers()
  onTestFinished(() => void vi.useRealTimers())
  const { world, studio } = await opened()
  await studio.open('welcome.md')
  const { write } = world.bridge.files
  world.bridge.files.write = async () => Promise.reject(Object.assign(new Error('welcome.md could not be written: the disk is full'), { kind: 'unavailable' }))
  for (const said of ['Good morning.', 'Good evening.']) studio.edit('Edit the line', (script) => (script.items[0].text = said))
  await vi.advanceTimersByTimeAsync(6000)
  studio.go('words')
  expect([studio.unwritten?.message, world.toasts]).toEqual(['welcome.md could not be written: the disk is full', []])
  await studio.open('welcome.md')
  expect(studio.script.items[0].text).toBe('Good evening.')
  world.bridge.files.write = write
  await vi.advanceTimersByTimeAsync(5000)
  expect([studio.unwritten, world.text('voice/welcome.md')]).toEqual([null, FILES['voice/welcome.md'].replace('Hello there.', 'Good evening.')])
  // One of a project that was left is told: its line is not there any more.
  world.bridge.files.write = async () => Promise.reject(Object.assign(new Error('welcome.md could not be written: the disk is full'), { kind: 'unavailable' }))
  studio.edit('Edit the line', (script) => (script.items[0].text = 'Good night.'))
  await studio.start({ ...SHOP, id: 'other' })
  await vi.advanceTimersByTimeAsync(100)
  expect([studio.unwritten, world.toasts.map(({ title }) => title)]).toEqual([null, ['welcome.md could not be written: the disk is full']])
})

it('deletes a sound once however often the key was pressed, and undo pressed at once brings that one back', async () => {
  const { world, studio } = await opened()
  world.put('voice/hello.ogg', 'a sound')
  await studio.reload()
  await studio.open('welcome.md')
  studio.edit('Edit the line', (script) => (script.items[0].text = 'Good morning.'))
  await studio.doc.flush()
  studio.go('home')
  const [sound] = studio.library.sounds
  const go = late(world, 'remove')
  const pressed = [studio.throwAway(sound), studio.throwAway(sound), studio.back()]
  go()
  await Promise.all(pressed)
  expect([world.has('voice/hello.ogg'), studio.library.sounds.length]).toEqual([true, 1])
  expect(world.text('voice/welcome.md')).toContain('Good morning.') // the step before it stays
  expect(world.toasts.map(({ title }) => title)).toEqual(['hello.ogg is deleted'])
})

it('a person who waits is taken to the script that was made', async () => {
  const { studio } = await opened()
  expect(await studio.make()).toBe(true)
  expect([studio.place, studio.doc.path]).toEqual(['script', 'new-script.md'])
})

it('each new script has a name of its own, and its file is called as the person calls it', async () => {
  const { studio } = await opened()
  for (let n = 0; n < 3; n++) await studio.make()
  const titles = () => studio.library.scripts.map(({ title }) => title).sort()
  expect(titles()).toEqual(['New script', 'New script 2', 'New script 3', 'Welcome'])
  await studio.open('new-script-2.md')
  studio.edit('Rename', (script) => void (script.title = 'Autumn sale'))
  await studio.doc.flush()
  await studio.named('New script 2')
  expect(studio.doc.path).toBe('autumn-sale.md')
  const [welcome] = studio.library.scripts.filter(({ title }) => title === 'Welcome')
  await studio.copy(welcome)
  await studio.copy(welcome)
  expect(titles()).toEqual(['Autumn sale', 'New script', 'New script 3', 'Welcome', 'Welcome copy', 'Welcome copy 2'])
})

it('a script without a word lasts no time, open or not', async () => {
  const { studio } = await opened()
  await studio.make()
  studio.edit('Begin a line', (script) => void script.items.push(line('', 'Kenzie')))
  expect(length(studio.doc.script)).toBe(0)
  studio.edit('Write', (script) => void (script.items[0].text = 'Good morning, everyone.'))
  const end = studio.timeline.at(-1)
  expect(length(studio.doc.script)).toBeCloseTo(end.from + end.seconds)
})
