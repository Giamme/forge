// What hands the graphics card its work in short portions: against a card of the test's own, which does what it is told
// and has a clock.
import { describe, expect, it, vi } from 'vitest'
import { Portions } from '../../../internal/extensions/kit/portions.js'
import { FakeGpu, list, settled, USES } from './fake-gpu.js'

const WORKS = USES.STORAGE | USES.COPY_DST | USES.COPY_SRC // what a buffer is for that a model computes in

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

  // What a model writes gets longer with each word, and so does what it has the card do.
  it('knows a size that is close to one that it has seen, and learns a very different one', async () => {
    const [gpu] = portioned()
    const one = gpu.program('one', 5)
    const asks = (size) => list(gpu, Array(4).fill(one), { size: [size, 1, 1] })
    asks(100)
    await gpu.work(Infinity)
    expect(gpu.portions.splice(0).map(({ length }) => length)).toEqual([1, 3])
    for (const size of [101, 120, 150, 200]) asks(size)
    await gpu.work(Infinity)
    expect(gpu.portions.splice(0).map(({ length }) => length)).toEqual([4, 4, 4, 4])
    asks(1000)
    await gpu.work(Infinity)
    expect(gpu.portions.splice(0).map(({ length }) => length)).toEqual([1, 3])
  })

  // The words of a drawing come in a few dozen lists of a millisecond each.
  it('hands over many short lists one after the other, up to a moment’s work', async () => {
    const [gpu] = portioned()
    const one = gpu.program('one', 1)
    list(gpu, [one])
    await gpu.work()
    for (let i = 0; i < 60; i++) list(gpu, Array(2).fill(one))
    expect(gpu.most).toBe(25)
    await gpu.work(Infinity)
    expect(gpu.portions.flat()).toHaveLength(121)
    expect(gpu.longest).toBeLessThanOrEqual(100)
  })

  // The browser may tell of a dozen short portions at once: the first of them seems to have taken all the time, the others none.
  it('takes the time of short portions together, however the browser tells of them', async () => {
    const [gpu] = portioned()
    const [first, others] = [gpu.program('first', 2), gpu.program('others', 2)]
    const told = []
    const { onSubmittedWorkDone } = gpu.queue
    gpu.card = onSubmittedWorkDone
    const step = () => {
      list(gpu, Array(4).fill(first))
      for (let i = 0; i < 5; i++) list(gpu, Array(4).fill(others))
    }
    for (let i = 0; i < 40; i++) {
      step()
      while (gpu.handed.length) {
        for (const { ms = 0, does } of gpu.handed.splice(0)) {
          gpu.now += ms
          told.push(does)
        }
        for (const does of told.splice(0)) does()
        await settled()
      }
    }
    gpu.portions = []
    step()
    await gpu.work(Infinity)
    expect(gpu.portions.length).toBeLessThanOrEqual(6)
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

  it('leaves out short lists as well when it is asked to', async () => {
    const [gpu, portions] = portioned()
    const look = gpu.program('look', 40)
    for (let i = 0; i < 100; i++) list(gpu, Array(16).fill(look))
    const seen = vi.fn()
    gpu.createBuffer({ size: 8 }).mapAsync().then(seen)
    await gpu.work(3)
    portions.skip(1)
    await gpu.work(Infinity)
    expect(seen).toHaveBeenCalled()
    expect(gpu.portions.flat().length).toBeLessThan(8)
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
      // The buffers are as large as those that are worth it to be used again. Only the first eight numbers count.
      const size = 2 ** 16
      const eight = ({ numbers }) => [...numbers.subarray(0, 8)]
      const ran = async (gpu) => {
        const mix = [3, 7, 20].map((ms, i) => gpu.program(`mix ${i}`, ms, ([into, from], [plus], [times], [past]) => into.subarray(0, 8).forEach((one, at) => (into[at] = (one * (3 + i) + from[(at + past) % 8] * times + plus) % 9973))))
        const make = (_, i) => gpu.createBuffer({ size, usage: WORKS, label: `buffer ${i}` })
        const buffers = Array.from({ length: 4 }, make)
        const sizes = make(null, 'of sizes')
        gpu.queue.writeBuffer(sizes, 0, Float64Array.of(0, 4, 1, 1, 0, 0, 0, 0))
        const reads = []
        for (const { what, many, a, b, number, works } of script) {
          const encoder = gpu.createCommandEncoder({})
          if (what < 3) {
            const pass = encoder.beginComputePass({})
            for (let i = 0; i < many; i++) {
              const other = (a + 1 + (i % 3)) % 4
              const values = new Float64Array([number + i])
              const offsets = new Uint32Array([9, 1 + (i % 4), 9])
              pass.setPipeline(mix[(i + number) % 3])
              pass.setBindGroup(0, [buffers[a]])
              if (i % 5 === 0) pass.setBindGroup(1, [buffers[other]], offsets, 1, 1)
              pass.setImmediates(0, values)
              if (i % 7 === 6) pass.dispatchWorkgroupsIndirect(sizes, 8)
              else pass.dispatchWorkgroups(1 + (i % 2), 1, 1)
              values[0] = -1 // the library uses the same few numbers again
              offsets.fill(0)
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
            const back = gpu.createBuffer({ size, usage: USES.MAP_READ | USES.COPY_DST, label: 'read' })
            const copy = gpu.createCommandEncoder({})
            copy.copyBufferToBuffer(buffers[b], 0, back, 0, 64)
            gpu.queue.submit([copy.finish()])
            reads.push(back.mapAsync().then(() => ([...back.read.subarray(0, 8)])))
          }
          if (what === 7) {
            buffers[a].destroy()
            buffers[a] = make(null, a)
          }
          await gpu.work(works)
        }
        const last = gpu.queue.onSubmittedWorkDone().then(() => buffers.map(eight))
        await gpu.work(Infinity)
        return [await Promise.all(reads), await last]
      }
      const [[gpu], plain] = [portioned(), new FakeGpu()]
      expect(await ran(gpu), `seed ${seed}`).toEqual(await ran(plain))
      expect(gpu.longest).toBeLessThanOrEqual(100)
      expect(gpu.made.length).toBeLessThan(plain.made.length)
    }
  })
})

