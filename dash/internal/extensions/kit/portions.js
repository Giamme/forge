// portions.js: hands the graphics card its work in short portions, as a Card (card.js) does by itself. What runs a model
// asks for a whole step of it in one go. On a small card that takes many seconds: the screen stands still meanwhile, and
// Stop has to wait. Nor may anybody keep a card for so long: macOS and Windows take it away, and so does Safari from 27.2
// on, when something is not done three seconds after the card was given it, with all that lay before it. Here the card gets
// no more at once than it does in a moment, and the next while it is still at that.
import { Sweep } from './memory.js'

const MOMENT = 50 // ms
const AHEAD = 2 // so many portions the card has at once, and never waits for the next
const LONG = 50 // commands. A step of a picture has hundreds, what prepares it has a few.
const LEAST = 0.01 // ms
const SPARE = 2 ** 28 // bytes of buffers that lie ready to be used again
const SMALL = 2 ** 16 // bytes. A smaller one is as well made anew.
const GROUP = 2 ** 14 // bytes that a Mac's card has for each bind group

const NOTHING = { ms: 0 } // what moving numbers costs
const [MAPS, FILLS] = [3, 8] // how a buffer may be used: MAP_READ and MAP_WRITE, and COPY_DST, in the browser's own numbers

// near is one number for sizes that lie close together, and the next for those up to twice as large.
const near = (size) => Math.round(2 * Math.log2(size))

// bytesOf is what a call of the browser's hands over: from and size count numbers of the array, or bytes of a buffer.
function bytesOf(data, from = 0, size) {
  const { buffer = data, byteOffset = 0, byteLength, BYTES_PER_ELEMENT: one = 1 } = data
  return new Uint8Array(buffer, byteOffset + from * one, size === undefined ? byteLength - from * one : size * one)
}

// List takes down what the library would have the card do. It stands for the browser's own encoder, and for what that makes,
// as far as models use them: programs that compute, and what moves numbers from one buffer to another. A command is {call (as
// the browser takes it)}, and that of a program {program, size, call, set (the calls before it that it goes by)}.
class List {
  constructor() {
    this.commands = []
    this.at = 0 // so many of them the card has had
  }

  beginComputePass() {
    let set = {}
    const sets = (what, ...call) => void (set = { ...set, [what]: call })
    const runs = (size, ...call) => void this.commands.push({ program: set.pipeline[1], size, call, set })
    return {
      setPipeline: (pipeline) => sets('pipeline', 'setPipeline', pipeline),
      setBindGroup: (at, group, offsets = [], from = 0, size = offsets.length) => sets(`group ${at}`, 'setBindGroup', at, group, offsets.slice(from, from + size)),
      setImmediates: (at, data, from, size) => sets(`numbers ${at}`, 'setImmediates', at, bytesOf(data, from, size).slice()),
      dispatchWorkgroups: (x, y = 1, z = 1) => runs(x * y * z, 'dispatchWorkgroups', x, y, z),
      dispatchWorkgroupsIndirect: (buffer, at) => runs(1, 'dispatchWorkgroupsIndirect', buffer, at),
      end: () => {},
    }
  }

  copyBufferToBuffer(...what) {
    this.commands.push({ call: ['copyBufferToBuffer', ...what] })
  }

  clearBuffer(...what) {
    this.commands.push({ call: ['clearBuffer', ...what] })
  }

  finish() {
    return this
  }
}

// Spare has the buffers that the library gave back, for when it asks for one like them again. What writes a text does so with
// every word, for a hundred megabytes, and Safari, and forge's own window on a Mac, have the memory of a buffer back only once
// they collected it (memory.js). A spare one is {buffer, destroy (the browser's own)}.
class Spare {
  constructor(room) {
    this.room = room
    this.size = 0
    this.kinds = new Map() // what there is of a size and a use. The kind that got one last is the last.
  }

  // fits says whether a buffer can be used again: the page never looks into it, and it can be wiped.
  fits({ size, usage, mapState }) {
    return size >= SMALL && size <= this.room && size % 4 === 0 && (usage & (MAPS | FILLS)) === FILLS && mapState === 'unmapped'
  }

