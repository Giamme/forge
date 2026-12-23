// keep.js: what was read of each content, kept between visits. A file's facts depend on its content alone, so they
// are kept by git's own name for it: another commit asks only for the files that differ, and a project's second scan
// reads nothing. They stand packed among the files the extension keeps for itself on this computer: read/<project>/facts-0.bin.
import { languageOf } from './languages.js'

// The form of the facts: what an older version of the scanner kept is read anew.
const FORM = 10
const OWN = '~own'
const SHELF = 'read'
const PIECE = 1_900_000 // bytes of one file: the app writes 2 MB at once
const MOST = 3_000_000 // bytes of one project
const ROOM = 150_000_000 // bytes of all projects: past that the ones go that were written the longest ago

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
export const pack = (value) => through(new TextEncoder().encode(JSON.stringify(value)), new CompressionStream('gzip'))
export const unpack = async (bytes) => JSON.parse(new TextDecoder().decode(await through(bytes, new DecompressionStream('gzip'))))

// bytesOf takes the bytes of files as the app hands them over, in base64, one after the other.
function bytesOf(files) {
  const all = files.map(({ data }) => atob(data))
  const bytes = new Uint8Array(all.reduce((sum, { length }) => sum + length, 0))
  let at = 0
  for (const letters of all) for (let i = 0; i < letters.length; i++) bytes[at++] = letters.charCodeAt(i)
  return bytes
}

export class Keep {
  // bridge: the page's, or a call's. name: what it is kept as. under: another one that is asked first; what it has is not
  // kept twice.
  constructor(bridge, { name = 'facts', most = MOST, room = ROOM, under = null } = {}) {
    Object.assign(this, { bridge, name, most, room, under })
    this.all = new Map()
    this.touched = new Set()
    this.changed = false
    this.held = false // while it is, nothing is written
  }

  // place is the folder of the project.
  async place() {
    return (this.at ??= `${SHELF}/${hash((await this.bridge.project.get()).root)}`)
  }
  // load brings back what the last visit kept; nothing when there is none, or it can't be read.
  load() {
    return (this.loading ??= (async () => {
      try {
        const { files } = this.bridge
        const { entries } = await files.list({ folder: OWN, path: await this.place() })
        const pieces = entries.map(({ path }) => path).filter((path) => pieceOf(path, this.name) >= 0)
        if (!pieces.length) return
        pieces.sort((a, b) => pieceOf(a, this.name) - pieceOf(b, this.name))
        const { form, all } = await unpack(bytesOf(await Promise.all(pieces.map((path) => files.read({ folder: OWN, path })))))
        if (form === FORM) for (const [name, facts] of Object.entries(all)) if (!this.all.has(name)) this.all.set(name, facts)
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
    this.at = null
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
        const packed = (some) => pack({ form: FORM, all: Object.fromEntries(some) })
        const at = await this.place()
        let some = [...this.all]
        let bytes = await packed(some)
        if (bytes.length > this.most) {
          for (const name of this.all.keys()) if (!this.touched.has(name)) this.all.delete(name)
          some = [...this.all]
          bytes = await packed(some)
        }
        while (bytes.length > this.most && some.length) {
          some = some.slice(0, Math.floor((some.length * this.most * 0.95) / bytes.length))
          bytes = await packed(some)
        }
        if (!some.length) return
        const pieces = Math.ceil(bytes.length / PIECE)
        for (let i = 0; i < pieces; i++) await this.bridge.files.put({ folder: OWN, path: `${at}/${this.name}-${i}.bin`, data: bytes.slice(i * PIECE, (i + 1) * PIECE) })
        await this.sweep(at, pieces)
      } catch {
        // Where there is no room for it, or no writing, the next visit reads the files again.
      }
    })
    return this.saving
  }
  // sweep has go what is too much: the pieces past the last one, and the projects written the longest ago.
  async sweep(at, pieces) {
    const { files, store } = this.bridge
    const remove = (path) => files.remove({ folder: OWN, path, gone: true })
    const folders = new Map()
    let all = 0
    for (const { path, dir, size, modified } of (await files.list({ folder: OWN, path: SHELF, deep: true })).entries) {
      if (dir) continue
      if (path.startsWith(`${at}/`) && pieceOf(path, this.name) >= pieces) await remove(path)
      const folder = path.slice(0, path.lastIndexOf('/'))
      const one = folders.get(folder) ?? { size: 0, modified: 0 }
      folders.set(folder, { size: one.size + size, modified: Math.max(one.modified, modified) })
      all += size
    }
    for (const [folder, { size }] of [...folders].sort(([, a], [, b]) => a.modified - b.modified)) {
      if (all <= this.room) break
      if (folder === at) continue
      await remove(folder)
      all -= size
    }
    // It stood in the store before, whose 5 MB for all projects it filled.
    const { keys } = await store.keys({ scope: 'project', prefix: this.name })
    for (const key of keys) await store.remove({ key, scope: 'project' })
  }
}

// pieceOf is the number of a piece of what is kept as name; -1 for another file.
const pieceOf = (path, name) => Number(new RegExp(`/${name}-(\\d+)\\.bin$`).exec(path)?.[1] ?? -1)
