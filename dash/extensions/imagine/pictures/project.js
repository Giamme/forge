// project.js: the pictures of the project, wherever they are in it: which there are, how large and how heavy each is, where
// a new one goes, and every change to them, each of which is a step that can be taken back.
import { Steps } from '../~kit/steps.js'
import { free } from '../library/names.js'
import { FIRST, headOf } from './head.js'

export const SHOWN = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif']
export const WRITTEN = ['png', 'jpg', 'jpeg', 'webp']
export const HEAVY = 300 * 1024 // bytes from which on a picture is slow to load on a page
const ASIDE = /(^|\/)(tests?|__tests__|__snapshots__|fixtures?|e2e|examples?|node_modules|vendor|dist|build|coverage)(\/|$)/i // folders whose pictures are not those of the product
const ICON = /(^|\/)(favicon|apple-touch-icon|android-chrome|mstile|ic_launcher|appicon|icon)(?![a-z])[^/]*$|\.appiconset\/|\/mipmap-/i // the app's own icons, which lie where they have to
const FIRST_PLACE = 'assets/pictures'
const PLACE = { key: 'place', scope: 'project' }
const AT_ONCE = 6

export const nameOf = (path) => path.split('/').at(-1)
export const folderOf = (path) => path.split('/').slice(0, -1).join('/')
export const bare = (path) => path.replace(/\.[^./]+$/, '')
export const kindOf = (path) => (/\.([a-z0-9]+)$/i.exec(path)?.[1] ?? '').toLowerCase().replace('jpeg', 'jpg')

// ofProduct says whether a picture is one of the product, and not of its tests or an icon of the app.
export const ofProduct = (path) => !ASIDE.test(path) && !ICON.test(path)

export class Project {
  constructor(bridge) {
    this.bridge = bridge
    this.steps = new Steps(bridge, { folder: '.' })
    this.files = [] // {path, name, folder, kind, size, modified, href, and once measured: width, height, moves}
    this.place = null // the folder that was picked for new pictures
    this.cut = false // whether there are more than the app lists
    this.late = false // whether the project took too long to look through
    this.known = new Map() // what the files' first bytes said, by path, size and time
    this.asked = 0 // how often the project was listed, and the listing that is held
    this.held = 0
  }

  // load lists the project's pictures. A listing that comes after one that was asked for later is out of date.
  async load() {
    const turn = ++this.asked
    const [{ entries, truncated, late }, { value }] = await Promise.all([this.bridge.files.list({ folder: '.', kinds: SHOWN }), this.bridge.store.get(PLACE), this.steps.load()])
    if (turn < this.held) return this
    this.held = turn
    this.files = entries.map(({ path, size, modified, href }) => ({ path, name: nameOf(path), folder: folderOf(path), kind: kindOf(path), size, modified, href, ...this.known.get(`${path} ${size} ${modified}`) }))
    this.cut = truncated
    this.late = !!late
    this.place = value ?? null
    return this
  }

  // missing says why these may not be all of the project's pictures, where that is so.
  get missing() {
    if (this.late) return 'This project takes long to look through: some of its pictures may be missing here.'
    return this.cut ? `The project has more pictures than can be listed: these are ${this.files.length} of them.` : ''
  }

  find = (path) => this.files.find((one) => one.path === path) ?? null
  has = (path) => this.files.some((one) => one.path.toLowerCase() === path.toLowerCase())

  // folders are those with pictures in them, by name: [{path, count, size}].
  get folders() {
    const all = new Map()
    for (const { folder, size } of this.files) {
      const one = all.get(folder) ?? { path: folder, count: 0, size: 0 }
      all.set(folder, { ...one, count: one.count + 1, size: one.size + size })
    }
    return [...all.values()].sort((a, b) => a.path.localeCompare(b.path))
  }

  // goes is the folder a new picture goes to: the one that was picked, or the one with the most pictures of the product.
  get goes() {
    if (this.place !== null) return this.place
    const counts = new Map()
    for (const { path, folder } of this.files) if (ofProduct(path)) counts.set(folder, (counts.get(folder) ?? 0) + 1)
    const [first] = [...counts].sort(([a, some], [b, more]) => more - some || a.localeCompare(b))
    return first?.[0] ?? FIRST_PLACE
  }

  async puts(folder) {
    this.place = folder
    await this.bridge.store.set({ ...PLACE, value: folder })
  }

  // open is a name for a new picture that no other has.
  open = (folder, name, kind) => free(`${folder ? `${folder}/` : ''}${name}.${kind}`, this.has)

  // measure finds out how many pixels some of the files have, from their first bytes.
  async measure(files = this.files, { signal } = {}) {
    const left = files.filter(({ width }) => width === undefined)
    const work = async () => {
      for (let one = left.shift(); one && !signal?.aborted; one = left.shift()) {
        const head = await this.head(one).catch(() => null) // it went while the others were read
        Object.assign(one, { width: head?.width ?? null, height: head?.height ?? null, moves: head?.moves ?? false })
        this.known.set(`${one.path} ${one.size} ${one.modified}`, { width: one.width, height: one.height, moves: one.moves })
      }
    }
    await Promise.all(Array.from({ length: AT_ONCE }, work))
    return files
  }

  async head({ href, size }) {
    const read = async (many) => headOf(new Uint8Array(await (await fetch(href, { headers: { Range: `bytes=0-${many - 1}` } })).arrayBuffer()))
    const head = await read(FIRST)
    // A photograph may bring much before its size: a small copy of itself, or a profile of its colours.
    return head && head.width === null && size > FIRST ? read(FIRST * 16) : head
  }

  read = async ({ href }) => (await fetch(href)).blob()

  // write puts pictures into the project, all of them as one step: each is {path, file}, and old when it stands in the place
  // of another, whose file goes, whether it has the same name or not. A new one gets a number behind its name where a file
  // came there since, and its path says so. Where one of them fails, none is there.
  async write(pieces, { by, title }) {
    const { steps } = this
    const before = steps.undoes()?.id
    try {
      return await steps.run({ title, by }, async (work) => {
        for (const piece of pieces) {
          const { path, file, old } = piece
          if (old && path !== old && this.has(path)) throw new Error(`${path} is there already.`)
          if (old) await work.remove(old)
          piece.path = await work.create(old ? path : (taken) => free(path, (one) => taken(one) || (one !== path && this.has(one))), file)
        }
      })
    } catch (error) {
      const half = steps.undoes()
      if (half && half.id !== before) await steps.undo((one) => one.id === half.id)
      throw error
    }
  }

  remove(paths, { by }) {
    const title = paths.length === 1 ? `Delete ${nameOf(paths[0])}` : `Delete ${paths.length} pictures`
    return this.steps.run({ title, by }, async (work) => {
      for (const path of paths) await work.remove(path)
    })
  }

  rename(path, to, { by }) {
    return this.steps.run({ title: `Rename ${nameOf(path)}`, by }, (work) => work.move(path, to))
  }
}