  // put lays one ready. What nobody asked for the longest makes room for it.
  put(one) {
    const { size, usage } = one.buffer
    const kind = `${size} ${usage}`
    const same = this.kinds.get(kind) ?? []
    same.push(one)
    this.kinds.delete(kind)
    this.kinds.set(kind, same)
    this.size += size
    for (const [old, all] of this.kinds) {
      while (all.length && this.size > this.room) {
        const { buffer, destroy } = all.shift()
        this.size -= buffer.size
        destroy()
      }
      if (this.size <= this.room) return
      this.kinds.delete(old)
    }
  }

  // take answers one as it is asked for, or undefined.
  take({ size, usage, mappedAtCreation }) {
    if (mappedAtCreation) return undefined
    const one = this.kinds.get(`${size} ${usage}`)?.pop()
    if (one) this.size -= size
    return one
  }

  // ends is for a card that is gone.
  ends() {
    this.room = this.size = 0
    this.kinds.clear()
  }
}

export class Portions {
  // tell hears how much of a long list the card has done, from 0 to 1. spare is how many bytes of buffers may lie ready.
  constructor(device, { moment = MOMENT, ahead = AHEAD, spare = SPARE, sweep = new Sweep(), clock = () => performance.now(), tell = () => {} } = {}) {
    const { queue } = device
    Object.assign(this, { moment, ahead, sweep, clock, tell })
    this.spare = new Spare(spare)
    this.line = [] // what waits: lists, and what has its turn between them, {does}
    this.out = 0 // so many portions the card has
    this.owes = 0 // ms that they take, as far as it is known
    this.gone = false
    this.costs = new WeakMap() // what a program takes over a size, {ms}: program -> the size, by `near` -> cost
    this.done = 0 // when the last portion was
    this.weigh()
    this.card = {
      encoder: device.createCommandEncoder.bind(device),
      submit: queue.submit.bind(queue),
      idle: queue.onSubmittedWorkDone.bind(queue),
    }
    // From here on the library finds these in the place of the browser's own.
    const [createBuffer, createBindGroup] = [device.createBuffer.bind(device), device.createBindGroup.bind(device)]
    const writeBuffer = queue.writeBuffer.bind(queue)
    device.createCommandEncoder = () => new List()
    device.createBindGroup = (how) => {
      sweep.lets(GROUP) // each command has one of its own, which nobody wants after it
      return createBindGroup(how)
    }
    device.createBuffer = (how) => {
      const one = this.spare.take(how)
      if (!one) return this.follow(createBuffer(how))
      const list = new List() // it is to be empty, as a new one is
      list.clearBuffer(one.buffer, 0, how.size)
      queue.submit([list])
      return this.lend(one)
    }
    queue.submit = (lists) => {
      if (this.gone) return
      this.line.push(...lists.filter(({ commands }) => commands.length))
      this.next()
    }
    queue.writeBuffer = (buffer, at, data, from, size) => {
      if (!this.line.length) return writeBuffer(buffer, at, data, from, size)
      const bytes = bytesOf(data, from, size).slice() // the library may write something else there before it has its turn
      return void this.after(() => writeBuffer(buffer, at, bytes))
    }
    queue.onSubmittedWorkDone = () => this.after(this.card.idle)
    device.lost.then(() => this.end())
  }

  // follow has what is asked of a buffer wait for its turn.
  follow(buffer) {
    const [mapAsync, destroy] = [buffer.mapAsync.bind(buffer), buffer.destroy.bind(buffer)]
    buffer.mapAsync = (...how) => this.after(() => mapAsync(...how))
    // WebKit takes the size from a buffer that is gone, so it is counted before.
    return this.lend({ buffer, destroy: () => (this.sweep.lets(buffer.size), destroy()) })
  }

  // lend answers the buffer of {buffer, destroy}. Once the library gives it back it lies ready for the next time.
  lend(one) {
    const { buffer, destroy } = one
    let back = false
    buffer.destroy = () => {
      if (back) return
      back = true
      this.after(() => (this.gone || !this.spare.fits(buffer) ? destroy() : this.spare.put(one)))
    }
    return buffer
  }

  // after does something once the card has all that was asked of it before.
  after(does) {
    if (!this.line.length) return does()
    return new Promise((done, failed) => {
      const turn = () => {
        try {
          done(does())
        } catch (error) {
          failed(error)
        }
      }
      this.line.push({ does: turn })
    })
  }

