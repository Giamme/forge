// keep.js: what was read of each content, kept between visits. A file's facts depend on its content alone, so they
// are kept by git's own name for it: another commit asks only for the files that differ, and a project's second scan
// reads nothing. They stand packed among the files the extension keeps for itself on this computer, read/<project>/facts-0.bin
// and on. Each of those holds a share of them and can be read alone: so what is new is written without the rest, and
// neither reading nor writing them holds up the page.
import { pace } from './breath.js'
import { languageOf } from './languages.js'

// The form of the facts: what an older version of the scanner kept is read anew.
const FORM = 13
const OWN = '~own'
const SHELF = 'read'
const SHARE = 1_500_000 // letters of one file before they are packed: the app writes 2 MB at once
const AT_ONCE = 3 // files read side by side: a page has eight questions to the app in all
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
const zip = (text) => through(new TextEncoder().encode(text), new CompressionStream('gzip'))
export const pack = (value) => zip(JSON.stringify(value))
export const unpack = async (bytes) => JSON.parse(new TextDecoder().decode(await through(bytes, new DecompressionStream('gzip'))))

// bytesOf takes the bytes of a file as the app hands them over, in base64.
function bytesOf({ data }) {
  const letters = atob(data)
  const bytes = new Uint8Array(letters.length)
  for (let i = 0; i < letters.length; i++) bytes[i] = letters.charCodeAt(i)
  return bytes
}

export class Keep {
  // bridge: the page's, or a call's. name: what it is kept as. under: another one that is asked first; what it has is not
  // kept twice.
  constructor(bridge, { name = 'facts', most = MOST, room = ROOM, share = SHARE, under = null } = {}) {
    Object.assign(this, { bridge, name, most, room, share, under })
    this.all = new Map()
    this.touched = new Set() // what this visit asked for
    this.fresh = new Set() // what stands in no file yet
    this.pieces = [] // the files, each by its number: { names, letters, bytes }; none where one cannot be read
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
        const { entries } = await this.bridge.files.list({ folder: OWN, path: await this.place() })
        const found = []
        const line = entries.filter(({ path }) => pieceOf(path, this.name) >= 0).values()
        const next = async () => {
          for (const { path, size } of line) found[pieceOf(path, this.name)] = await this.piece(path, size)
        }
        await Promise.all(Array.from({ length: AT_ONCE }, next))
        // In the order they were written: so what has room is the same each time.
        for (const [n, one] of found.entries()) {
          if (!one) continue
          this.pieces[n] = { names: Object.keys(one.all), letters: one.letters, bytes: one.bytes }
          for (const [name, facts] of Object.entries(one.all)) if (!this.all.has(name)) this.all.set(name, facts)
        }
      } catch {
        // There is none yet.
      }
    })())
  }
  // piece is what stands in one of the files; null for one that cannot be read, or that an older version wrote: what was
  // in it is read again from git.
  async piece(path, bytes) {
    try {
      const { form, letters, all } = await unpack(bytesOf(await this.bridge.files.read({ folder: OWN, path })))
      return form === FORM ? { all, letters, bytes } : null
    } catch {
      return null
    }
  }
  // forget starts over, for another project.
  forget() {
    this.all.clear()
    this.touched.clear()
    this.fresh.clear()
    this.pieces = []
    this.loading = null
    this.at = null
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
    this.fresh.add(name)
  }

  // save writes what is new.
  save() {
    if (!this.fresh.size || this.held) return this.saving
    // Where there is no room for it, or no writing, the next visit reads those files again.
    this.saving = (this.saving ?? Promise.resolve()).then(() => this.write()).catch(() => {})
    return this.saving
  }
  // write puts it into files of its own; the last one is filled up first. Where all of it is too much, only what this visit
  // asked for stays, and of that as much as there is room for.
  async write() {
    const at = await this.place()
    const fresh = [...this.fresh]
    this.fresh.clear()
    const last = this.pieces.length - 1
    const some = this.pieces[last]?.letters < this.share / 2 ? await this.put(at, [...this.pieces[last].names, ...fresh], last) : await this.put(at, fresh)
    const known = (name) => this.touched.has(name)
    if (!some && !this.pieces.every((one) => one.names.every(known))) {
      for (const name of [...this.all.keys()]) if (!known(name)) this.all.delete(name)
      this.pieces = []
      await this.put(at, [...this.all.keys()])
    }
    await this.sweep(at)
  }
  // put writes some of what is kept, the first of it in place of what a file has, and says whether there was room for all.
  async put(at, names, instead = null) {
    const rest = pace()
    const left = names.filter((name) => this.all.has(name)).values()
    let n = instead
    for (let row = this.row(left); row; ) {
      const [own, rows] = [[], []]
      let letters = 0
      do {
        own.push(row.name)
        rows.push(row.text)
        letters += row.text.length
        row = this.row(left)
        await rest()
      } while (row && letters + row.text.length <= this.share)
      const data = await zip(`{"form":${FORM},"letters":${letters},"all":{${rows.join()}}}`)
      const others = this.pieces.reduce((sum, one, i) => sum + (i === n ? 0 : one.bytes), 0)
      if (others + data.length > this.most) return false
      // A number is free where a file could not be read.
      n ??= [...this.pieces, null].findIndex((one) => !one)
      await this.bridge.files.put({ folder: OWN, path: `${at}/${this.name}-${n}.bin`, data })
      this.pieces[n] = { names: own, letters, bytes: data.length }
      n = null
    }
    return true
  }
  row(left) {
    const { value: name, done } = left.next()
    return done ? null : { name, text: `${JSON.stringify(name)}:${JSON.stringify(this.all.get(name))}` }
  }
  // sweep has go what is too much: the files past the last one, and the projects written the longest ago.
  async sweep(at) {
    const { files, store } = this.bridge
    const remove = (path) => files.remove({ folder: OWN, path, gone: true })
    const folders = new Map()
    let all = 0
    for (const { path, dir, size, modified } of (await files.list({ folder: OWN, path: SHELF, deep: true })).entries) {
      if (dir) continue
      if (path.startsWith(`${at}/`) && pieceOf(path, this.name) >= this.pieces.length) await remove(path)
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
