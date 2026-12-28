// library.js: what a project has to say: its scripts, in the folder "voice", its way to say some words, and the sounds and
// the documents that are among its files.
import { fileName as named } from '../~kit/names.js'
import { diff } from '../~kit/patch.js'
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
export const fileName = (title) => named(title, 60) || 'script'

export const free = (path, taken) => {
  const [, name, kind] = path.match(/^(.*?)(\.\w+)?$/)
  for (let n = 1; ; n++) {
    const next = `${name}${n > 1 ? `-${n}` : ''}${kind ?? ''}`
    if (!taken(next)) return next
  }
}

// listOf is what words.json holds: what is written -> how it is said. Anything else in it is somebody's still: nothing is
// written over that.
function listOf(text) {
  let list = null
  try {
    list = JSON.parse(text.trim() || '{}')
  } catch {
    // It is no list then, which is told below.
  }
  if (list && typeof list === 'object' && !Array.isArray(list)) return list
  throw Object.assign(new Error(`${FOLDER}/${WORDS} does not read as a list of words and how they are said. Put the file right, or delete it.`), { kind: 'unread' })
}

const saidIn = (list) => Object.fromEntries(Object.entries(list).filter(([word, said]) => word.trim() && typeof said === 'string' && said.trim()))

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
    this.unread = null // what is wrong with the file of those, while it does not read
    this.known = new Map() // path -> {modified, size, script}: a script is read again only when it changed
  }

  async load() {
    const [scripts, sounds, said, docs] = await Promise.all([this.list(), this.listSounds(), this.readWords(), this.reads ? this.listDocs() : []])
    Object.assign(this, { scripts, sounds, docs, ...said })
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
      return { words: saidIn(listOf((await this.bridge.files.read(inFolder(WORDS))).text)), unread: null }
    } catch (error) {
      if (error.kind === 'unavailable') return { words: {}, unread: null }
      if (error.kind === 'unread') return { words: {}, unread: error.message }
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
      let list
      // Where somebody else writes in the file at the same moment, it is done again on what they left.
      const { was, text } = await work.turn(WORDS, (there) => {
        const all = there === null ? {} : listOf(there)
        for (const [word, now] of Object.entries(changes)) {
          if (now === null) delete all[word]
          else all[word] = now
        }
        list = Object.fromEntries(Object.entries(all).sort(([a], [b]) => a.localeCompare(b)))
        return `${JSON.stringify(list, null, 2)}\n`
      })
      if (was === null) work.notes.push({ path: WORDS, made: true, trash: null })
      else if (text !== was) work.notes.push({ path: WORDS, hunks: diff(was, text) })
      Object.assign(this, { words: saidIn(list), unread: null })
    })
  }

  // make writes a new script and answers its path.
  async make(steps, script, by) {
    let path
    await steps.run({ title: `New script ${script.title}`, by }, async (work) => {
      path = await work.create(this.open(`${fileName(script.title)}.md`), write(script))
    })
    return path
  }

  // unused is a title that no script here has yet, with a number behind it where one has.
  unused(title) {
    const known = new Set(this.scripts.map((one) => one.title))
    let name = title
    for (let n = 2; known.has(name); n++) name = `${title} ${n}`
    return name
  }

  // open has a step name a file as asked (work.create, work.move), with a number behind it where a script has that name.
  open(path) {
    const known = new Set(this.scripts.map((one) => one.path.toLowerCase()))
    return (taken) => free(path, (one) => known.has(one.toLowerCase()) || taken(one))
  }

  // folders are where the project keeps its sounds, the one with the most first.
  get folders() {
    const count = new Map()
    for (const { path } of this.sounds) count.set(folderOf(path), (count.get(folderOf(path)) ?? 0) + 1)
    return [...count].sort((a, b) => b[1] - a[1]).map(([folder]) => folder)
  }
}
