import { afterEach, expect, it, vi } from 'vitest'
import { inSteps } from './patience'

afterEach(() => void vi.useRealTimers())

it('is done after its time, and not at all once it is stopped', () => {
  vi.useFakeTimers()
  const [done, never] = [vi.fn(), vi.fn()]
  inSteps(300, done)
  const stop = inSteps(300, never)
  vi.advanceTimersByTime(299)
  expect(done).not.toHaveBeenCalled()
  stop()
  vi.advanceTimersByTime(1)
  expect(done).toHaveBeenCalledTimes(1)
  vi.advanceTimersByTime(1000)
  expect([done.mock.calls.length, never.mock.calls.length]).toEqual([1, 0])
})

// The thread stands still for longer than the whole time, with a message on its way.
it('hears what came during a standstill before it gives up', async () => {
  const order: string[] = []
  const { port1, port2 } = new MessageChannel()
  port1.onmessage = () => void order.push('answer')
  await new Promise<void>((over) => {
    inSteps(60, () => (order.push('given up'), over()))
    port2.postMessage('here')
    for (const end = performance.now() + 100; performance.now() < end; );
  })
  port1.close()
  expect(order).toEqual(['answer', 'given up'])
})
