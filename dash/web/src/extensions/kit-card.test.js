// The graphics card of the kit, for models that a page runs itself: against a card of the test's own.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Card, regain } from '../../../internal/extensions/kit/card.js'
import { Sweep } from '../../../internal/extensions/kit/memory.js'
import { FakeGpu, list, settled } from './fake-gpu.js'

describe('the graphics card', () => {
  let device, asked, card
  // The browser: it has a card with some features, and says of the largest of everything how large that is.
  const browser = (features = ['shader-f16', 'subgroups', 'depth-clip-control']) => ({
    requestAdapter: async () => ({
      features: new Set(features),
      limits: new Proxy({}, { get: (_, name) => (name.startsWith('max') ? 1000 : undefined) }),
      requestDevice: async (how) => ((asked = how), device),
    }),
  })
  beforeEach(async () => {
    vi.stubGlobal('GPUOutOfMemoryError', class extends Error {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    device = new FakeGpu()
    card = await Card.open('Tracer', { gpu: browser() })
    card.patience = 20
  })
  afterEach(() => {
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('is asked for what models use, as far as this one has it, and for all the room it gives', () => {
    expect(asked).toMatchObject({ label: 'Tracer', requiredFeatures: ['shader-f16', 'subgroups'], requiredLimits: { maxBufferSize: 1000, maxComputeWorkgroupSizeX: 1000 } })
    expect(Object.keys(asked.requiredLimits)).toHaveLength(10)
  })

  it('is told of by the browser when there is none', async () => {
    await expect(Card.open('Tracer', { gpu: { requestAdapter: async () => null } })).rejects.toThrow('The browser found no graphics card it can use.')
  })

  it('gets the library’s work in portions', () => {
    list(card.device, Array(100).fill(device.program('step', 30)))
    expect(device.portions).toEqual([['step']])
  })

  it('knows that the browser took it away, whichever reason that gives', async () => {
    expect(await card.gaveUp()).toBe(false)
    device.destroy() // as WebKit says it: "destroyed", and nothing more
    expect(await card.gaveUp()).toBe(true)
    expect(card.gone).toBe('It is lost.')
  })

  it('tells who waits for it that nothing comes any more, where the browser says nothing', async () => {
    expect(await card.during(Promise.resolve('an answer'))).toBe('an answer')
    await expect(card.during(Promise.reject(new Error('A shader is wrong.')))).rejects.toThrow('A shader is wrong.')
    const waits = [card.during(new Promise(() => {})), card.during(new Promise(() => {}))].map((one) => one.catch(({ message }) => message))
    device.goes('The computer slept.')
    expect(await Promise.all(waits)).toEqual(['The computer slept.', 'The computer slept.'])
    await expect(card.during(new Promise(() => {}))).rejects.toThrow('The computer slept.')
    expect(card.waits.size).toBe(0)
  })

  it('has not given up when it was given back', async () => {
    card.close()
    await card.lost
    expect([device.gone, card.gone, await card.gaveUp()]).toEqual([true, null, false])
  })

  it('is given back once the browser has collected what was on it', async () => {
    let collected
    const over = vi.spyOn(Sweep.prototype, 'over').mockReturnValue(new Promise((done) => (collected = done)))
    const closed = vi.fn()
    card.close().then(closed)
    expect([device.gone, over.mock.calls.length]).toEqual([true, 1])
    await settled()
    expect(closed).not.toHaveBeenCalled()
    collected()
    await settled()
    expect(closed).toHaveBeenCalledOnce()
  })

  it('is full once something found no memory', async () => {
    device.dispatchEvent(Object.assign(new Event('uncapturederror'), { error: new Error('A shader is wrong.') }))
    expect(card.full).toBe(false)
    device.dispatchEvent(Object.assign(new Event('uncapturederror'), { error: new GPUOutOfMemoryError() }))
    expect([card.full, await card.gaveUp()]).toEqual([true, true])
  })

  it('has the page loaded again where the browser has no other for it', async () => {
    vi.useFakeTimers()
    const load = vi.fn()
    expect(await regain({ gpu: browser(), load })).toBe(true)
    vi.advanceTimersByTime(5000)
    expect(load).not.toHaveBeenCalled()
    expect(await regain({ gpu: { requestAdapter: async () => null }, load })).toBe(false)
    expect(load).not.toHaveBeenCalled() // first whoever waits for an answer of this page has it
    vi.advanceTimersByTime(5000)
    expect(load).toHaveBeenCalledOnce()
  })
})
