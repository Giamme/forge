// Speak's engine without its model: which word is said when, how a project says its words, the thread the model is in, and
// the sounds that are made ahead of being heard.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { align } from '../../../extensions/speak/engine/align.js'
import { Engine } from '../../../extensions/speak/engine/engine.js'
import { wordsOf } from '../../../extensions/speak/engine/pieces.js'
import { Sounds } from '../../../extensions/speak/engine/sounds.js'
import { VOICES } from '../../../extensions/speak/engine/voices.js'
import { isAddress, sayAs, USUAL, wordsIn } from '../../../extensions/speak/engine/words.js'

describe('which word is said when', () => {
  const of = (text, spoken, said) => align(text, spoken.split(' '), said).map(({ at, end, first, last }) => [text.slice(at, end), spoken.split(' ').slice(first, last + 1).join(' ')])

  it('is known for words that are said as they are written, and for those that are not', () => {
    const said = (word) => ({ '87%': 'eighty seven percent', 'src/app.ts': 'source slash app dot TS', '&': 'and' })[word] ?? word
    expect(of('It is 87% done in src/app.ts & “more”.', 'It is eighty seven percent done, in source slash app dot TS and more.', said)).toEqual([
      ['It', 'It'],
      ['is', 'is'],
      ['87%', 'eighty seven percent'],
      ['done', 'done,'],
      ['in', 'in'],
      ['src/app.ts', 'source slash app dot TS'],
      ['&', 'and'],
      ['“more”.', 'more.'],
    ])
    expect(of('a – b', 'a b', (word) => (word === '–' ? '' : word))).toEqual([['a', 'a'], ['b', 'b']])
    expect(of('', '', undefined)).toEqual([])
  })

  it('is known by the sounds too, where two words are said as one or one as three', () => {
    const lay = (sounds, alone) => wordsOf(sounds.split(' '), alone.map((one) => one.split(' ').filter(Boolean))).map((words) => words.map(({ word }) => word))
    expect(lay('wɪððə dˈɑːks, ɪɾ ɪz ˈeɪɾi', ['wɪð', 'ðˈʌ', 'dˈɑːks', '', 'ɪt', 'ɪz', 'ˈeɪɾi'])).toEqual([[0, 1], [2], [4], [5], [6]])
    expect(lay('hiː ɡˈeɪv ɪt tə hɜː fɔːɹɐ wˌaɪl.', ['hiː', 'ɡˈeɪv', 'ɪt', 'tˈuː', 'hɜː', 'fɔːɹ', 'ˈeɪ', 'wˌaɪl.'])).toEqual([[0], [1], [2], [3], [4], [5, 6], [7]])
    expect(lay('ðɪ ˌeɪ pˌiː ˈaɪ', ['ðˈʌ', 'ˌeɪ pˌiː ˈaɪ'])).toEqual([[0], [1], [1], [1]])
    const [both] = wordsOf(['ʌvðə'], [['ʌv'], ['ðˈʌ']])
    expect(both.map(({ from, to }) => [from, to])).toEqual([[0, 0.5], [0.5, 1]])
    expect(wordsOf([], [])).toEqual([])
  })
})

describe('a project’s own words', () => {
  it('are said in place of what is written, in any case unless a capital is in them', () => {
    const say = sayAs({ kubectl: 'cube control', API: 'A P I', 'gh pages': 'G H pages', 'c++': 'see plus plus' })
    expect(say('Kubectl, the API and an api; gh pages in C++, not mykubectl')).toBe('cube control, the A P I and an api; G H pages in see plus plus, not mykubectl')
    expect(sayAs({})('**As** it `is`')).toBe('As it is')
    expect(sayAs({ Constructor: 'con struck tor' })('Constructor, constructor')).toBe('con struck tor, constructor')
    expect(sayAs(USUAL)('src/index.jsx, high-res')).toBe('source/index.J S X, high-res')
  })

  it('are no addresses, which nobody has to learn', () => {
    const some = ['https://kettle.example/teas', 'ada@example.com', 'src/lib/app.ts', './run', '~/notes', 'kettle.example/teas', '/etc/hosts']
    expect(some.filter((word) => !isAddress(word))).toEqual([])
    expect(['CI/CD', 'Supabase', 'app.ts', 'v2.5', 'and/or', '50/50'].filter(isAddress)).toEqual([])
  })

  it('count for a text only where it has them', () => {
    const words = { kubectl: 'cube control', API: 'A P I' }
    expect(wordsIn(words, 'KUBECTL, an api')).toEqual({ kubectl: 'cube control' })
    expect(wordsIn(words, 'the API')).toEqual({ API: 'A P I' })
    expect(wordsIn({}, 'any')).toEqual({})
  })
})

