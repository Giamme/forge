// stamp.js: which model a .glb in the project is of, and whether it is still what that model is. One that Model writes says
// near its beginning of which folder it is, of which text it was made and where it was written: so it is known wherever
// somebody puts it, and from a copy of it. The files' times would not do: in a clone they are all as old, and what is
// undone and done again comes back with the time it had.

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

// stampFor is what the .glb of a model says of itself: { scene, of }, by the model's text and its folder. Where it is written
// into the project it also says at, its path there (acts.js out).
export const stampFor = (text, of) => ({ scene: stampOf(text), of })

const HEAD = 2500 // bytes in which a .glb of ours has its stamp
const AT_ONCE = 8 // files that are read side by side

function stampIn(bytes) {
  const said = /^\{"asset":\{[^{}]*"extras":(\{(?:"(?:[^"\\]|\\.)*"|[^"{}])*\})/.exec(new TextDecoder().decode(bytes.subarray(20, HEAD)))?.[1]
  try {
    const { scene, of, at } = JSON.parse(said ?? '{}')
    return { scene, of, at }
  } catch {
    return {}
  }
}
const stateOf = ({ modified, size }) => `${modified} ${size}`

// Stamps knows the stamps of files. head(file, many) reads the first bytes of one.
export class Stamps {
  constructor(head) {
    this.head = head
    this.known = new Map() // path -> { state, scene, of, at }: of which state of the file, and what its stamp says
  }

  // of is the stamp of a file, an empty one where it has none, and null until it was read.
  of(file) {
    const has = this.known.get(file.path)
    return has?.state === stateOf(file) ? has : null
  }

  // learn reads those of some files that are not known yet.
  async learn(files) {
    const left = files.filter((file) => !this.of(file))
    const some = async () => {
      for (let file = left.shift(); file; file = left.shift()) this.known.set(file.path, { state: stateOf(file), ...stampIn(await this.head(file, HEAD).catch(() => new Uint8Array())) })
    }
    await Promise.all(Array.from({ length: Math.min(AT_ONCE, left.length) }, some))
  }
}
