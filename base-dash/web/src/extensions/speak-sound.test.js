// Speak's sounds as numbers and files: their loudness, their files and the words that go with them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { cues, srt, vtt } from '../../../extensions/speak/sound/captions.js'
import { level, shape } from '../../../extensions/speak/sound/level.js'
import { mix } from '../../../extensions/speak/sound/mix.js'
import { shown } from '../../../extensions/speak/sound/job.js'
import { file, finer } from '../../../extensions/speak/sound/ogg.js'
import { record } from '../../../extensions/speak/sound/record.js'
import { wav } from '../../../extensions/speak/sound/wav.js'
import { speakWorld } from './speak-world.js'

const RATE = 24000
const tone = (seconds, { loud = 0.5, pitch = 220 } = {}) => Float32Array.from({ length: Math.round(seconds * RATE) }, (_, i) => loud * Math.sin((2 * Math.PI * pitch * i) / RATE))
const letters = (bytes, from, to) => String.fromCharCode(...bytes.subarray(from, to))

describe('the level', () => {
  it('is turned up by the voice’s gain, and no peak goes over -1 dB', () => {
    expect(Math.max(...level(tone(0.1), 0))).toBeCloseTo(0.5 * 32767, -2)
    expect(Math.max(...level(tone(0.1), 6))).toBeCloseTo(0.998 * 32767 * 0.893, -3)
    const loud = level(tone(0.2, { loud: 1.4 }), 3)
    expect(Math.max(...loud.map(Math.abs))).toBeLessThanOrEqual(Math.ceil(10 ** (-1 / 20) * 32767))
    // What is far from a peak stays as it was.
    const one = new Float32Array(2000).fill(0.1)
    one[1000] = 1.2
    expect([level(one)[0], level(one)[1999]]).toEqual([3277, 3277])
  })

  it('is drawn as it is heard', () => {
    const drawn = shape(level(Float32Array.from([...tone(0.1), ...new Float32Array(2400), ...tone(0.1, { loud: 0.01 })])), RATE)
    expect(drawn).toHaveLength(15)
    expect([drawn[2], drawn[7]]).toEqual([223, 0])
    expect(drawn[12]).toBeGreaterThan(30)
  })
})

describe('a file', () => {
  it('.wav says what it is, and holds every sample', () => {
    const samples = Int16Array.from([0, 1, -1, 32767, -32768])
    const bytes = wav(samples, RATE, { title: 'Hi', voice: 'Kenzie', by: 'Speak' })
    const view = new DataView(bytes.buffer)
    expect([letters(bytes, 0, 4), letters(bytes, 8, 16), view.getUint32(4, true)]).toEqual(['RIFF', 'WAVEfmt ', bytes.length - 8])
    expect([view.getUint16(22, true), view.getUint32(24, true), view.getUint16(34, true)]).toEqual([1, RATE, 16])
    expect(letters(bytes, 0, bytes.length)).toContain('INAM')
    const at = bytes.length - samples.length * 2
    expect(letters(bytes, at - 8, at - 4)).toBe('data')
    expect(Array.from({ length: 5 }, (_, i) => view.getInt16(at + i * 2, true))).toEqual([...samples])
    expect(wav(samples, RATE)).toHaveLength(44 + 10)
  })

  it('.ogg has its packets on pages whose sums are right', () => {
    const packets = Array.from({ length: 120 }, (_, i) => new Uint8Array(i === 7 ? 255 : 90).fill(i))
    const bytes = file(packets, { length: 120 * 960 - 400, rate: RATE, about: { title: 'Hi', voice: 'Amy', by: 'Speak' }, serial: 7 })
    const view = new DataView(bytes.buffer)
    const pages = []
    for (let at = 0; at < bytes.length; ) {
      const parts = bytes[at + 26]
      const sizes = bytes.subarray(at + 27, at + 27 + parts)
      const end = at + 27 + parts + sizes.reduce((sum, n) => sum + n, 0)
      const page = bytes.slice(at, end)
      page.fill(0, 22, 26)
      pages.push({ kind: bytes[at + 5], time: Number(view.getBigUint64(at + 6, true)), number: view.getUint32(at + 18, true), sum: view.getUint32(at + 22, true) === crc(page), packets: sizes.filter((n) => n < 255).length, text: letters(page, 27 + parts, 27 + parts + 8) })
      at = end
    }
    expect(pages).toEqual([
      { kind: 2, time: 0, number: 0, sum: true, packets: 1, text: 'OpusHead' },
      { kind: 0, time: 0, number: 1, sum: true, packets: 1, text: 'OpusTags' },
      { kind: 0, time: 48000, number: 2, sum: true, packets: 50, text: expect.any(String) },
      { kind: 0, time: 96000, number: 3, sum: true, packets: 50, text: expect.any(String) },
      { kind: 4, time: 120 * 960 - 400 + 312, number: 4, sum: true, packets: 20, text: expect.any(String) },
    ])
    expect(letters(bytes, 0, 400)).toContain('ARTIST=Amy')
  })

  it('is given to the encoder at its own rate with nothing added to it', () => {
    const wide = finer(level(tone(0.05, { pitch: 1000 })), 2)
    const right = Float32Array.from({ length: wide.length }, (_, i) => 0.5 * Math.sin((2 * Math.PI * 1000 * i) / (RATE * 2)))
    expect(Math.max(...wide.slice(100, -100).map((n, i) => Math.abs(n - right[i + 100])))).toBeLessThan(0.002)
    // Part after part it is the same as at once.
    const samples = level(tone(0.05, { pitch: 1000 }))
    expect([...finer(samples, 2, 0, 700), ...finer(samples, 2, 700, 5000)]).toEqual([...wide])
  })
})

