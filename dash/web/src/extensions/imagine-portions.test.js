// What hands the graphics card its work in short portions: against a card of the test's own, which does what it is told
// and has a clock.
import { describe, expect, it, vi } from 'vitest'
import { Portions } from '../../../extensions/imagine/engine/portions.js'
import { FakeGpu, list } from './fake-gpu.js'

const portioned = (how) => {
  const gpu = new FakeGpu()
  return [gpu, new Portions(gpu, { clock: () => gpu.now, ...how })]
}

describe('the card’s work in portions', () => {
  it('is no more at once than what it does in a moment, and never keeps it waiting', async () => {
    const [gpu] = portioned()
    const [light, some, heavy] = [gpu.program('light', 1), gpu.program('some', 12), gpu.program('heavy', 200)]
    const block = [light, some, light, light, some, heavy, some, light]
    const step = Array.from({ length: 160 }, (_, i) => block[i % block.length])
    list(gpu, step)
    // What it has not seen yet goes alone, with nothing beside it, to learn how long it takes.
    expect(gpu.portions).toEqual([['light']])
    await gpu.work()
    expect(gpu.portions.at(-1)).toEqual(['some'])
    await gpu.work()
    expect(gpu.portions.at(-1)).toEqual(['light', 'light', 'some'])
    await gpu.work(Infinity)
    expect(gpu.portions.flat()).toEqual(step.map(({ name }) => name))
    expect(gpu.most).toBe(2)
    const takes = { light: 1, some: 12, heavy: 200 }
    const long = gpu.portions.map((names) => names.reduce((ms, name) => ms + takes[name], 0))
    expect(Math.max(...long)).toBe(200) // one command cannot be taken apart
    expect(gpu.portions.filter((names, i) => long[i] > 50)).toEqual(Array(20).fill(['heavy']))
    // The next step it knows from its first command on.
    const before = gpu.portions.length
    list(gpu, step)
    await gpu.work(Infinity)
    expect(gpu.portions[before]).toEqual(['light', 'some', 'light', 'light', 'some'])
  })

  it('takes less at once where the card has become slower', async () => {
    const [gpu] = portioned()
    const one = gpu.program('one', 5)
    list(gpu, Array(60).fill(one))
    await gpu.work(Infinity)
    expect(gpu.portions.at(2)).toHaveLength(10)
    one.ms = 50 // the computer is hot, or something else draws
    gpu.portions = []
    list(gpu, Array(60).fill(one))
    await gpu.work(Infinity)
    expect(gpu.portions[0]).toHaveLength(10)
    expect(gpu.portions.slice(-20).every((names) => names.length === 1)).toBe(true)
  })

  it('tells how much of a long list is done, and nothing of a short one', async () => {
    const tell = vi.fn()
    const [gpu] = portioned({ tell })
    const one = gpu.program('one', 25)
    list(gpu, Array(3).fill(one))
    await gpu.work(Infinity)
    expect(tell).not.toHaveBeenCalled()
    list(gpu, Array(100).fill(one))
    await gpu.work(2)
    expect(tell.mock.calls).toEqual([[0.02], [0.04]])
    await gpu.work(Infinity)
    expect(tell).toHaveBeenLastCalledWith(1)
  })

  it('leaves out the rest of a long list that nobody wants any more, and does what comes after it', async () => {
    const [gpu, portions] = portioned()
    const [step, small] = [gpu.program('step', 30), gpu.program('small', 1)]
    list(gpu, Array(300).fill(step))
    list(gpu, [small])
    const idle = vi.fn()
    gpu.queue.onSubmittedWorkDone().then(idle)
    await gpu.work(5)
    portions.skip()
    await gpu.work(Infinity)
    expect(idle).toHaveBeenCalled()
    expect(gpu.portions.flat().filter((name) => name === 'step').length).toBeLessThan(10)
    expect(gpu.portions.at(-1)).toEqual(['small'])
  })

  it('keeps nobody waiting for a card that is gone', async () => {
    const [gpu] = portioned()
    list(gpu, Array(300).fill(gpu.program('step', 30)))
    const [idle, read] = [vi.fn(), vi.fn()]
    gpu.queue.onSubmittedWorkDone().then(idle)
    gpu.createBuffer({ size: 8 }).mapAsync().then(read)
    await gpu.work()
    expect(idle).not.toHaveBeenCalled()
    gpu.goes()
    await vi.waitFor(() => expect(idle).toHaveBeenCalled())
    expect([idle, read].map(({ mock }) => mock.calls.length)).toEqual([1, 1])
    // What is asked of it from now on goes nowhere, and says so at once.
    const handed = gpu.portions.length
    list(gpu, Array(300).fill(gpu.program('step', 30)))
    await gpu.queue.onSubmittedWorkDone()
    expect(gpu.portions).toHaveLength(handed)
  })

  // The library asks for more than lists: it writes numbers, reads some back, copies, and lets go of what it needs no more.
  // All of it has to come to the same as without portions, whatever comes after what.
  it('comes to the same numbers as all of it in one go', async () => {
    for (let seed = 1; seed <= 20; seed++) {
      let state = seed
      const any = (below) => (state = (state * 48271) % 2147483647) % below
      const script = Array.from({ length: 60 }, () => ({ what: any(8), many: any(5) ? any(6) + 1 : any(120) + 50, a: any(4), b: any(4), number: any(100), works: any(4) }))
      const ran = async (gpu) => {
        const mix = [3, 7, 20].map((ms, i) => gpu.program(`mix ${i}`, ms, ([into, from], [plus], [times]) => into.forEach((one, at) => (into[at] = (one * (3 + i) + from[(at + 1) % 8] * times + plus) % 9973))))
        const make = (_, i) => gpu.createBuffer({ size: 64, label: `buffer ${i}` })
        const buffers = Array.from({ length: 4 }, make)
        const reads = []
        for (const { what, many, a, b, number, works } of script) {
          const encoder = gpu.createCommandEncoder({})
          if (what < 3) {
            const pass = encoder.beginComputePass({})
            for (let i = 0; i < many; i++) {
              const other = (a + 1 + (i % 3)) % 4
              const values = new Float64Array([number + i])
              pass.setPipeline(mix[(i + number) % 3])
              pass.setBindGroup(0, [buffers[a], buffers[other]])
              pass.setImmediates(0, values)
              pass.dispatchWorkgroups(1 + (i % 2), 1, 1)
              values[0] = -1 // the library uses the same few numbers again
            }
            pass.end()
          }
          if (what === 3) encoder.copyBufferToBuffer(buffers[a], 0, buffers[(a + 1) % 4], 8, 48)
          if (what === 4) encoder.clearBuffer(buffers[a], 16, 24)
          gpu.queue.submit([encoder.finish()])
          if (what === 5) {
            const numbers = Float64Array.from({ length: 6 }, (_, i) => number + i)
            gpu.queue.writeBuffer(buffers[b], 16, numbers, 1, 4)
            numbers.fill(-1)
          }
          if (what === 6) {
            const back = gpu.createBuffer({ size: 64, label: 'read' })
            const copy = gpu.createCommandEncoder({})
            copy.copyBufferToBuffer(buffers[b], 0, back, 0, 64)
            gpu.queue.submit([copy.finish()])
            reads.push(back.mapAsync().then(() => ([...back.read])))
          }
          if (what === 7) {
            buffers[a].destroy()
            buffers[a] = make(null, a)
          }
          await gpu.work(works)
        }
        const last = gpu.queue.onSubmittedWorkDone().then(() => buffers.map(({ numbers }) => [...numbers]))
        await gpu.work(Infinity)
        return [await Promise.all(reads), await last]
      }
      const [gpu] = portioned()
      expect(await ran(gpu), `seed ${seed}`).toEqual(await ran(new FakeGpu()))
      expect(gpu.most).toBeLessThanOrEqual(2)
    }
  })
})
