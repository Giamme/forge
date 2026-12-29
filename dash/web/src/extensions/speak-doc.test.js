// Speak's documents: a script that is open while others write in it too, and what the project has to say.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Doc } from '../../../extensions/speak/doc/doc.js'
import { fileName, FOLDER, free, Library } from '../../../extensions/speak/doc/library.js'
import { empty, line, lines } from '../../../extensions/speak/doc/script.js'
import { Steps } from '../../../internal/extensions/kit/steps.js'
import { fakeBridge } from './fake-bridge.js'

const TEXT = '# Welcome\n\nAmy: One.\n\nTwo.\n\nJack: Three.\n'
const start = async (files = { 'voice/welcome.md': TEXT }) => {
  const lab = fakeBridge(files, { rooted: true })
  return { ...lab, steps: await Steps.open(lab.bridge, { folder: FOLDER }) }
}
const say = (text) => (script) => (lines(script)[0].text = text)

beforeEach(() => void vi.useFakeTimers({ now: new Date('2026-12-23T10:00:00Z') }))
afterEach(() => void vi.useRealTimers())

describe('a script that is open', () => {
  it('is written once the hands rest, and what is typed in one line is one step', async () => {
    const { steps, text, log } = await start()
    const doc = await Doc.open(steps, 'welcome.md')
    for (const typed of ['One.', 'One m', 'One mor', 'One more.']) {
      doc.type('Edit the line', 'line 1', say(typed))
      await vi.advanceTimersByTimeAsync(300)
    }
    expect(log.filter((row) => row.startsWith('write'))).toEqual([])
    expect(doc.undoes.title).toBe('Edit the line')
    await vi.advanceTimersByTimeAsync(600)
    expect(text('voice/welcome.md')).toBe(TEXT.replace('One.', 'One more.'))
    await vi.advanceTimersByTimeAsync(3000)
    doc.type('Edit the line', 'line 1', say('One more time.'))
    await doc.flush()
    expect(steps.list).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(30_000)
    doc.type('Edit the line', 'line 1', say('Once.'))
    await doc.undo()
    expect(text('voice/welcome.md')).toBe(TEXT.replace('One.', 'One more time.'))
    await doc.undo()
    expect(text('voice/welcome.md')).toBe(TEXT)
    expect(lines(doc.script)[0].text).toBe('One.')
    expect(doc.undoes).toBeNull()
    await doc.redo()
    expect(lines(doc.script)[0].text).toBe('One more time.')
  })

  it('keeps what others write in other places, and theirs where both wrote the same', async () => {
    const { steps, text, put } = await start()
    const doc = await Doc.open(steps, 'welcome.md')
    const ids = lines(doc.script).map(({ id }) => id)
    doc.type('Edit the line', 'line 1', say('Uno.'))
    put('voice/welcome.md', TEXT.replace('Three.', 'Three!\n\nFour.'))
    await doc.flush()
    expect(text('voice/welcome.md')).toBe(TEXT.replace('One.', 'Uno.').replace('Three.', 'Three!\n\nFour.'))
    expect(lines(doc.script).slice(0, 2).map(({ id }) => id)).toEqual(ids.slice(0, 2))
    await doc.undo()
    expect(text('voice/welcome.md')).toBe(TEXT.replace('Three.', 'Three!\n\nFour.'))

    doc.type('Edit the line', 'line 1', say('Eins.'))
    put('voice/welcome.md', text('voice/welcome.md').replace('One.', 'Un.'))
    await expect(doc.flush()).rejects.toThrow('what they wrote stays')
    expect(lines(doc.script)[0].text).toBe('Un.')
    expect(text('voice/welcome.md')).toContain('Amy: Un.')
  })

  it('has a step hold only what was typed here, whatever others wrote in between', async () => {
    const { steps, text, put } = await start()
    const doc = await Doc.open(steps, 'welcome.md')
    doc.type('Edit the line', 'line 1', say('Uno.'))
    await doc.flush()
    doc.type('Edit the line', 'line 1', say('Uno, due.'))
    put('voice/welcome.md', text('voice/welcome.md').replace('Three.', 'Tre.'))
    await doc.follow()
    doc.type('Edit the line', 'line 1', say('Uno, due, tre.'))
    await doc.flush()
    expect(text('voice/welcome.md')).toBe(TEXT.replace('One.', 'Uno, due, tre.').replace('Three.', 'Tre.'))
    expect(steps.list).toHaveLength(1)
    await doc.undo()
    expect(text('voice/welcome.md')).toBe(TEXT.replace('Three.', 'Tre.'))
    await doc.redo()
    expect(text('voice/welcome.md')).toBe(TEXT.replace('One.', 'Uno, due, tre.').replace('Three.', 'Tre.'))
  })

  it('stays as somebody wrote it until it is changed here', async () => {
    const byHand = '#   Welcome\n\nAmy:   One.\n\n\n\n[pause 400ms]\n\nTwo.\n'
    const { steps, text, log } = await start({ 'voice/welcome.md': byHand })
    const doc = await Doc.open(steps, 'welcome.md')
    expect(doc.dirty).toBe(false)
    expect(await doc.change('Nothing', () => {})).toBeNull()
    expect(log.some((row) => row.startsWith('write'))).toBe(false)
    await doc.change('A voice', (script) => (lines(script)[1].who = 'Jack'))
    expect(text('voice/welcome.md')).toBe('# Welcome\n\nAmy: One.\n\nJack: Two.\n')
    await doc.undo()
    expect(text('voice/welcome.md')).toBe(byHand)
  })

  // full has the disk be full until it is let go.
  function full(bridge) {
    const { write } = bridge.files
    bridge.files.write = async ({ path }) => Promise.reject(Object.assign(new Error(`${path} could not be written: the disk is full`), { kind: 'unavailable' }))
    return () => (bridge.files.write = write)
  }

  it('keeps what its file does not get, and writes all of it as one step once the file takes it', async () => {
    const { bridge, steps, text } = await start()
    const tell = vi.fn()
    const doc = await Doc.open(steps, 'welcome.md', tell)
    const room = full(bridge)
    doc.type('Edit the line', 'line 1', say('One more.'))
    await vi.advanceTimersByTimeAsync(600)
    expect(tell.mock.calls).toEqual([[]])
    expect([steps.owing, doc.owed.why.message]).toEqual([[doc], 'welcome.md could not be written: the disk is full'])
    // It is tried again, and what comes meanwhile is kept as well. Nobody is told twice.
    await expect(doc.change('Add a line', (script) => void script.items.push(line('Three.', 'Amy')))).rejects.toThrow('the disk is full')
    doc.type('Edit the line', 'line 1', say('One more time.'))
    await vi.advanceTimersByTimeAsync(11_000)
    expect(tell).toHaveBeenCalledTimes(1)
    expect([text('voice/welcome.md'), steps.list]).toEqual([TEXT, []])
    // Whoever comes back to it finds it as they left it.
    expect(await Doc.open(steps, 'welcome.md', tell)).toBe(doc)
    room()
    await vi.advanceTimersByTimeAsync(5000)
    expect(text('voice/welcome.md')).toBe(doc.text)
    expect(doc.text).toBe(`${TEXT.replace('One.', 'One more time.')}\nAmy: Three.\n`)
    expect([steps.owing, doc.owed.why, tell.mock.calls]).toEqual([[], null, [[], []]])
    expect(steps.list).toHaveLength(1)
    await doc.undo()
    expect(text('voice/welcome.md')).toBe(TEXT)
    await vi.advanceTimersByTimeAsync(20_000)
    expect(text('voice/welcome.md')).toBe(TEXT)
  })

  it('takes back step by step what its file did not get, and then what it has', async () => {
    const { bridge, steps, text } = await start()
    const tell = vi.fn()
    const doc = await Doc.open(steps, 'welcome.md', tell)
    await doc.change('Say it in Italian', say('Uno.'))
    const room = full(bridge)
    doc.type('Edit the line', 'line 1', say('Uno due.'))
    doc.change('Say it in German', say('Eins.')).catch(() => {})
    expect(doc.undoes.title).toBe('Say it in German')
    expect((await doc.undo()).title).toBe('Say it in German')
    expect([lines(doc.script)[0].text, doc.undoes.title, doc.redoes]).toEqual(['Uno due.', 'Edit the line', null])
    expect(await doc.redo()).toBeNull()
    await doc.undo()
    expect([lines(doc.script)[0].text, steps.owing, tell.mock.calls.length]).toEqual(['Uno.', [], 2])
    room()
    await doc.undo()
    expect(text('voice/welcome.md')).toBe(TEXT)
  })

  it('says so when what it kept is lost, as somebody else wrote in the same line', async () => {
    const { bridge, steps, text, put } = await start()
    const tell = vi.fn()
    const doc = await Doc.open(steps, 'welcome.md', tell)
    const room = full(bridge)
    await expect(doc.change('Edit the line', say('Uno.'))).rejects.toThrow('the disk is full')
    room()
    put('voice/welcome.md', TEXT.replace('One.', 'Eins.'))
    await vi.advanceTimersByTimeAsync(5000)
    expect(tell.mock.calls).toEqual([[], [], [expect.objectContaining({ message: 'Somebody else changed the same line meanwhile: what they wrote stays' })]])
    expect(doc.text).toBe(text('voice/welcome.md'))
    // The same where something else was changed on top of it, which is written.
    full(bridge)
    await expect(doc.change('Edit the line', say('Un.'))).rejects.toThrow('the disk is full')
    room()
    put('voice/welcome.md', TEXT.replace('One.', 'Ein.'))
    await doc.change('Edit the last line', (script) => (lines(script).at(-1).text = 'Four.'))
    expect(tell.mock.calls.slice(3)).toEqual([[], [expect.objectContaining({ message: expect.stringContaining('what they wrote stays') })], []])
    expect(text('voice/welcome.md')).toBe(TEXT.replace('One.', 'Ein.').replace('Three.', 'Four.'))
  })

  it('does not try again behind the back of an AI, which was told', async () => {
    const { bridge, steps, text } = await start()
    const doc = await Doc.open(steps, 'welcome.md')
    const room = full(bridge)
    await expect(doc.change('Edit the line', say('Uno.'))).rejects.toThrow('the disk is full')
    room()
    await vi.advanceTimersByTimeAsync(20_000)
    expect([text('voice/welcome.md'), steps.owing]).toEqual([TEXT, []])
  })

  it('says so when the file is gone', async () => {
    const { steps, bridge } = await start()
    await expect(Doc.open(steps, 'other.md')).rejects.toMatchObject({ kind: 'unavailable' })
    const doc = await Doc.open(steps, 'welcome.md')
    await bridge.files.remove({ folder: FOLDER, path: 'welcome.md' })
    expect(await doc.follow()).toBe(false)
    await expect(doc.change('Say more', say('More.'))).rejects.toMatchObject({ kind: 'unavailable' })
  })
})

