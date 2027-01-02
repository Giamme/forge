import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { turn } from './frame-turns'

beforeEach(() => void vi.useFakeTimers())
afterEach(() => void vi.useRealTimers())

it('has the pages that nobody sees load once nothing new has come for a moment, and one after another', () => {
  const came: string[] = []
  const comes = (name: string) => turn(() => came.push(name))
  comes('a')
  vi.advanceTimersByTime(1500)
  comes('b')
  const callOff = comes('c')
  comes('d')
  vi.advanceTimersByTime(1900)
  expect(came).toEqual([])
  vi.advanceTimersByTime(100)
  expect(came).toEqual(['a'])
  callOff()
  vi.advanceTimersByTime(500)
  expect(came).toEqual(['a', 'b'])
  comes('e') // another page of the app, which goes first
  vi.advanceTimersByTime(1900)
  expect(came).toEqual(['a', 'b'])
  vi.advanceTimersByTime(600)
  expect(came).toEqual(['a', 'b', 'd', 'e'])
  callOff() // for the second time
  vi.advanceTimersByTime(9000)
  expect(came).toHaveLength(4)
})
