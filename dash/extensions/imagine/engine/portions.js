// portions.js: hands the card its work in short portions. The library asks for a whole step of a picture in one go. On a
// small card that takes many seconds: the screen stands still meanwhile, Stop has to wait, and macOS and Windows take the
// card away from who keeps it for so long. Here the card gets no more at once than it does in a moment, and the next while
// it is still at that.
const MOMENT = 50 // ms
const AHEAD = 2 // so many portions the card has at once, and never waits for the next
const LONG = 50 // commands. Reading the words, a step and the end of a picture have hundreds, what prepares them has a few.
const LEAST = 0.01 // ms

const NOTHING = { ms: 0 } // what copying and clearing cost

// bytesOf is what a call of the browser's hands over: from and size count numbers of the array, or bytes of a buffer.
function bytesOf(data, from = 0, size) {
  const { buffer = data, byteOffset = 0, byteLength, BYTES_PER_ELEMENT: one = 1 } = data
  return new Uint8Array(buffer, byteOffset + from * one, size === undefined ? byteLength - from * one : size * one)
}

// List takes down what the library would have the card do. It stands for the browser's own encoder, and for what that makes,
// as far as the library uses them.
class List {
  constructor() {
    this.commands = []
    this.at = 0 // so many of them the card has had
  }

  beginComputePass() {
    let now = {}
    return {
      setPipeline: (pipeline) => void (now = { ...now, pipeline }),
      setBindGroup: (_, group) => void (now = { ...now, group }),
      setImmediates: (at, data, from, size) => void (now = { ...now, values: [at, bytesOf(data, from, size).slice()] }),
      dispatchWorkgroups: (...size) => void this.commands.push({ ...now, size }),
      end: () => {},
    }
  }

  copyBufferToBuffer(...what) {
    this.commands.push({ moves: 'copyBufferToBuffer', what })
  }

  clearBuffer(...what) {
    this.commands.push({ moves: 'clearBuffer', what })
  }

  finish() {
    return this
  }
}

export class Portions {
  // tell hears how much of a long list the card has done, from 0 to 1.
  constructor(device, { moment = MOMENT, ahead = AHEAD, clock = () => performance.now(), tell = () => {} } = {}) {
    const { queue } = device
    Object.assign(this, { moment, ahead, clock, tell })
    this.line = [] // what waits: lists, and what has its turn between them, {does}
    this.out = 0 // so many portions the card has
    this.gone = false
    this.costs = new WeakMap() // what a program took over a size, {ms}: pipeline -> size -> cost
    this.done = 0 // when the last portion was
    this.card = {
      encoder: device.createCommandEncoder.bind(device),
      submit: queue.submit.bind(queue),
      idle: queue.onSubmittedWorkDone.bind(queue),
    }
    // From here on the library finds these in the place of the browser's own.
    const [createBuffer, writeBuffer] = [device.createBuffer.bind(device), queue.writeBuffer.bind(queue)]
    device.createCommandEncoder = () => new List()
    device.createBuffer = (how) => this.follow(createBuffer(how))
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
    buffer.destroy = () => void this.after(destroy)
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

  // cost is how long a command takes, or undefined before it was seen.
  cost({ moves, pipeline, size }) {
    return moves ? NOTHING : this.costs.get(pipeline)?.get(String(size))
  }

  // next hands the card what it has room for. A command that it has not seen yet it gets with nothing beside it, to learn how
  // long it takes: the work is made of a few dozen kinds, over and over.
  next() {
    while (this.line.length) {
      const [first] = this.line
      if (first.does) {
        this.line.shift()
        first.does()
        continue
      }
      const alone = this.learns || !this.cost(first.commands[first.at])
      if (this.out >= (alone ? 1 : this.ahead)) return
      this.hand(this.portion())
    }
  }

  // portion takes out of the line what the card does in a moment, or one new command.
  portion() {
    const portion = { commands: [], costs: [], ms: 0 }
    for (let [list] = this.line; list?.commands; [list] = this.line) {
      const command = list.commands[list.at]
      const cost = this.cost(command)
      if (portion.commands.length && (!cost || portion.ms + cost.ms > this.moment)) break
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
    for (const command of portion.commands) {
      if (command.moves) {
        pass?.end()
        pass = null
        encoder[command.moves](...command.what)
        continue
      }
      if (!pass) [pass, now] = [encoder.beginComputePass(), {}]
      if (command.pipeline !== now.pipeline) pass.setPipeline(command.pipeline)
      if (command.group !== now.group) pass.setBindGroup(0, command.group)
      if (command.values && command.values !== now.values) pass.setImmediates(...command.values)
      pass.dispatchWorkgroups(...command.size)
      now = command
    }
    pass?.end()
    const since = this.clock()
    this.card.submit([encoder.finish()])
    this.out++
    this.learns = !portion.costs[0]
    const over = () => {
      const done = this.clock()
      ;(this.times ??= []).push([done - Math.max(since, this.done), portion.commands.length, `${portion.commands[0].pipeline?.label ?? portion.commands[0].moves} ${portion.commands[0].size ?? ''}${portion.costs[0] ? '' : ' new'}`])
      this.learn(portion, done - Math.max(since, this.done))
      this.done = done
      this.out--
      this.learns = false
      if (portion.share) this.tell(portion.share)
      this.next()
    }
    this.card.idle().then(over, over)
  }

  // learn keeps how long the card took. Commands that took longer than they were thought to count for more at once, and
  // for less only little by little: a portion that is too short costs nothing.
  learn({ commands: [{ pipeline, size }], costs, ms }, took) {
    if (!costs[0]) {
      if (!this.costs.has(pipeline)) this.costs.set(pipeline, new Map())
      this.costs.get(pipeline).set(String(size), { ms: Math.max(LEAST, took) })
    } else if (ms) {
      const by = Math.min(2, Math.max(0.8, (1 + took / ms) / 2))
      for (const cost of new Set(costs)) cost.ms *= by
    }
  }

  // skip leaves out what is left of long lists, once nobody wants the picture any more. What comes after them has its turn.
  skip() {
    this.line = this.line.filter(({ commands }) => !commands || commands.length < LONG)
    this.next()
  }

  // end is once the card is gone: nobody waits for it for ever.
  end() {
    this.gone = true
    this.line = this.line.filter(({ does }) => does)
    this.next()
  }
}