// The sum of an Ogg page, bit by bit as its rules have it, for the file's own to be held against.
function crc(bytes) {
  let r = 0
  for (const byte of bytes) {
    r = (r ^ (byte << 24)) >>> 0
    for (let i = 0; i < 8; i++) r = r & 0x80000000 ? ((r << 1) ^ 0x04c11db7) >>> 0 : (r << 1) >>> 0
  }
  return r
}

const words = (text, { from = 0, each = 0.3, line = 'a', who = 'Amy' } = {}) => text.split(' ').map((word, i) => ({ text: word, from: from + i * each, to: from + (i + 1) * each - 0.05, line, who }))

describe('captions', () => {
  it('are cut where a sentence or a part of one ends, in two rows of one length', () => {
    const all = cues(words('Welcome to the shop. Ask for a feature in plain words, and forge plans it, builds it in small steps and shows what changed. Bye.'))
    expect(all.map(({ text }) => text)).toEqual(['Welcome to the shop. Ask for a feature\nin plain words, and forge plans it,', 'builds it in small steps\nand shows what changed.', 'Bye.'])
    expect(all[0].from).toBe(0)
    expect(all[1].from).toBeCloseTo(15 * 0.3)
    // The last one is short: it stays for a second.
    expect(all[2].to - all[2].from).toBeCloseTo(1)
  })

  it('begin anew with each line, and say who speaks where there are several', () => {
    const both = [...words('Is it <done>?'), ...words('Almost.', { from: 3661.5, line: 'b', who: 'Bob' })]
    expect(vtt(both)).toBe('WEBVTT\n\n00:00:00.000 --> 00:00:01.000\n<v Amy>Is it &lt;done&gt;?\n\n01:01:01.500 --> 01:01:02.500\n<v Bob>Almost.\n')
    expect(srt(both)).toBe('1\n00:00:00,000 --> 00:00:01,000\nIs it <done>?\n\n2\n01:01:01,500 --> 01:01:02,500\nAlmost.\n')
    expect(vtt(words('Alone.'))).not.toContain('<v')
  })
})

describe('a script put together', () => {
  it('has each line where the ones before it end, with their pauses', () => {
    const piece = (n, marks) => ({ samples: new Int16Array(n).fill(1), marks })
    const { samples, words: said } = mix(
      [
        { id: 'a', who: 'Amy', text: 'One two. Three.', pause: 0.5, sound: { pieces: [piece(1000, [{ at: 0, end: 3, from: 0, to: 0.5 }, { at: 4, end: 8, from: 0.5, to: 1 }]), piece(500, [{ at: 9, end: 15, from: 0.1, to: 0.4 }])] } },
        { id: 'b', who: 'Bob', text: 'Four.', pause: 9, sound: { pieces: [piece(200, [{ at: 0, end: 5, from: 0, to: 0.2 }])] } },
      ],
      1000,
    )
    expect(samples).toHaveLength(50 + 1500 + 500 + 200 + 300)
    expect([samples[49], samples[50], samples[1549], samples[1550], samples[2050], samples[2250]]).toEqual([0, 1, 1, 0, 1, 0])
    expect(said.map(({ text, from, who, line }) => [text, Number(from.toFixed(3)), who, line])).toEqual([['One', 0.05, 'Amy', 'a'], ['two.', 0.55, 'Amy', 'a'], ['Three.', 1.15, 'Amy', 'a'], ['Four.', 2.05, 'Bob', 'b']])
  })
})

