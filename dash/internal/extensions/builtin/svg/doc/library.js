// library.js: a project's drawings: every .svg that git knows or would take in, in the folders the project keeps them,
// and the pictures that one could be drawn from. Texts are read once, and again when their file changes.
import { check } from './check.js'
import { Drawing } from './drawing.js'
import { apart, family, traits } from './family.js'

export const PICTURES = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'ico']
export const HOME = 'design/svg' // where drawings go in a project that has none yet
const KEPT = 1500 // drawings kept read

export const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1).replace(/\.svg$/i, '')
export const folderOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
export const pathOf = (folder, name) => `${folder ? `${folder}/` : ''}${name}.svg`

// fileName is a name for a file from what a person or an AI calls a drawing: arrow-left of Arrow (left).
export const fileName = (words, most = 60) =>
  String(words)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\.svg$/i, '')
    .replace(/([a-z0-9])([A-Z])/g, '$1-$2')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, most)
    .replace(/^-+|-+$/g, '') || 'drawing'

// free adds a number to a name until no file has it.
export function free(folder, name, taken) {
  for (let n = 1; ; n++) {
    const path = pathOf(folder, n > 1 ? `${name}-${n}` : name)
    if (!taken(path)) return path
  }
}

export class Library {
  constructor(bridge) {
    this.bridge = bridge
    this.entries = [] // {path, name, folder, size, modified, href}
    this.pictures = []
    this.truncated = false
    this.read = new Map() // path -> {stamp, text: Promise, drawing, facts}
    this.sets = new Map() // folder -> {stamp, set}
  }

  // load lists the project's drawings, and answers whether anything is another than before.
  async load() {
    const list = (kinds) => this.bridge.files.list({ folder: '.', kinds })
    const [drawings, pictures] = await Promise.all([list(['svg']), list(PICTURES)])
    const stamps = (entries) => entries.map(stampOf).join('\n')
    const before = stamps(this.entries) + stamps(this.pictures)
    this.entries = drawings.entries.map((entry) => ({ ...entry, name: nameOf(entry.path), folder: folderOf(entry.path) }))
    this.pictures = pictures.entries
    this.truncated = drawings.truncated
    const there = new Set(this.entries.map((entry) => entry.path))
    for (const path of this.read.keys()) if (!there.has(path)) this.read.delete(path)
    return before !== stamps(this.entries) + stamps(this.pictures)
  }

  entry(path) {
    return this.entries.find((entry) => entry.path === path) ?? null
  }

  has = (path) => this.entries.some((entry) => entry.path.toLowerCase() === path.toLowerCase())

  // one is what is known of an entry's file as it is now.
  one(entry) {
    const stamp = stampOf(entry)
    const known = this.read.get(entry.path)
    if (known?.stamp === stamp) return known
    const next = { stamp, text: null, drawing: null, facts: null, was: known?.drawing ?? null }
    this.read.delete(entry.path)
    this.read.set(entry.path, next)
    if (this.read.size > KEPT) this.read.delete(this.read.keys().next().value)
    return next
  }

  text(entry) {
    const one = this.one(entry)
    one.text ??= this.fetch(entry).catch((error) => {
      one.text = null
      throw error
    })
    return one.text
  }

  // fetch takes the file from its address, which is quicker for many than the bridge; a tool in a page that has none
  // asks the bridge.
  async fetch(entry) {
    if (entry.href && globalThis.document && /^~project/.test(entry.href)) {
      const answer = await fetch(`${entry.href}?v=${entry.modified}`)
      if (answer.ok) return answer.text()
    }
    return (await this.bridge.files.read({ folder: '.', path: entry.path })).text ?? ''
  }

  async drawing(entry) {
    const text = await this.text(entry)
    const one = this.one(entry)
    one.drawing ??= one.was?.root ? one.was.follow(text) : new Drawing(text)
    return one.drawing
  }

  // facts are what the gallery sorts, finds and marks a drawing by: {traits, problems}.
  async facts(entry) {
    const drawing = await this.drawing(entry)
    const one = this.one(entry)
    one.facts ??= { traits: traits(drawing), problems: check(drawing, { name: entry.name }).map(({ id, lamp, say, fix }) => ({ id, lamp, say, title: fix?.title })) }
    return one.facts
  }

  known = (entry) => {
    const one = this.read.get(entry.path)
    return one?.stamp === stampOf(entry) ? one.facts : null
  }

  // folders are the project's folders with drawings in them: {path, n}, the one with most first.
  get folders() {
    const count = new Map()
    for (const { folder } of this.entries) count.set(folder, (count.get(folder) ?? 0) + 1)
    return [...count].map(([path, n]) => ({ path, n })).sort((a, b) => b.n - a.n || (a.path < b.path ? -1 : 1))
  }

  // set is what the drawings of a folder share, once all of them are known; undefined until then.
  set(folder) {
    const entries = this.entries.filter((entry) => entry.folder === folder)
    const stamp = entries.map(stampOf).join('\n')
    const known = this.sets.get(folder)
    if (known?.stamp === stamp) return known.set
    const all = entries.map(this.known)
    if (all.some((facts) => !facts)) return undefined
    const set = family(all.map((facts) => facts.traits))
    this.sets.set(folder, { stamp, set })
    return set
  }

  // problems are what is wrong with a drawing, and what sets it apart from those beside it, as check says them.
  problems(entry, drawing) {
    const set = this.set(entry.folder)
    return [...check(drawing, { name: entry.name }), ...(set ? apart(traits(drawing), set) : [])]
  }

  // home is where a new drawing goes: the folder a person chose, else the one where the project keeps most of its
  // drawings.
  home(chosen = '') {
    const said = chosen.trim().replace(/^\.?\/+|\/+$/g, '')
    if (said) return said
    const [first] = this.folders
    return first && first.n >= 3 && first.path ? first.path : HOME
  }

  free = (folder, name) => free(folder, fileName(name), this.has)
}

const stampOf = (entry) => `${entry.path} ${entry.size} ${entry.modified}`
