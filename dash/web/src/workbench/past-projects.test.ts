// A call that names the project it was begun in, once another one is picked.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { PastProjects } from './past-projects'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

function setUp(first: string | null) {
  const listeners = new Set<() => void>()
  const projectOf = (id: string | null) => (id ? { id, name: id, root: `/src/${id}` } : null)
  let picked = projectOf(first)
  const past = new PastProjects({ project: () => picked, onProject: (listener) => (listeners.add(listener), () => void listeners.delete(listener)) })
  const pick = (id: string | null) => {
    picked = projectOf(id)
    for (const listener of [...listeners]) listener()
  }
  return { past, pick, listeners }
}
const OVER = expect.objectContaining({ kind: 'cancelled', message: 'the project this call was for is not the picked one any more' }) as Error

it('goes to that project for ten minutes more', () => {
  const { past, pick, listeners } = setUp('shop')
  expect(past.scopeOf('shop')).toBeUndefined()
  pick('garden')
  expect([past.scopeOf('shop'), past.scopeOf('garden')]).toEqual([{ project: '/src/shop' }, undefined])
  vi.advanceTimersByTime(400_000)
  pick(null)
  vi.advanceTimersByTime(199_999)
  expect([past.scopeOf('shop'), past.scopeOf('garden')]).toEqual([{ project: '/src/shop' }, { project: '/src/garden' }])
  vi.advanceTimersByTime(2)
  expect(() => past.scopeOf('shop')).toThrow(OVER)
  expect(past.scopeOf('garden')).toEqual({ project: '/src/garden' })
  pick('shop')
  expect(past.scopeOf('shop')).toBeUndefined()
  past.leave()
  expect(listeners.size).toBe(0)
})

it('goes to no project that was not picked while the page was open', () => {
  const { past, pick } = setUp(null)
  expect(() => past.scopeOf('shop')).toThrow(OVER)
  pick('garden')
  expect(() => past.scopeOf('shop')).toThrow(OVER)
  // The app hears of a project's new name, say, without another one being picked.
  pick('garden')
  expect(past.scopeOf('garden')).toBeUndefined()
})