describe('what a project has to say', () => {
  it('has documents to listen to, which are no scripts, for a page that wants them', async () => {
    const { bridge, put } = await start({ 'voice/a.md': '# One\n', 'readme.md': '# Read me\n', 'docs/notes.txt': 'Notes.\n' })
    put('docs/plan.md', '# The plan\n')
    const library = new Library(bridge, { docs: true })
    await library.load()
    expect(library.docs.map(({ path }) => path).sort()).toEqual(['docs/notes.txt', 'docs/plan.md', 'readme.md'])
    expect(library.docs[0]).toMatchObject({ path: 'docs/plan.md', name: 'plan.md' }) // the newest first
    // What nobody listens to is newer, and comes last.
    const aside = ['LICENSE.md', 'site/fonts/Fraunces-OFL.txt', 'requirements-dev.txt', 'THIRD_PARTY_NOTICES.txt', 'tests/README.md', 'vendor/a/readme.md']
    for (const path of aside) put(path, 'Text.\n')
    put('docs/licensing.md', '# How we license it\n')
    await library.load()
    const [first, ...others] = library.docs.map(({ path }) => path)
    expect(first).toBe('docs/licensing.md')
    expect(others.slice(3).sort()).toEqual(aside.sort())
    const without = new Library(bridge)
    await without.load()
    expect(without.docs).toEqual([])
  })

  it('is its scripts, its sounds and its own way to say words', async () => {
    const { bridge, put, log } = await start({ 'voice/a.md': '# One\n\nHello.\n', 'voice/tour/b.md': 'No title.\n', 'voice/words.json': '{"kubectl": "cube control", "x": 3}', 'assets/hi.ogg': 'o', 'readme.md': '# No' })
    const library = new Library(bridge)
    await library.load()
    expect(library.scripts.map(({ path, title }) => [path, title])).toEqual([['tour/b.md', 'b'], ['a.md', 'One']])
    expect(library.sounds.map(({ path, name }) => [path, name])).toEqual([['assets/hi.ogg', 'hi.ogg']])
    expect(library.words).toEqual({ kubectl: 'cube control' })
    log.length = 0
    put('voice/a.md', '# Two\n')
    await library.load()
    expect(library.scripts[0].title).toBe('Two')
    expect(log).toEqual(['read words.json', 'read a.md'])
  })

  it('is nothing in a project that never spoke', async () => {
    const library = new Library((await start({})).bridge)
    await library.load()
    expect(library).toMatchObject({ scripts: [], sounds: [], words: {}, folders: [] })
  })

  it('gets scripts with names of their own, and its words in one step each', async () => {
    const { bridge, steps, text, paths } = await start({ 'a/1.wav': '', 'b/2.ogg': '', 'b/3.ogg': '' })
    const library = new Library(bridge)
    await library.load()
    expect(library.folders).toEqual(['b', 'a'])
    const script = { ...empty('Welcome to Ada’s café!'), items: [line('Hello.', 'Amy')] }
    expect(await library.make(steps, script, 'You')).toBe('welcome-to-adas-cafe.md')
    await library.load()
    expect(await library.make(steps, script, 'You')).toBe('welcome-to-adas-cafe-2.md')
    await library.say(steps, 'nginx', 'engine x', 'You')
    await library.say(steps, 'API', 'A P I', 'You')
    expect(text('voice/words.json')).toBe('{\n  "API": "A P I",\n  "nginx": "engine x"\n}\n')
    await library.say(steps, 'API', null, 'You')
    expect(steps.list.map(({ title }) => title)).toEqual(['New script Welcome to Ada’s café!', 'New script Welcome to Ada’s café!', 'Say “nginx” as “engine x”', 'Say “API” as “A P I”', 'Say “API” as it is written'])
    await steps.undo()
    await steps.undo()
    await steps.undo()
    expect(paths()).not.toContain('voice/words.json')
  })

  it('gives a script the next name where one has it that the library has not seen yet', async () => {
    const { bridge, steps, paths } = await start({ 'voice/news.md': TEXT })
    const library = new Library(bridge)
    const make = () => library.make(steps, { ...empty('News'), items: [line('Hello.', 'Amy')] }, 'You')
    expect(await Promise.all([make(), make()])).toEqual(['news-2.md', 'news-3.md'])
    const doc = await Doc.open(steps, 'news-3.md')
    await doc.rename(library.open('news.md'))
    expect(doc.path).toBe('news-4.md')
    await steps.undo()
    expect(paths()).toEqual(['voice/news-2.md', 'voice/news-3.md', 'voice/news.md'])
  })

  it('keeps both words where two are given at the same moment', async () => {
    const { bridge, steps, put, text } = await start({ 'voice/words.json': '{\n  "nginx": "engine x"\n}\n' })
    const library = new Library(bridge)
    // Somebody writes in the list right after it was read, once.
    const { read } = bridge.files
    bridge.files.read = async (what) => {
      const said = await read(what)
      bridge.files.read = read
      put('voice/words.json', '{\n  "kubectl": "cube control",\n  "nginx": "engine x"\n}\n')
      return said
    }
    await library.say(steps, 'API', 'A P I', 'You')
    expect(library.words).toEqual({ API: 'A P I', kubectl: 'cube control', nginx: 'engine x' })
    expect(JSON.parse(text('voice/words.json'))).toEqual(library.words)
    await steps.undo()
    expect(JSON.parse(text('voice/words.json'))).toEqual({ kubectl: 'cube control', nginx: 'engine x' })
  })

  it('leaves a list alone that does not read as one, and says so', async () => {
    const { bridge, steps, put, text } = await start({ 'voice/a.md': '# One\n', 'voice/words.json': '' })
    const library = new Library(bridge)
    for (const other of ['null', '["hello"]', '3', '{"nginx": "engine x",}']) {
      put('voice/words.json', other)
      await library.load()
      expect(library.scripts).toHaveLength(1)
      expect([library.words, library.unread]).toEqual([{}, 'voice/words.json does not read as a list of words and how they are said. Put the file right, or delete it.'])
      await expect(library.say(steps, 'API', 'A P I', 'You')).rejects.toThrow(library.unread)
      expect(text('voice/words.json')).toBe(other)
    }
    put('voice/words.json', '{"nginx": "engine x", "x": 3}')
    await library.load()
    expect([library.words, library.unread]).toEqual([{ nginx: 'engine x' }, null])
    await library.say(steps, 'API', 'A P I', 'You')
    expect(library.words).toEqual({ API: 'A P I', nginx: 'engine x' })
    expect(JSON.parse(text('voice/words.json'))).toEqual({ API: 'A P I', nginx: 'engine x', x: 3 })
  })

  it('names files as files are named', () => {
    expect(fileName('  Ünder the hood: part 2 ')).toBe('under-the-hood-part-2')
    expect(fileName('你好')).toBe('你好')
    expect(fileName('?!')).toBe('script')
    expect(free('a.ogg', (path) => ['a.ogg', 'a-2.ogg'].includes(path))).toBe('a-3.ogg')
    expect(free('a.b/c', () => false)).toBe('a.b/c')
  })
})