describe('lines made into files', () => {
  const line = (id, text, who = 'Amy') => ({ id, who, text, voice: 'd03', pause: 0.4 })
  const sounds = { whole: async ({ text }) => ({ pieces: [{ samples: new Int16Array(2400), marks: [{ at: 0, end: text.length, from: 0, to: 0.1 }] }] }) }
  const project = () => {
    const made = new Map()
    return { made, put: async ({ folder, path, data }) => void made.set(`${folder} ${path}`, data), write: async ({ folder, path, text }) => void made.set(`${folder} ${path}`, text) }
  }

  it('are one file with its captions, or one each', async () => {
    const files = project()
    const on = []
    const out = await record(files, sounds, [line('a', 'Hello there.'), line('b', 'Bye.', 'Jack')], { path: 'assets/hi.wav', captions: 'vtt', title: 'Hi', on: (share) => on.push(share) })
    expect(out).toEqual([{ path: 'assets/hi.wav', seconds: 0.05 + 0.1 + 0.4 + 0.1 + 0.3, size: files.made.get('. assets/hi.wav').length }])
    expect(files.made.get('. assets/hi.vtt')).toContain('<v Jack>Bye.')
    expect([on.at(-1), on.every((share, i) => !i || share >= on[i - 1])]).toEqual([1, true])
    const each = project()
    await record(each, sounds, [line('a', 'Hello there, dear people of the shop.'), line('b', '你好'), line('c', '…')], { path: 'hi.wav', each: true })
    expect([...each.made.keys()]).toEqual(['. hi/01-hello-there-dear-people-of.wav', '. hi/02-你好.wav', '. hi/03-script.wav'])
  })

  it('are stopped at once, whatever is being made just then', async () => {
    const files = project()
    const stop = new AbortController()
    const slow = { whole: ({ id }) => (id === 'a' ? sounds.whole({ text: 'x' }) : new Promise(() => {})) }
    const work = record(files, slow, [line('a', 'x'), line('b', 'y')], { path: 'a.wav', signal: stop.signal, on: () => stop.abort() })
    await expect(work).rejects.toMatchObject({ kind: 'cancelled' })
    expect(files.made.size).toBe(0)
  })

  it('say what cannot be, and stop when nobody wants them', async () => {
    await expect(record(project(), sounds, [line('a', 'x')], { path: 'a.mp3' })).rejects.toThrow('.ogg or .wav')
    await expect(record(project(), sounds, [line('a', 'x')], { path: 'a.ogg' })).rejects.toThrow('save it as .wav')
    await expect(record(project(), sounds, [], { path: 'a.wav' })).rejects.toThrow('nothing to say')
    await expect(record(project(), sounds, [line('a', 'x')], { path: 'a.wav', signal: AbortSignal.abort() })).rejects.toMatchObject({ kind: 'cancelled' })
  })
})

describe('work that takes a while', () => {
  let world
  const wait = (ms) => new Promise((done) => setTimeout(done, ms))
  beforeEach(() => {
    vi.useFakeTimers()
    world = speakWorld()
  })
  afterEach(() => vi.useRealTimers())

  it('shows in the app’s status bar, with how far it is, once it takes long', async () => {
    const seen = []
    const quick = shown(world.bridge, 'Quick', () => wait(1000).then(() => 'made'))
    await vi.advanceTimersByTimeAsync(2000)
    expect([await quick, world.jobs]).toEqual(['made', []])
    const long = shown(world.bridge, 'Long', async ({ on }) => {
      for (const share of [0.1, 0.5, 0.52, 0.9]) {
        await wait(share === 0.52 ? 100 : 1000)
        on(share)
      }
    }, { on: (share) => seen.push(share) })
    await vi.advanceTimersByTimeAsync(2150)
    expect(world.jobs).toEqual([{ text: 'Long', done: 0.5, over: false }]) // not told of every small step
    await vi.advanceTimersByTimeAsync(1000)
    await long
    expect([seen, world.jobs[0].over]).toEqual([[0.1, 0.5, 0.52, 0.9], true])
  })

  it('is stopped there, and nothing else is', async () => {
    const work = ({ signal }) => new Promise((_, no) => signal.addEventListener('abort', () => no(new Error('stopped'))))
    const long = shown(world.bridge, 'Long', work).catch((error) => error.message)
    await vi.advanceTimersByTimeAsync(1600)
    await world.emit('jobs.stop', { id: 7 })
    expect(world.jobs).toEqual([{ text: 'Long', done: 0, over: false }]) // nothing is done yet, and the app says so
    await world.emit('jobs.stop', { id: 1 })
    expect(await long).toBe('stopped')
    await vi.advanceTimersByTimeAsync(0)
    expect(world.jobs[0].over).toBe(true)
  })

  it('is done all the same where the app shows another one', async () => {
    world.bridge.jobs.start = async () => {
      throw new Error('busy')
    }
    const long = shown(world.bridge, 'Long', ({ on }) => wait(3000).then(() => (on(1), 'made')))
    await vi.advanceTimersByTimeAsync(3000)
    expect(await long).toBe('made')
  })
})