// WebKit has the memory of a buffer back only once it has collected it, and a model that writes gives back a hundred
// megabytes with every word.
describe('a buffer that the library gives back', () => {
  const MB = 2 ** 20
  const large = (many) => ({ size: many * MB, usage: WORKS })

  it('is used again for the next one like it, once the card is done with what was asked for before', async () => {
    const [gpu] = portioned()
    const fills = gpu.program('fills', 30, ([into], [by]) => into.fill(by))
    const word = (by) => {
      const [more, one] = [gpu.createBuffer(large(1)), gpu.createBuffer(large(4))]
      const encoder = gpu.createCommandEncoder({})
      const pass = encoder.beginComputePass({})
      pass.setPipeline(fills)
      pass.setImmediates(0, Float64Array.of(by))
      for (const buffer of [more, one]) {
        pass.setBindGroup(0, [buffer])
        pass.dispatchWorkgroups(1)
      }
      pass.end()
      gpu.queue.submit([encoder.finish()])
      return [more, one]
    }
    for (let i = 1; i <= 30; i++) {
      const buffers = word(i)
      const over = gpu.queue.onSubmittedWorkDone().then(() => buffers.map(({ numbers }) => numbers[5]))
      for (const one of buffers) one.destroy()
      await gpu.work(Infinity)
      expect(await over).toEqual([i, i])
    }
    expect(gpu.made).toHaveLength(2)
    const again = gpu.createBuffer(large(4))
    await gpu.work(Infinity)
    expect(gpu.made[1]).toBe(again)
    expect(again.numbers.every((one) => one === 0)).toBe(true) // as a new one
  })

  it('lies ready for as long as there is room: what nobody asked for the longest goes first', () => {
    const [gpu] = portioned({ spare: 10 * MB })
    const [one, four, two] = [1, 4, 2].map((many) => gpu.createBuffer(large(many)))
    for (const each of [one, four, two]) each.destroy()
    gpu.createBuffer(large(4)).destroy() // 7 of the 10 lie ready now, those of four were asked for last
    const three = gpu.createBuffer(large(3))
    three.destroy()
    expect([one, two, four, three].map(({ gone }) => gone)).toEqual([false, false, false, false])
    const other = gpu.createBuffer({ size: 2 * MB, usage: USES.COPY_DST })
    other.destroy()
    expect([one, two, four, three, other].map(({ gone }) => gone)).toEqual([true, true, false, false, false])
    const most = gpu.createBuffer(large(11))
    most.destroy()
    expect([four, three, other, most].map(({ gone }) => gone)).toEqual([false, false, false, true])
  })

  it('is gone where it cannot be used again, or is hardly worth it', () => {
    const [gpu] = portioned()
    const gone = (how) => {
      const one = gpu.createBuffer({ ...large(1), ...how })
      one.destroy()
      return one.gone
    }
    expect(gone({ usage: USES.MAP_READ | USES.COPY_DST })).toBe(true) // the page may still read it
    expect(gone({ usage: USES.STORAGE })).toBe(true) // nothing can wipe it
    expect(gone({ mappedAtCreation: true })).toBe(true)
    expect(gone({ size: 1024 })).toBe(true)
    expect(gone()).toBe(false)
    // One that the page wants to fill as it is made is a new one.
    expect(gpu.createBuffer({ ...large(1), mappedAtCreation: true })).toBe(gpu.made.at(-1))
  })

  // On a Mac each command leaves 16 KB on the card.
  it('is to be collected once it is gone, as is what each command works on', () => {
    const lets = vi.fn()
    const [gpu] = portioned({ sweep: { lets }, spare: 4 * MB })
    const [three, six] = [gpu.createBuffer(large(3)), gpu.createBuffer(large(6))]
    expect(gpu.createBindGroup({ entries: [{ binding: 0, resource: { buffer: three } }] })).toEqual([three])
    expect(lets.mock.calls.splice(0)).toEqual([[2 ** 14]])
    for (const one of [three, six]) one.destroy()
    expect(lets.mock.calls.splice(0)).toEqual([[6 * MB]]) // the other lies ready
    gpu.createBuffer(large(2)).destroy()
    expect(lets.mock.calls.splice(0)).toEqual([[3 * MB]]) // and makes room for this one
  })

  it('is given back once, also where the library does so twice', () => {
    const [gpu] = portioned()
    const one = gpu.createBuffer(large(1))
    one.destroy()
    one.destroy()
    const [first, second] = [gpu.createBuffer(large(1)), gpu.createBuffer(large(1))]
    expect(first).toBe(one)
    expect(second).not.toBe(one)
  })

  it('is gone with the card', async () => {
    const [gpu] = portioned()
    const one = gpu.createBuffer(large(1))
    gpu.goes()
    await settled()
    one.destroy()
    expect(one.gone).toBe(true)
  })
})
