import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { keepLast, lastOf } from './section-last'

beforeEach(() => localStorage.clear())
afterEach(() => vi.restoreAllMocks())

describe('how a section showed last', () => {
  it('is kept by the browser, height and whether it had something apart', () => {
    expect(lastOf('harbor/checks', '')).toEqual({})
    keepLast('harbor/checks', '', { shown: true })
    keepLast('harbor/checks', '', { height: 141 })
    expect(lastOf('harbor/checks', '')).toEqual({ height: 141, shown: true })
    keepLast('harbor/checks', '', { shown: false })
    expect(JSON.parse(localStorage.getItem('fd.sections')!)).toEqual({ 'harbor/checks': { height: 141, shown: false } })
  })

  it('is told for each run or project, and for one that it never was about it is as for the last', () => {
    keepLast('harbor/checks', '/src/api', { height: 224, shown: true })
    keepLast('harbor/checks', '/src/web', { shown: false })
    expect(lastOf('harbor/checks', '/src/api')).toEqual({ height: 224, shown: true })
    expect(lastOf('harbor/checks', '/src/web')).toEqual({ height: 224, shown: false })
    expect(lastOf('harbor/checks', '/src/new')).toEqual({ height: 224, shown: false })
  })

  it('keeps the badge of a tab apart, and gives none for a project that it was never told of', () => {
    keepLast('ext.harbor.dock', 'shop', { badge: '3' })
    keepLast('ext.harbor.dock', 'kiln', { badge: '' })
    expect([lastOf('ext.harbor.dock', 'shop').badge, lastOf('ext.harbor.dock', 'kiln').badge, lastOf('ext.harbor.dock', 'new').badge]).toEqual(['3', '', undefined])
  })

  it('is what another window wrote since', () => {
    keepLast('harbor/checks', 'k1', { height: 141 })
    localStorage.setItem('fd.sections', JSON.stringify({ 'harbor/checks k1': { height: 90, shown: true } }))
    expect(lastOf('harbor/checks', 'k1')).toEqual({ height: 90, shown: true })
  })

  it('forgets what was seen longest ago', () => {
    for (let i = 0; i < 401; i++) keepLast(`harbor/s${i}`, '', { height: 100 + i })
    expect(lastOf('harbor/s0', '')).toEqual({})
    expect(lastOf('harbor/s1', '').height).toBe(101)
    expect(lastOf('harbor/s400', '').height).toBe(500)
  })

  it('reads nothing from what it did not write', () => {
    localStorage.setItem('fd.sections', '{"a": 3, "b": {"height": "tall", "shown": 1}, "c": {"height": -4}')
    expect(lastOf('a', '')).toEqual({})
    localStorage.setItem('fd.sections', '{"a": 3, "b": {"height": "tall", "shown": 1}, "c": {"height": -4}}')
    expect(lastOf('b', '')).toEqual({})
    expect(lastOf('c', '')).toEqual({})
  })

  it('stays with the window when the browser keeps nothing', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full')
    })
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('not allowed')
    })
    keepLast('harbor/quay', '', { height: 88, shown: true })
    expect(lastOf('harbor/quay', '')).toEqual({ height: 88, shown: true })
  })
})
