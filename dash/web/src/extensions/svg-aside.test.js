// The SVG studio's work beside the page: checks and tidy-ups of a text, in a thread of its own or here.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Aside } from '../../../internal/extensions/builtin/svg/doc/aside.js'
import { Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import * as work from '../../../internal/extensions/builtin/svg/doc/work.js'
import { Later } from '../../../internal/extensions/builtin/svg/view/later.js'
import { Whole } from '../../../internal/extensions/builtin/svg/view/whole.js'

const page = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">${body}</svg>`
const LOOSE = page('<!-- made by hand --><g><g><path id="mark" fill="#ff0000" d="M2.00000 2.0000 L 20.000 2 L 20 20 z"/></g></g><path d=""/>')

// thread is a worker that answers when it is told to.
function thread() {
  const all = []
  const start = () => {
    const one = { orders: [], ended: false, postMessage: (order) => one.orders.push(structuredClone(order)), terminate: () => (one.ended = true) }
    one.answer = () => {
      const { id, what, order } = one.orders.shift()
      one.onmessage({ data: { id, done: structuredClone(work[what](order)) } })
    }
    all.push(one)
    return one
  }
  return { all, start }
}

describe('the work beside the page', () => {
  it('says what is wrong with an element by its place in the file', () => {
    const { traits, problems, spare } = work.look({ text: LOOSE, name: 'mark' })
    expect(traits).toMatchObject({ size: '24 × 24', paint: '#ff0000' })
    expect(problems.filter((one) => one.nodes.length)).toEqual([{ id: 'unseen', lamp: 'info', say: expect.any(String), nodes: [4], title: expect.any(String) }])
    expect(spare).toBeGreaterThan(60)
    expect(work.look({ text: LOOSE, name: 'mark', only: true })).not.toHaveProperty('spare')
    expect(work.look({ text: '<svg><g></svg>', name: 'mark' })).toMatchObject({ traits: null, problems: [{ id: 'reads', at: 8 }], spare: 0 })
  })

  it('leaves an element its key when it is tidied, in either thread', async () => {
    const drawing = new Drawing(LOOSE)
    const key = drawing.byId('mark').key
    const { all, start } = thread()
    const [here, there] = [new Aside().tidy(drawing), new Aside(start).tidy(drawing)]
    await Promise.resolve()
    all[0].answer()
    for (const { drawing: next, saved, did } of [await here, await there]) {
      expect(next.text).toBe(page('<path id="mark" fill="#f00" d="M2 2h18v18z"/>'))
      expect(next.root.kids[0].key).toBe(key)
      expect(saved).toBe(LOOSE.length - next.text.length)
      expect(did.map((one) => one.id)).toContain('groups')
    }
  })

  it('does its orders here when the other thread does not come up', async () => {
    const { all, start } = thread()
    const aside = new Aside(start)
    const asked = aside.look(LOOSE, 'mark')
    await Promise.resolve()
    all[0].onerror()
    expect((await asked).traits.size).toBe('24 × 24')
    await aside.look(LOOSE, 'mark')
    expect(all).toHaveLength(1)
  })

  describe('with an order that takes for ever', () => {
    beforeEach(() => vi.useFakeTimers())
    afterEach(() => vi.useRealTimers())

    it('ends it, and goes on with the others', async () => {
      const { all, start } = thread()
      const aside = new Aside(start)
      const first = aside.look(LOOSE, 'mark').catch((error) => error.message)
      const second = aside.look(page('<path d="M0 0h4"/>'), 'line')
      await vi.advanceTimersByTimeAsync(30_000)
      expect(all.map((one) => one.ended)).toEqual([true, false])
      expect(await first).toMatch(/too large/)
      expect(all[1].orders).toHaveLength(1)
      all[1].answer()
      expect((await second).traits.size).toBe('24 × 24')
      await vi.advanceTimersByTimeAsync(60_000)
      expect(all).toHaveLength(2)
    })
  })
})

describe('what is worked out about the open drawing', () => {
  beforeEach(() => vi.useFakeTimers())
  afterEach(() => vi.useRealTimers())

  it('is begun at once, and then once the drawing stands still; what was known stands until then', async () => {
    const [asked, done] = [[], vi.fn()]
    const later = new Later((drawing) => new Promise((answer) => asked.push({ drawing, answer })), done, 100)
    const doc = { drawing: 'one' }
    expect(later.of(doc)).toBe(null)
    await vi.advanceTimersByTimeAsync(0)
    asked[0].answer('first')
    await vi.advanceTimersByTimeAsync(0)
    expect(done).toHaveBeenCalledTimes(1)
    expect(later.of(doc)).toEqual({ value: 'first', drawing: 'one' })

    for (const next of ['two', 'three', 'four']) {
      doc.drawing = next
      expect(later.of(doc)).toEqual({ value: 'first', drawing: 'one' })
      await vi.advanceTimersByTimeAsync(60)
    }
    expect(asked).toHaveLength(1)
    await vi.advanceTimersByTimeAsync(60)
    expect(asked.map((one) => one.drawing)).toEqual(['one', 'four'])

    // Changed again while the last is at work: the newest follows, and only that.
    doc.drawing = 'five'
    later.of(doc)
    await vi.advanceTimersByTimeAsync(120)
    doc.drawing = 'six'
    later.of(doc)
    await vi.advanceTimersByTimeAsync(120)
    asked[1].answer('fourth')
    await vi.advanceTimersByTimeAsync(0)
    expect(asked.map((one) => one.drawing)).toEqual(['one', 'four', 'six'])
    expect(later.of(doc)).toEqual({ value: 'fourth', drawing: 'four' })
  })

  it('is about its own document, which may be closed by the time it is looked over', async () => {
    const look = vi.fn(async () => ({}))
    const doc = { path: 'art/logo.svg', drawing: { text: '<svg/>' } }
    const studio = { aside: { look }, draw() {}, doc }
    const whole = new Whole({ studio })
    whole.found.of(doc)
    studio.doc = null
    await vi.advanceTimersByTimeAsync(0)
    expect(look).toHaveBeenCalledWith('<svg/>', 'logo', { only: true })
    expect(whole.found.of(doc)).toEqual({ value: {}, drawing: doc.drawing })
  })

  it('is not another document’s', async () => {
    const asked = []
    const later = new Later((drawing) => new Promise((answer) => asked.push({ drawing, answer })), () => {}, 100)
    const [a, b] = [{ drawing: 'a' }, { drawing: 'b' }]
    later.of(a)
    await vi.advanceTimersByTimeAsync(0)
    expect(later.of(b)).toBe(null)
    await vi.advanceTimersByTimeAsync(0)
    asked[0].answer('of a')
    await vi.advanceTimersByTimeAsync(0)
    expect(later.of(b)).toBe(null)
    asked[1].answer('of b')
    await vi.advanceTimersByTimeAsync(0)
    expect(later.of(b)).toEqual({ value: 'of b', drawing: 'b' })
  })
})