describe('the thread with the voices', () => {
  let worker
  const bridge = () => ({
    models: { open: vi.fn(async () => ({ files: ['a.bin', 'b/c.json'], file: (path) => `/models/${path}` })) },
    worker: vi.fn(() => (worker = { postMessage: vi.fn(), terminate: vi.fn() })),
  })
  const hear = (data) => worker.onmessage({ data })
  const asked = () => worker.postMessage.mock.calls.map(([message]) => message)
  beforeEach(() => void vi.useFakeTimers())
  afterEach(() => void vi.useRealTimers())

  it('starts with the first who speaks, and goes when nobody has for a while', async () => {
    const tell = vi.fn()
    const own = bridge()
    const engine = new Engine(own, { rest: 1000, tell })
    const pieces = []
    const said = engine.say('Hi', 'm3', { words: { a: 'b' }, piece: (piece) => pieces.push(piece) })
    await vi.advanceTimersByTimeAsync(0)
    expect(asked()).toEqual([{ open: { 'a.bin': '/models/a.bin', 'b/c.json': '/models/b/c.json' } }, { say: { id: 1, text: 'Hi', voice: 'm3', words: { a: 'b' } } }])
    hear({ id: 1, piece: 'one' })
    hear({ id: 1, piece: 'two' })
    hear({ id: 1, done: true })
    await said
    expect(pieces).toEqual(['one', 'two'])
    await vi.advanceTimersByTimeAsync(900)
    const read = engine.reads('Hi', 'm3')
    await vi.advanceTimersByTimeAsync(900)
    hear({ id: 2, done: { text: 'hi', guessed: [] } })
    expect(await read).toEqual({ text: 'hi', guessed: [] })
    expect(worker.terminate).not.toHaveBeenCalled()
    await vi.advanceTimersByTimeAsync(1000)
    expect(worker.terminate).toHaveBeenCalled()
    expect(tell.mock.calls.map(([state]) => state)).toEqual(['opening', 'ready', 'away'])
    expect(own.models.open).toHaveBeenCalledTimes(1)
  })

  it('is told when nobody waits any more, and starts anew after it failed', async () => {
    const own = bridge()
    const engine = new Engine(own)
    const stop = new AbortController()
    const said = engine.say('Hi', 'm3', { signal: stop.signal })
    said.catch(() => {})
    await vi.advanceTimersByTimeAsync(0)
    stop.abort()
    await expect(said).rejects.toMatchObject({ kind: 'cancelled' })
    expect(asked().at(-1)).toEqual({ stop: 1 })
    const [one, two] = [engine.say('a', 'm3', {}), engine.reads('b', 'm3')]
    one.catch(() => {})
    two.catch(() => {})
    await vi.advanceTimersByTimeAsync(0)
    hear({ id: 3, wrong: 'no such word' })
    await expect(two).rejects.toThrow('no such word')
    hear({ wrong: 'no room' })
    await expect(one).rejects.toThrow('no room')
    expect(worker.terminate).toHaveBeenCalled()
    engine.reads('c', 'm3').catch(() => {})
    await vi.advanceTimersByTimeAsync(0)
    expect(own.worker).toHaveBeenCalledTimes(2)
    engine.close()
  })

  it('says why there is none where the model is not there, and asks again the next time', async () => {
    const own = bridge()
    own.models.open.mockRejectedValueOnce(Object.assign(new Error('not here yet'), { kind: 'unavailable' }))
    const engine = new Engine(own)
    await expect(engine.say('Hi', 'm3', {})).rejects.toMatchObject({ kind: 'unavailable' })
    expect(engine.state).toBe('away')
    engine.reads('Hi', 'm3').catch(() => {})
    await vi.advanceTimersByTimeAsync(0)
    expect(asked()).toHaveLength(2)
    engine.close()
  })
})

