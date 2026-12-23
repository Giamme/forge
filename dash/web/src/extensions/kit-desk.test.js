// The kit's desk.js: a project as the AI's tools of an extension work on it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Desk, inside } from '../../../internal/extensions/kit/desk.js'

const call = (root) => ({ project: { get: async () => (root ? { root } : null) } })
const later = (ms, value) => new Promise((done) => setTimeout(() => done(value), ms))

describe('a project that tools work on', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('takes one call after the other, also after one that failed, and does not hold another project up', async () => {
    const did = []
    const desk = new Desk(async () => 'mine')
    const slow = desk.on(call('/a'), async () => {
      await later(100)
      did.push('slow')
    })
    const wrong = desk.on(call('/a'), async () => {
      did.push('wrong')
      throw new Error('no such note')
    }).catch((error) => error.message)
    const last = desk.on(call('/a'), async (mine) => void did.push(mine))
    const other = desk.on(call('/b'), async () => void did.push('other'))
    await vi.advanceTimersByTimeAsync(50)
    expect(did).toEqual(['other'])
    await vi.advanceTimersByTimeAsync(60)
    expect(did).toEqual(['other', 'slow', 'wrong', 'mine'])
    expect(await Promise.all([slow, wrong, last, other])).toEqual([undefined, 'no such note', undefined, undefined])
  })

  it('has what was read before at hand, until nobody asked for it for a while', async () => {
    const open = vi.fn(async (_call, { root }, before) => ({ root, calls: (before?.calls ?? 0) + 1 }))
    const desk = new Desk(open, { idle: 1000 })
    const calls = () => desk.on(call('/a'), (mine) => mine.calls)
    expect([await calls(), await calls()]).toEqual([1, 2])
    await vi.advanceTimersByTimeAsync(900)
    expect(await calls()).toBe(3)
    await vi.advanceTimersByTimeAsync(1100)
    expect(await calls()).toBe(1)
    // What could not be opened once is tried again, with what was there before it.
    open.mockRejectedValueOnce(new Error('gone'))
    await expect(calls()).rejects.toThrow('gone')
    expect(await calls()).toBe(2)
    await expect(desk.on(call(null), () => {})).rejects.toThrow('no project')
  })

  it('says what it puts away, for one that holds a worker or a model', async () => {
    const close = vi.fn()
    const desk = new Desk(async (_call, { root }, before) => before ?? { root }, { idle: 1000, close })
    await desk.on(call('/a'), () => {})
    await desk.on(call('/b'), () => {})
    await vi.advanceTimersByTimeAsync(500)
    await desk.on(call('/a'), () => {})
    await vi.advanceTimersByTimeAsync(700)
    expect(close.mock.calls).toEqual([[{ root: '/b' }]])
    await vi.advanceTimersByTimeAsync(400)
    expect(close.mock.lastCall).toEqual([{ root: '/a' }])
  })
})

describe('a path as an AI says it', () => {
  it('is one of the project, however it begins', () => {
    const project = { root: '/home/ada/shop' }
    const has = (folder) => folder === 'src'
    for (const said of ['src/a.md', './src/a.md', '/src/a.md', ' src/a.md/ ', '/home/ada/shop/src/a.md', '/HOME/ada/Shop/src/a.md', 'src\\a.md']) expect(inside(said, project, has)).toBe('src/a.md')
    expect(inside('C:\\Users\\ada\\shop\\src\\a.md', { root: 'C:\\Users\\ada\\shop' })).toBe('src/a.md')
    expect(inside('/home/ada/shop', project)).toBe('')
  })

  it('is none that lies outside', () => {
    for (const said of ['../a.md', 'src/../../a.md', '/etc/passwd', '/home/ada/shopping/a.md', 'C:/Users/ada/a.md']) expect(() => inside(said, { root: '/home/ada/shop' }, (folder) => folder === 'src')).toThrow('is not in the project')
  })
})