  // cost is how long a command takes, or undefined before one like it was seen. What a model writes gets longer with each
  // word, and so does what it has the card do: a size that is new costs what one close to it does.
  cost({ program, size }) {
    if (!program) return NOTHING
    const costs = this.costs.get(program)
    const at = near(size)
    const beside = costs?.get(at - 1) ?? costs?.get(at + 1)
    if (beside && !costs.has(at)) costs.set(at, { ...beside })
    return costs?.get(at)
  }

  // next hands the card what it has room for: a portion more than it is at, or as many short ones as make a moment. What only
  // moves numbers it gets at once: a model's weights are gigabytes, which the page holds until the card has them. A command
  // that it has not seen yet it gets with nothing beside it, to learn how long it takes: the work is made of a few dozen
  // kinds, over and over.
  next() {
    while (this.line.length) {
      const [first] = this.line
      if (first.does) {
        this.line.shift()
        first.does()
        continue
      }
      const cost = this.cost(first.commands[first.at])
      const alone = this.learns || !cost
      if (cost !== NOTHING && (alone ? this.out : this.out >= this.ahead && this.owes >= this.moment)) return
      this.hand(this.portion())
    }
  }

  // portion takes out of the line what the card does in a moment, or one new command, or what moves numbers up to the next
  // program.
  portion() {
    const portion = { commands: [], costs: [], ms: 0 }
    for (let [list] = this.line; list?.commands; [list] = this.line) {
      const command = list.commands[list.at]
      const cost = this.cost(command)
      if (portion.commands.length && (!cost || portion.ms + cost.ms > this.moment || (portion.costs[0] === NOTHING && cost !== NOTHING))) break
      portion.commands.push(command)
      portion.costs.push(cost)
      list.at++
      if (list.commands.length >= LONG) portion.share = list.at / list.commands.length
      if (list.at === list.commands.length) this.line.shift()
      if (!cost) break
      portion.ms += cost.ms
    }
    return portion
  }

  hand(portion) {
    const encoder = this.card.encoder()
    let pass = null
    let now = {}
    for (const { set, call: [does, ...what] } of portion.commands) {
      if (!set) {
        pass?.end()
        pass = null
        encoder[does](...what)
        continue
      }
      if (!pass) [pass, now] = [encoder.beginComputePass(), {}]
      for (const [name, call] of Object.entries(set)) if (call !== now[name]) pass[call[0]](...call.slice(1))
      pass[does](...what)
      now = set
    }
    pass?.end()
    const since = this.clock()
    this.card.submit([encoder.finish()])
    this.out++
    this.owes += portion.ms
    const learns = !portion.costs[0]
    if (learns) this.learns = true
    const over = () => {
      const done = this.clock()
      this.out--
      this.owes = this.out && this.owes - portion.ms
      if (learns) this.learns = false
      this.learn(portion, done - Math.max(since, this.done))
      this.done = done
      if (portion.share) this.tell(portion.share)
      this.next()
    }
    this.card.idle().then(over, over)
  }

  // learn keeps how long the card took. Commands that took longer than they were thought to count for more at once, and
  // for less only little by little: a portion that is too short costs nothing. Short portions are weighed together, up to a
  // moment, for the browser may tell of several at a time.
  learn({ commands: [{ program, size }], costs, ms }, took) {
    if (!costs[0]) {
      if (!this.costs.has(program)) this.costs.set(program, new Map())
      this.costs.get(program).set(near(size), { ms: Math.max(LEAST, took) })
      return
    }
    if (!ms) return
    const { scales } = this
    scales.ms += ms
    scales.took += took
    for (const cost of costs) scales.costs.add(cost)
    if (this.out && Math.max(scales.ms, scales.took) < this.moment) return
    const by = Math.min(2, Math.max(0.8, (1 + scales.took / scales.ms) / 2))
    for (const cost of scales.costs) if (cost !== NOTHING) cost.ms = Math.max(LEAST, cost.ms * by)
    this.weigh()
  }

  // weigh begins with empty scales: what was thought to take ms, and took that long.
  weigh() {
    this.scales = { ms: 0, took: 0, costs: new Set() }
  }

  // skip leaves out what is left of lists of so many commands and more, once nobody wants what comes of them. What comes
  // after them has its turn.
  skip(long = LONG) {
    this.line = this.line.filter(({ commands }) => !commands || commands.length < long)
    this.next()
  }

  // end is once the card is gone: nobody waits for it for ever.
  end() {
    this.gone = true
    this.spare.ends()
    this.line = this.line.filter(({ does }) => does)
    this.next()
  }
}
