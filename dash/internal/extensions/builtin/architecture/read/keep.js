// keep.js: what was read of each content, kept between visits. A file's facts depend on its content alone, so they
// are kept by git's own name for it: another commit asks only for the files that differ, and a project's second scan
// reads nothing. They stand in the extension's store, packed, in pieces the bridge takes.
import { languageOf } from './languages.js'

// The form of the facts: what an older version of the scanner kept is read anew.
const FORM = 8
const PIECE = 700_000 // letters of one piece
const MOST = 2_600_000 // letters in all: the store holds 5 MB, and has more to keep than this

// key names a content and the language it was read in, short enough to keep many thousands of them.
export const key = (blob, path) => blob.slice(0, 16) + (languageOf(path) ?? baseEnd(path))
const baseEnd = (path) => `.${path.slice(path.lastIndexOf('/') + 1).slice(-14).toLowerCase()}`

// hash is a short name for a long text: not for secrets, only to tell two apart.
export function hash(text) {
  let [a, b] = [0xdeadbeef, 0x41c6ce57]
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i)
    a = Math.imul(a ^ code, 2654435761)
    b = Math.imul(b ^ code, 1597334677)
  }
  a = Math.imul(a ^ (a >>> 16), 2246822507) ^ Math.imul(b ^ (b >>> 13), 3266489909)
  b = Math.imul(b ^ (b >>> 16), 2246822507) ^ Math.imul(a ^ (a >>> 13), 3266489909)
  return (4294967296 * (2097151 & b) + (a >>> 0)).toString(36)
}

async function through(bytes, stream) {
  return new Uint8Array(await new Response(new Response(bytes).body.pipeThrough(stream)).arrayBuffer())
}
export async function pack(value) {
  const bytes = await through(new TextEncoder().encode(JSON.stringify(value)), new CompressionStream('gzip'))
  let out = ''
  for (let i = 0; i < bytes.length; i += 0x6000) out += btoa(String.fromCharCode(...bytes.subarray(i, i + 0x6000)))
  return out
}
export async function unpack(text) {
  const bytes = Uint8Array.from(atob(text), (letter) => letter.charCodeAt(0))
  return JSON.parse(new TextDecoder().decode(await through(bytes, new DecompressionStream('gzip'))))
}

export class Keep {
  // name: what it is kept as. under: another one that is asked first; what it has is not kept twice.
  constructor(store, { name = 'facts', most = MOST, under = null } = {}) {
    Object.assign(this, { store, name, most, under })
    this.all = new Map()
    this.touched = new Set()
    this.changed = false
    this.held = false // while it is, nothing is written
  }

  // load brings back what the last visit kept; nothing when there is none, or it can't be read.
  load() {
    return (this.loading ??= (async () => {
      try {
        const { value } = await this.store.get({ key: this.name, scope: 'project' })
        if (value?.form !== FORM) return
        const pieces = await Promise.all(Array.from({ length: value.pieces }, (_, i) => this.store.get({ key: `${this.name}.${i}`, scope: 'project' })))
        const said = await unpack(pieces.map((piece) => piece.value).join(''))
        for (const [name, facts] of Object.entries(said)) if (!this.all.has(name)) this.all.set(name, facts)
      } catch {
        // What can't be read is read again from git.
      }
    })())
  }
  // forget starts over, for another project.
  forget() {
    this.all.clear()
    this.touched.clear()
    this.loading = null
    this.changed = false
  }

  get(name) {
    const known = this.under?.get(name)
    if (known !== undefined) return known
    const facts = this.all.get(name)
    if (facts !== undefined) this.touched.add(name)
    return facts
  }
  set(name, facts) {
    this.all.set(name, facts)
    this.touched.add(name)
    this.changed = true
  }

  // save writes it all. When that is too much it is only what this visit asked for, and of that as much as there is room
  // for: always the same, so the next visit has less to read.
  save() {
    if (!this.changed || this.held) return this.saving
    this.changed = false
    this.saving = (this.saving ?? Promise.resolve()).then(async () => {
      try {
        let some = [...this.all]
        let text = await pack(Object.fromEntries(some))
        if (text.length > this.most) {
          for (const name of this.all.keys()) if (!this.touched.has(name)) this.all.delete(name)
          some = [...this.all]
          text = await pack(Object.fromEntries(some))
        }
        while (text.length > this.most && some.length) {
          some = some.slice(0, Math.floor((some.length * this.most * 0.95) / text.length))
          text = await pack(Object.fromEntries(some))
        }
        if (!some.length) return
        const pieces = Math.ceil(text.length / PIECE)
        for (let i = 0; i < pieces; i++) await this.store.set({ key: `${this.name}.${i}`, scope: 'project', value: text.slice(i * PIECE, (i + 1) * PIECE) })
        await this.store.set({ key: this.name, scope: 'project', value: { form: FORM, pieces } })
        const { keys } = await this.store.keys({ scope: 'project', prefix: `${this.name}.` })
        for (const name of keys) if (Number(name.slice(this.name.length + 1)) >= pieces) await this.store.remove({ key: name, scope: 'project' })
      } catch {
        // A store that is full keeps nothing; the next visit reads the files again.
      }
    })
    return this.saving
  }
}
