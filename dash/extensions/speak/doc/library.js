// library.js: what a project has to say: its scripts, in the folder "voice", its way to say some words, and the sounds and
// the documents that are among its files.
import { read, write } from './script.js'

export const FOLDER = 'voice'
export const SOUNDS = ['ogg', 'wav', 'mp3', 'm4a']
export const DOCS = ['md', 'txt']
const WORDS = 'words.json'
// Texts that hardly anybody wants to listen to come last: licences, lists for programs, what tests and other people's
// code bring.
const ASIDE = /(^|\/)(tests?|__tests__|e2e|fixtures?|testdata|snapshots?|vendor|third[-_]party)\/|(^|[/_.-])(licen[cs]es?|ofl|copying|notices?|requirements|constraints|robots|cmakelists)([_.-][^/]*)?\.\w+$/i

const inFolder = (path) => ({ folder: FOLDER, path })

export const nameOf = (path) => path.split('/').at(-1).replace(/\.\w+$/, '')
export const folderOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')

// fileName is a title as a file is called: "Welcome to the shop" is welcome-to-the-shop.
export const fileName = (title) =>
  title.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().replace(/['’]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60).replace(/-+$/, '') || 'script'

export const free = (path, taken) => {
  const [, name, kind] = path.match(/^(.*?)(\.\w+)?$/)
  for (let n = 1; ; n++) {
    const next = `${name}${n > 1 ? `-${n}` : ''}${kind ?? ''}`
    if (!taken(next)) return next
  }
}

const AT_ONCE = 5000 // ms between two files that were made in one go

// latest has the newest files first. Those of a folder that were made in one go, one for each line, stay in their order.
function latest(files) {
  const groups = []
  for (const file of files.sort((a, b) => b.modified - a.modified)) {
    const before = groups.at(-1)?.at(-1)
    if (before && folderOf(before.path) === folderOf(file.path) && before.modified - file.modified < AT_ONCE) groups.at(-1).push(file)
    else groups.push([file])
  }
  return groups.flatMap((group) => group.sort((a, b) => a.name.localeCompare(b.name)))
}

export class Library {
  // docs: whether the documents are looked for, too.
  constructor(bridge, { docs = false } = {}) {
    this.bridge = bridge
    this.reads = docs
    this.scripts = [] // {path, title, script, modified}, the one changed last first
    this.sounds = [] // {path, name, size, modified, href}, too
    this.docs = [] // {path, name, size, modified}: the texts that somebody may want to listen to, which are no scripts
    this.words = {} // what is written -> how it is said
    this.known = new Map() // path -> {modified, size, script}: a script is read again only when it changed
  }

  async load() {
    const [scripts, sounds, words, docs] = await Promise.all([this.list(), this.listSounds(), this.readWords(), this.reads ? this.listDocs() : []])
    Object.assign(this, { scripts, sounds, words, docs })
  }

  async list() {
    const { entries } = await this.bridge.files.list({ folder: FOLDER, deep: true }).catch((error) => {
      if (error.kind === 'unavailable') return { entries: [] } // nobody has made one yet
      throw error
    })
    const files = entries.filter(({ dir, path }) => !dir && /\.md$/i.test(path))
    const all = await Promise.all(files.map(async ({ path, size, modified }) => {
      const before = this.known.get(path)
      const text = before?.modified === modified && before.size === size ? null : ((await this.bridge.files.read(inFolder(path)).catch(() => null))?.text ?? null)
      const script = text === null ? before?.script : read(text)
      if (!script) return null
      this.known.set(path, { modified, size, script })
      return { path, title: script.title || nameOf(path), script, modified }
    }))
    return all.filter(Boolean).sort((a, b) => b.modified - a.modified)
  }

  async listSounds() {
    const { entries } = await this.bridge.files.list({ folder: '.', kinds: SOUNDS })
    return latest(entries.map(({ path, size, modified, href }) => ({ path, name: path.split('/').at(-1), size, modified, href })))
  }

  async listDocs() {
    const { entries } = await this.bridge.files.list({ folder: '.', kinds: DOCS })
    const docs = entries.filter(({ path }) => !path.startsWith(`${FOLDER}/`))
    const last = ({ path }) => Number(ASIDE.test(path))
    return docs.map(({ path, size, modified }) => ({ path, name: path.split('/').at(-1), size, modified })).sort((a, b) => last(a) - last(b) || b.modified - a.modified || a.path.localeCompare(b.path))
  }

  async readWords() {
    try {
      const all = JSON.parse((await this.bridge.files.read(inFolder(WORDS))).text)
      return Object.fromEntries(Object.entries(all).filter(([word, said]) => word.trim() && typeof said === 'string' && said.trim()))
    } catch (error) {
      if (error.kind === 'unavailable' || error instanceof SyntaxError) return {}
      throw error
    }
  }

  // say has the project say a word its own way: said is null for the usual one. It is one step in the history of `steps`.
  async say(steps, word, said, by) {
    return this.sayAll(steps, { [word]: said }, by)
  }

  async sayAll(steps, changes, by) {
    const [[first, how], ...more] = Object.entries(changes)
    const title = more.length ? `Say ${more.length + 1} words another way` : how === null ? `Say “${first}” as it is written` : `Say “${first}” as “${how}”`
    return steps.run({ title, by }, async (work) => {
      const there = await work.read(WORDS)
      const all = there === null ? {} : JSON.parse(there || '{}')
      for (const [word, now] of Object.entries(changes)) {
        if (now === null) delete all[word]
        else all[word] = now
      }
      const sorted = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)))
      const text = `${JSON.stringify(sorted, null, 2)}\n`
      if (there === null) await work.create(WORDS, text)
      else await work.write(WORDS, text)
      this.words = sorted
    })
  }

  // make writes a new script and answers its path.
  async make(steps, script, by) {
    const taken = new Set(this.scripts.map(({ path }) => path.toLowerCase()))
    const path = free(`${fileName(script.title)}.md`, (name) => taken.has(name.toLowerCase()))
    await steps.run({ title: `New script ${script.title}`, by }, (work) => work.create(path, write(script)))
    return path
  }

  // folders are where the project keeps its sounds, the one with the most first.
  get folders() {
    const count = new Map()
    for (const { path } of this.sounds) count.set(folderOf(path), (count.get(folderOf(path)) ?? 0) + 1)
    return [...count].sort((a, b) => b[1] - a[1]).map(([folder]) => folder)
  }
}
