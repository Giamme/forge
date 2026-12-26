// memory.js: has the browser give back the memory that a page let go of: import { partsOf, Sweep } from './~kit/memory.js'.
//
// A browser collects what a page no longer needs once it thinks that much has come together. WebKit, which draws Safari and
// forge's own window on a Mac and on Linux, thinks too little of what a model takes. The parts in which a file was read stay,
// gigabytes of them, and what the graphics card holds for a page it does not count at all: that stays until the last thing
// which names it was collected, maybe minutes later. And a page that takes more than 8 GB it ends, on a Mac with 16 GB or
// less. So a page that runs a model says itself when it is time.
const MUCH = 2 ** 28 // bytes that are worth a sweep
const PIECE = 2 ** 24 // bytes
const AT_ONCE = 4 // pieces
const MOST = 2 ** 32 // bytes
const TRIES = 3 // to go on with a file, one after the other
const PAUSE = 1000 // milliseconds before each

const late = () => navigator.vendor?.startsWith('Apple') // the others give a buffer back as soon as it is destroyed
const told = new FinalizationRegistry((tell) => tell())

// partsOf yields what an answer of fetch brings, part by part. A part is gone once the next one is asked for: who wants to
// keep it copies it. Where the reading breaks off, as it may on a computer that is short of memory, it goes on from there.
export async function* partsOf({ url, body }) {
  let parts = body.getReader()
  let at = 0 // bytes that came
  let left = TRIES
  const next = async () => {
    for (;;) {
      try {
        parts ??= await restOf(url, at)
        return await parts.read()
      } catch (error) {
        if (!url || !left--) throw error
        parts = null
        await new Promise((go) => setTimeout(go, PAUSE))
      }
    }
  }
  try {
    for (let part = await next(); !part.done; part = await next()) {
      at += part.value.length
      left = TRIES
      yield part.value
      part.value.buffer.transfer?.(0)
    }
  } finally {
    parts?.cancel().catch(() => {}) // of the rest, when who reads had enough
  }
}

// restOf answers what reads a file from this byte on.
async function restOf(url, at) {
  const { status, body } = await fetch(url, { headers: { Range: `bytes=${at}-` } })
  if (status !== 206) throw new Error('The rest of the file cannot be read.')
  return body.getReader()
}

// turn is once the browser had time for something else. A timer would do, but in a page that nobody sees it takes a second.
function turn() {
  return new Promise((done) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => (port1.close(), done())
    port2.postMessage(null)
  })
}

// Sweep has the browser collect what the page let go of since the sweep was made, or since the last time.
export class Sweep {
  // asks is how the page asks for so many bytes, and after `most` of them it asks no more.
  constructor({ most = MOST, asks = (size) => new ArrayBuffer(size) } = {}) {
    Object.assign(this, { most, asks })
    this.begin()
  }

  // Beside what is to go there is a witness, which is let go together with it and as old: the browser tells once it has
  // collected that.
  begin() {
    const witness = {}
    this.loose = 0 // bytes that the page let go of, as far as it was said
    this.now = { witness, gone: new Promise((tell) => told.register(witness, tell)) }
  }

  // lets is told of bytes that the page let go of, and has them collected once they are many.
  lets(size) {
    this.loose += size
    if (this.loose < MUCH || this.sweeps) return
    this.sweeps = true
    this.over().finally(() => (this.sweeps = false))
  }

  // over ends once the browser has collected all, a few hundredths of a second later. It does so when a page asked for
  // enough: an array counts in full, and takes no room as long as nobody writes into it.
  async over() {
    const { gone } = this.now
    this.begin()
    if (!late()) return
    let waits = true
    gone.then(() => (waits = false))
    try {
      for (let size = 0; waits && size < this.most; size += AT_ONCE * PIECE) {
        for (let i = 0; i < AT_ONCE; i++) this.asks(PIECE)
        await Promise.race([gone, turn()])
      }
    } catch {
      // The page is given no array: it collects as it did before.
    }
  }
}
