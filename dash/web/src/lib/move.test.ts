// A change with its way drawn: plain where nothing is to move, and one way after the other where the page goes on by itself.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { move } from './move'

describe('move', () => {
  const ways: { done: () => void; kind?: string }[] = []

  beforeEach(() => {
    ways.length = 0
    document.startViewTransition = ((change: () => Promise<void>) => {
      let done = () => {}
      const finished = new Promise<void>((resolve) => (done = resolve))
      void change()
      ways.push({ done, kind: document.documentElement.dataset.move })
      return { ready: Promise.resolve(), finished, updateCallbackDone: Promise.resolve(), skipTransition() {} }
    }) as unknown as typeof document.startViewTransition
  })
  afterEach(() => {
    delete (document as Partial<Document>).startViewTransition
    delete document.documentElement.dataset.motion
    delete document.documentElement.dataset.move
  })

  it('says what moves until it was drawn', async () => {
    const change = vi.fn()
    const moved = move('start', change)
    expect(change).toHaveBeenCalledOnce()
    expect(document.documentElement.dataset.move).toBe('start')
    ways[0].done()
    await moved
    expect(document.documentElement.dataset.move).toBeUndefined()
  })

  it('lets the chat’s page wait for the way before it, and a press not', async () => {
    const arrive = vi.fn()
    const started = move('start', () => {})
    void move('arrive', arrive)
    await Promise.resolve()
    expect(arrive).not.toHaveBeenCalled()
    ways[0].done()
    await started
    await vi.waitFor(() => expect(arrive).toHaveBeenCalledOnce())
    const fold = vi.fn()
    void move('fold', fold)
    expect(fold).toHaveBeenCalledOnce()
    expect(ways.map((way) => way.kind)).toEqual(['start', 'arrive', 'fold'])
    ways.forEach((way) => way.done())
  })

  it('only changes the page where somebody wants less motion', async () => {
    document.documentElement.dataset.motion = 'less'
    const change = vi.fn()
    await move('start', change)
    expect(change).toHaveBeenCalledOnce()
    expect(ways).toEqual([])
  })
})
