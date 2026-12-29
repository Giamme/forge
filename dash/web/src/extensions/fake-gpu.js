// fake-gpu.js: a graphics card for tests, as far as a page's engine uses WebGPU. Its programs are functions over the
// numbers in its buffers, and each says how long it takes. It does what it was handed in that order, when the test has it
// work, and has a clock of its own.
export const USES = { MAP_READ: 1, MAP_WRITE: 2, COPY_SRC: 4, COPY_DST: 8, STORAGE: 128 } // GPUBufferUsage
const sum = (numbers) => numbers.reduce((a, b) => a + b, 0)
const putAt = (list, at, one) => Object.assign([...list], { [at]: one })
// numbersOf is what a call hands over, as numbers or as their bytes: as it is now.
const numbersOf = (data) => (data instanceof Uint8Array ? new Float64Array(data.slice().buffer) : data.slice())
export const settled = () => new Promise((done) => setImmediate(done))

// jsdom calls itself a WebKit, which has to be made to collect what a page let go of (kit-memory.test.js). With this card
// the page is in a browser that does so by itself.
Object.defineProperty(navigator, 'vendor', { configurable: true, value: 'Google Inc.' })

// list has a card do programs over a size, one after the other, as a library asks for them.
export function list(gpu, programs, { group = [], size = [1, 1, 1] } = {}) {
  const encoder = gpu.createCommandEncoder({ label: 'compute-dispatch' })
  const pass = encoder.beginComputePass({})
  for (const one of programs) {
    pass.setPipeline(one)
    pass.setBindGroup(0, group)
    pass.dispatchWorkgroups(...size)
  }
  pass.end()
  gpu.queue.submit([encoder.finish()])
}

export class FakeGpu extends EventTarget {
  constructor() {
    super()
    this.now = 0 // ms
    this.handed = [] // what it has not done yet: {does}, and {ms, names} of what it was given to work on
    this.portions = [] // each thing that was handed over at once: the names of its programs
    this.made = [] // its buffers, also those that are gone
    this.most = 0 // so many of them it had at the same time
    this.longest = 0 // ms of work it had at the same time
    this.lost = new Promise((done) => {
      const goes = (how) => {
        this.gone = true
        for (const { ends } of this.handed.splice(0)) ends?.()
        done(how)
      }
      this.goes = (message = 'A valid external Instance reference no longer exists.') => goes({ reason: 'unknown', message })
      this.destroy = () => goes({ reason: 'destroyed', message: '' })
    })
    this.queue = {
      submit: (lists) => {
        const commands = lists.flat()
        for (const { uses } of commands) for (const one of uses) if (one.gone) throw new Error(`The card is handed ${one.label}, which is gone.`)
        if (this.gone) return
        const names = commands.map(({ name }) => name)
        this.portions.push(names)
        this.handed.push({ names, ms: sum(commands.map(({ ms }) => ms)), does: () => commands.forEach(({ does }) => does()) })
        this.most = Math.max(this.most, this.handed.filter(({ names: some }) => some).length)
        this.longest = Math.max(this.longest, sum(this.handed.map(({ ms = 0 }) => ms)))
      },
      writeBuffer: (buffer, at, data, from = 0, size = data.length - from) => {
        const numbers = numbersOf(data.subarray(from, from + size))
        this.handed.push({ does: () => buffer.numbers.set(numbers, at / 8) })
      },
      onSubmittedWorkDone: () => this.after(() => {}),
    }
  }

  after = (does) => {
    if (this.gone || !this.handed.length) return Promise.resolve(does())
    return new Promise((done) => void this.handed.push({ does: () => done(does()), ends: done }))
  }

  // createBuffer makes a buffer of numbers of eight bytes each. One that is gone has no size any more, as in WebKit.
  createBuffer = ({ size, usage = USES.STORAGE | USES.COPY_DST | USES.COPY_SRC, mappedAtCreation = false, label = 'a buffer' }) => {
    const buffer = { size, usage, mapState: mappedAtCreation ? 'mapped' : 'unmapped', label, numbers: new Float64Array(size / 8), gone: false, destroy: () => Object.assign(buffer, { gone: true, size: 0 }) }
    buffer.mapAsync = () => this.after(() => (buffer.read = buffer.numbers.slice()))
    this.made.push(buffer)
    return buffer
  }

  // createBindGroup says which buffers a program works on: here the list of them.
  createBindGroup = ({ entries }) => entries.map(({ resource }) => resource.buffer)

  // program is a pipeline: does is called with the numbers of its groups' buffers, the values, the size and the offsets.
  program = (name, ms, does = () => {}) => ({ name, ms, does })

  createCommandEncoder = () => {
    const commands = []
    return {
      beginComputePass: () => {
        let [pipeline, values] = []
        let [groups, offsets] = [[], []]
        const runs = (size, from = []) => {
          const [{ name, ms, does }, uses, with_, past] = [pipeline, groups.flat(), values, offsets.flat()]
          commands.push({ name, ms, uses: [...uses, ...from], does: () => does(uses.map(({ numbers }) => numbers), with_, size(), past) })
        }
        return {
          setPipeline: (one) => (pipeline = one),
          setBindGroup: (at, one, past = [], from = 0, many = past.length) => ([groups, offsets] = [putAt(groups, at, one), putAt(offsets, at, [...past.slice(from, from + many)])]),
          setImmediates: (_, one) => (values = numbersOf(one)),
          dispatchWorkgroups: (...size) => runs(() => size),
          dispatchWorkgroupsIndirect: (from, at) => runs(() => [...from.numbers.slice(at / 8, at / 8 + 3)], [from]),
          end: () => {},
        }
      },
      copyBufferToBuffer: (from, at, to, there, bytes) => commands.push({ name: 'copy', ms: 0, uses: [from, to], does: () => to.numbers.set(from.numbers.slice(at / 8, (at + bytes) / 8), there / 8) }),
      clearBuffer: (one, at, bytes) => commands.push({ name: 'clear', ms: 0, uses: [one], does: () => one.numbers.fill(0, at / 8, (at + bytes) / 8) }),
      finish: () => commands,
    }
  }

  // work has it do the next of what it was given, or so many, with what waited for it, or, with Infinity, until there is
  // nothing left to do.
  async work(many = 1) {
    for (let done = 0; done < many && this.handed.length; done++) {
      do {
        const { ms = 0, does } = this.handed.shift()
        this.now += ms
        does()
      } while (this.handed.length && !this.handed[0].names)
      await settled()
    }
  }
}
