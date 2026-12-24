// stamp.js: whether a .glb in the project is still what its model is. One that Model writes says of which text it was
// made, near its beginning. The files' times would not do: in a clone they are all as old, and what is undone and done
// again comes back with the time it had.

// stampOf is a short number of a text; the ends of its lines do not count, since git may write them in another way.
export function stampOf(text) {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    if (code === 13) continue
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

const HEAD = 400 // bytes in which a .glb of ours has its stamp
const stampIn = (bytes) => /^\{"asset":\{[^{}]*"extras":\{"scene":"([0-9a-z]+)"\}/.exec(new TextDecoder().decode(bytes.subarray(20, HEAD)))?.[1] ?? null

// Stamps knows the stamps of files. head(file, many) reads the first bytes of one; done is told once one is known.
export class Stamps {
  constructor(head, done = () => {}) {
    this.head = head
    this.done = done
    this.known = new Map() // path -> { of, stamp }, of which state of the file
  }

  // read answers the stamp of a file of the library, null where it has none.
  async read(file) {
    const of = `${file.modified} ${file.size}`
    const has = this.known.get(file.path)
    if (has?.of === of) return has.stamp
    const stamp = stampIn(await this.head(file, HEAD).catch(() => new Uint8Array()))
    this.known.set(file.path, { of, stamp })
    return stamp
  }

  // isOlder answers at once: whether the file was made of another text than this one. What is not known yet is no.
  isOlder(file, text) {
    const has = this.known.get(file.path)
    if (has?.of !== `${file.modified} ${file.size}`) this.read(file).then(this.done)
    return !!has?.stamp && has.stamp !== stampOf(text)
  }
}
