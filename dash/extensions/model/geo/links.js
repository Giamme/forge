// links.js: numbers for what a large body has a million of: the edges between its points, and the places where its corners
// lie. A Map does the same with a text or a long number for each; these are flat lists, so that the memory of a page is
// enough for a body of a million faces, and finding one takes no longer than it has to.

const LONG = 24 // edges in the list of one point, about: another goes to the list of its other point
const FULL = 0.5 // of the slots: as many are taken at the most
const slotsFor = (room) => 2 ** Math.ceil(Math.log2(Math.max(room, 8) / FULL))

const longer = (list, size) => {
  const out = new list.constructor(size)
  out.set(list)
  return out
}

// Links gives each edge a number, in the order in which they come: the same one from either of its ends. ends has the two
// points of each, the lower first.
export class Links {
  // count is how many points there are, and room about how many edges there will be: it gets more where that is too few.
  constructor(count, room = count * 2) {
    this.many = 0
    this.ends = new Int32Array(Math.max(Math.ceil(room), 8) * 2)
    // Each edge stands in a list at its lower point: next leads from one to the one that came before it. At the tip of a
    // cone, where a list would get too long, it stands at its other point.
    this.first = new Int32Array(count).fill(-1)
    this.next = new Int32Array(this.ends.length / 2)
  }

  // seek finds an edge, or -1; at is then the point in whose list it belongs.
  seek(low, high) {
    const { ends, next, first } = this
    let steps = 0
    for (let e = first[low]; e >= 0; e = next[e], steps++) if (ends[e * 2] === low && ends[e * 2 + 1] === high) return e
    this.at = low
    if (steps < LONG) return -1
    for (let e = first[high]; e >= 0; e = next[e]) if (ends[e * 2] === low && ends[e * 2 + 1] === high) return e
    this.at = high
    return -1
  }

  // find is the number of the edge between two points, or -1.
  find(a, b) {
    return a < b ? this.seek(a, b) : this.seek(b, a)
  }

  // of is the same, and gives it one when it has none.
  of(a, b) {
    const low = a < b ? a : b
    const high = a < b ? b : a
    const known = this.seek(low, high)
    if (known >= 0) return known
    const e = this.many++
    if (e === this.next.length) {
      this.ends = longer(this.ends, e * 4)
      this.next = longer(this.next, e * 2)
    }
    this.ends[e * 2] = low
    this.ends[e * 2 + 1] = high
    this.next[e] = this.first[this.at]
    this.first[this.at] = e
    return e
  }
}

// Places gives each three whole numbers a number, in the order in which they come: the cell of a grid that a point lies in.
export class Places {
  constructor(room = 64) {
    this.many = 0
    this.cells = new Float64Array(Math.max(room, 8) * 3)
    this.slots = new Int32Array(slotsFor(room)).fill(-1)
  }

  slotOf(x, y, z) {
    const { slots, cells } = this
    const last = slots.length - 1
    let at = Math.imul(x, 73856093) ^ Math.imul(y, 19349663) ^ Math.imul(z, 83492791)
    at = Math.imul(at ^ (at >>> 16), 0x45d9f3b)
    at = (at ^ (at >>> 15)) & last
    for (;;) {
      const i = slots[at] * 3
      if (i < 0 || (cells[i] === x && cells[i + 1] === y && cells[i + 2] === z)) return at
      at = (at + 1) & last
    }
  }

  find(x, y, z) {
    return this.slots[this.slotOf(x, y, z)]
  }

  of(x, y, z) {
    const at = this.slotOf(x, y, z)
    if (this.slots[at] >= 0) return this.slots[at]
    const n = this.many++
    if (n * 3 >= this.cells.length) this.cells = longer(this.cells, this.cells.length * 2)
    this.cells[n * 3] = x
    this.cells[n * 3 + 1] = y
    this.cells[n * 3 + 2] = z
    this.slots[at] = n
    if (this.many > this.slots.length * FULL) this.widen()
    return n
  }

  widen() {
    this.slots = new Int32Array(this.slots.length * 2).fill(-1)
    for (let n = 0; n < this.many; n++) this.slots[this.slotOf(this.cells[n * 3], this.cells[n * 3 + 1], this.cells[n * 3 + 2])] = n
  }
}