describe('the sounds of lines', () => {
  // A stand-in for the engine: each line waits until it is let go, or is stopped.
  const slow = () => {
    const asked = []
    return {
      asked,
      say: (text, voice, { words, signal, piece }) =>
        new Promise((resolve, reject) => {
          asked.push({ text, voice, words, piece: (n = 2400) => piece({ samples: new Int16Array(n).fill(9000), marks: [{ at: 0, end: 1, from: 0, to: 0.1 }] }), done: resolve, fail: reject })
          signal.addEventListener('abort', () => reject(Object.assign(new Error('stopped'), { kind: 'cancelled' })))
        }),
    }
  }
  const later = () => new Promise((done) => setTimeout(done))
  const line = (text, voice = 'm3') => ({ text, voice })

  it('are made in the order in which they are wanted, and once', async () => {
    const engine = slow()
    const tell = vi.fn()
    const sounds = new Sounds(engine, { tell })
    sounds.want([line('a'), line('b'), line(' '), line('a')])
    expect(engine.asked.map(({ text }) => text)).toEqual(['a'])
    engine.asked[0].piece()
    expect(sounds.of(line('a'))).toMatchObject({ seconds: 0.1, done: false })
    engine.asked[0].piece(4800)
    engine.asked[0].done()
    await later()
    expect(sounds.of(line('a'))).toMatchObject({ done: true, pieces: [{ from: 0, seconds: 0.1 }, { from: 0.1, seconds: 0.2 }] })
    expect(sounds.of(line('a')).shape).toHaveLength(15)
    expect(engine.asked.map(({ text }) => text)).toEqual(['a', 'b'])
    engine.asked[1].done()
    await later()
    expect(engine.asked).toHaveLength(2)
    expect(sounds.of(line('a', 'd03'))).toBeNull()
    expect(tell).toHaveBeenCalled()
  })

  it('turn to what is wanted now, but not from what somebody waits for', async () => {
    const engine = slow()
    const sounds = new Sounds(engine)
    sounds.want([line('a'), line('b')])
    sounds.want([line('c')])
    await later()
    expect(engine.asked.map(({ text }) => text)).toEqual(['a', 'c'])
    const whole = sounds.whole(line('d'))
    await later()
    expect(engine.asked.at(-1).text).toBe('d')
    sounds.want([line('e')])
    await later()
    expect(engine.asked.at(-1).text).toBe('d')
    engine.asked.at(-1).piece()
    engine.asked.at(-1).done()
    expect(await whole).toMatchObject({ done: true, seconds: 0.1 })
    await later()
    expect(engine.asked.at(-1).text).toBe('e')
    expect(await sounds.whole(line('d'))).toBe(await whole)
  })

  it('follow the words that the project says its own way, in the lines that have them', async () => {
    const engine = slow()
    let words = {}
    const sounds = new Sounds(engine, { words: () => words })
    sounds.want([line('kubectl'), line('other')])
    engine.asked[0].done()
    await later()
    engine.asked[1].done()
    await later()
    words = { kubectl: 'cube control' }
    expect(sounds.of(line('kubectl'))).toBeNull()
    expect(sounds.of(line('other'))).toMatchObject({ done: true })
    sounds.want([line('kubectl'), line('other')])
    expect(engine.asked.at(-1)).toMatchObject({ text: 'kubectl', words })
  })

  it('that failed are tried again when somebody says so', async () => {
    const engine = slow()
    const sounds = new Sounds(engine)
    const whole = sounds.whole(line('a'))
    sounds.want([line('a')])
    engine.asked[0].fail(new Error('no'))
    await expect(whole).rejects.toThrow('no')
    await later()
    expect(engine.asked).toHaveLength(1)
    expect(sounds.of(line('a')).wrong).toBe('no')
    sounds.again()
    expect(engine.asked).toHaveLength(2)
  })

  it('give their room back, the one used longest ago first', async () => {
    const engine = slow()
    const sounds = new Sounds(engine, { room: 45 * 2400 })
    for (const text of ['a', 'b', 'c']) {
      sounds.want([line(text)])
      engine.asked.at(-1).piece(20 * 2400)
      engine.asked.at(-1).done()
      await later()
    }
    expect(['a', 'b', 'c'].map((text) => !!sounds.of(line(text)))).toEqual([false, true, true])
  })
})

it('has ten voices with names, ids and words of their own', () => {
  expect(new Set(VOICES.map(({ name }) => name)).size).toBe(10)
  expect(new Set(VOICES.map(({ id }) => id)).size).toBe(10)
})
