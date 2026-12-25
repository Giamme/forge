// library.js: a project's drawings: every .svg that git knows or would take in, in the folders the project keeps them,
// and the pictures that one could be drawn from. Texts are read once, and again when their file changes.
import { fileName as named } from '../~kit/names.js'
import { Aside } from './aside.js'
import { told } from './check.js'
import { Drawing } from './drawing.js'
import { apart, family } from './family.js'

export const PICTURES = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'avif', 'ico']
export const HOME = 'design/svg' // where drawings go in a project that has none yet
const CHOSEN = { key: 'home', scope: 'project' } // where a folder is kept that somebody chose instead
const KEPT = 1500 // drawings kept read

export const nameOf = (path) => path.slice(path.lastIndexOf('/') + 1).replace(/\.svg$/i, '')
export const folderOf = (path) => (path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : '')
export const pathOf = (folder, name) => `${folder ? `${folder}/` : ''}${name}.svg`

// fileName is a name for a file from what a person or an AI calls a drawing: arrow-left of Arrow (left) and of ArrowLeft.
export const fileName = (words, most = 60) => named(String(words).replace(/\.svg$/i, '').replace(/([\p{Ll}\p{N}])(?=\p{Lu})/gu, '$1-'), most) || 'drawing'

// FOR is the end of a name that says which ground a drawing is for, such as that of logo-on-dark, mark_light and SignWhite.
const FOR = /(?:[-_ .](?:on[-_ ])?(?:light|dark|white|black|inverse|inverted)|(?:On)?(?:Light|Dark|White|Black|Inverse|Inverted))$/
export const plainName = (name) => name.replace(FOR, '') || name

// The ways names are written: how one looks, and how a word goes on it.
const upper = (word) => word[0].toUpperCase() + word.slice(1)
const small = '[\\p{Ll}\\p{Lo}\\p{M}\\p{N}]'
const looks = (pattern) => new RegExp(`^${pattern}$`, 'u')
const SPELLINGS = [
  { is: looks(`${small}+(-${small}+)+`), after: (name, word) => `${name}-${word}` },
  { is: looks(`${small}+(_${small}+)+`), after: (name, word) => `${name}_${word}` },
  { is: looks(`(\\p{Lu}${small}*)+`), first: upper, after: (name, word) => name + upper(word) },
  { is: looks(`${small}+(\\p{Lu}${small}*)+`), after: (name, word) => name + upper(word) },
]

// spelling is how names are written in a folder, by most of those there: write(words) makes one of what a person or an
// AI says, as ArrowLeft beside ChevronDown, and after(name, word) puts a word behind one.
export function spelling(others) {
  const counts = SPELLINGS.map(({ is }) => others.filter((one) => is.test(one)).length)
  const most = Math.max(...counts)
  const { first = (word) => word, after } = SPELLINGS[most * 2 > counts.reduce((sum, n) => sum + n, 0) ? counts.indexOf(most) : 0]
  const write = (words) => {
    const [one, ...rest] = fileName(words).split('-')
    return rest.reduce(after, first(one))
  }
  return { write, after }
}

// free is a path for a name: with a number behind it if a file has that name.
export function free(folder, name, taken, { after } = SPELLINGS[0]) {
  for (let n = 1; ; n++) {
    const path = pathOf(folder, n > 1 ? after(name, `${n}`) : name)
    if (!taken(path)) return path
  }
}

// other is the ground that a drawing is not seen as well on.
export const other = (better) => (better === 'light' ? 'dark' : 'light')

export class Library {
  // aside does what takes a while: here, unless it was given another thread.
  constructor(bridge, aside = new Aside()) {
    this.bridge = bridge
    this.aside = aside
    this.entries = [] // {path, name, folder, size, modified, href}
    this.pictures = []
    this.truncated = false
    this.late = false // the project took too long to look through
    this.read = new Map() // path -> {stamp, text: Promise, drawing, facts}
    this.sets = new Map() // folder -> {stamp, set}
    this.looked = 0 // how many drawings were looked over so far
    this.chosen = null // the folder that somebody chose for new drawings
    this.asked = 0 // how often the project was listed, and the listing that is held
    this.held = 0
  }

  // load lists the project's drawings, and answers whether anything is another than before. A listing that comes after
  // one that was asked for later is out of date.
  async load() {
    const turn = ++this.asked
    const list = (kinds) => this.bridge.files.list({ folder: '.', kinds })
    const [drawings, pictures, { found, value }] = await Promise.all([list(['svg']), list(PICTURES), this.bridge.store.get(CHOSEN)])
    if (turn < this.held) return false
    this.held = turn
    this.chosen = found ? value : null
    const stamps = (entries) => entries.map(stampOf).join('\n')
    const before = stamps(this.entries) + stamps(this.pictures)
    this.entries = drawings.entries.map((entry) => ({ ...entry, name: nameOf(entry.path), folder: folderOf(entry.path) }))
    this.pictures = pictures.entries
    this.truncated = drawings.truncated
    this.late = !!(drawings.late || pictures.late)
    const there = new Set(this.entries.map((entry) => entry.path))
    for (const path of this.read.keys()) if (!there.has(path)) this.read.delete(path)
    return before !== stamps(this.entries) + stamps(this.pictures)
  }

  // missing says why these may not be all of the project's, where that is so.
  get missing() {
    if (this.late) return 'This project takes long to look through: some of its files may be missing here.'
    return this.truncated ? `The project has more drawings than can be listed: these are the first ${this.entries.length}.` : ''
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

  // facts are what the gallery sorts, finds and marks a drawing by: {traits, problems, spare}, as work.js says them.
  async facts(entry) {
    const one = this.one(entry)
    if (!one.facts) {
      one.facts = await this.aside.look(await this.text(entry), entry.name)
      this.looked++
    }
    return one.facts
  }

  known = (entry) => {
    const one = this.read.get(entry.path)
    return one?.stamp === stampOf(entry) ? one.facts : null
  }

  // survey has the facts of drawings known. One that cannot be read is known to be so.
  survey = (entries) =>
    Promise.all(entries.map((entry) => this.facts(entry).catch((error) => (this.one(entry).facts = { traits: null, problems: [{ id: 'reads', lamp: 'fail', say: `It cannot be looked over: ${error.message}`, nodes: [] }], spare: 0 }))))

  // learn has the drawings of a folder looked over that nobody has yet: then its set is known.
  learn = (folder) => this.survey(this.entries.filter((entry) => entry.folder === folder && !this.known(entry)))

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

  // usual is how a drawing of a folder is, as traits say it: as most of them are, or in a small folder as the one that
  // changed last. Nothing where none is known yet.
  usual(folder) {
    const { shared } = this.set(folder) ?? {}
    if (shared?.size) return Object.fromEntries(Object.entries(shared).map(([name, { value }]) => [name, value]))
    const drawn = (entry) => this.known(entry)?.traits && !this.known(entry).problems.some((one) => one.id === 'empty')
    const last = this.entries.filter((entry) => entry.folder === folder && drawn(entry)).sort((a, b) => b.modified - a.modified)[0]
    return last ? this.known(last).traits : {}
  }

  // palette are the colours that the drawings are painted in, for another beside them: those of its folder first, and of
  // these the ones that most of them have. {key, value, own}, own for one of the folder. It is the same list until more is
  // known.
  palette(folder) {
    const stamp = [this.held, this.looked, folder].join()
    if (this.paints?.stamp === stamp) return this.paints.list
    const all = new Map()
    for (const entry of this.entries) {
      const own = entry.folder === folder
      for (const { key, value } of this.known(entry)?.colors ?? []) {
        const one = all.get(key) ?? all.set(key, { key, value, own: false, n: 0 }).get(key)
        one.own ||= own
        one.n += own ? 1 : 0.001
      }
    }
    this.paints = { stamp, list: [...all.values()].sort((a, b) => b.n - a.n) }
    return this.paints.list
  }

  // stray says that something sets a drawing apart from the others of its folder.
  stray(entry) {
    return apart(this.known(entry)?.traits, this.set(entry.folder)).length > 0
  }

  // namesIn are the names of a folder's drawings.
  namesIn = (folder) => this.entries.filter((entry) => entry.folder === folder).map((entry) => entry.name)

  // pathFor is where a new drawing of that name goes.
  pathFor(folder, words) {
    const as = spelling(this.namesIn(folder))
    return free(folder, as.write(words), this.has, as)
  }

  // problems are what is wrong with a drawing by its facts, and what sets it apart from those beside it. How much of its
  // page it fills is for a set to say, where it has the size of one: a cross is smaller than a house. One that cannot be
  // seen on a dark ground is told so once, and not that the others take the colour of the text too. One that is lost on
  // one ground in part is told so while no other version of it stands beside it.
  problems(entry, { traits, problems, better }) {
    const set = this.set(entry.folder)
    const sized = traits && set?.shared.size?.value === traits.size
    const inked = set?.shared.paint?.value === 'currentcolor' && problems.some((one) => one.id === 'ground' && one.title)
    const whole = problems.some((one) => one.id === 'ground')
    const lost = better && !this.paired(entry) ? other(better) : null
    return [
      ...problems.filter((one) => !(sized && one.id === 'room')).map((one) => (lost && one.id === 'ground' && !one.title ? { ...one, ground: lost } : one)),
      ...apart(traits, set).filter((one) => !(inked && one.id === 'set-paint')).map(told),
      ...(lost && !whole ? [{ id: 'other-ground', lamp: 'info', say: `On a ${lost} ground part of it can hardly be seen.`, nodes: [], ground: lost }] : []),
    ]
  }

  // paired says that a drawing is one of two, for the two grounds, by its name or by that of one beside it.
  paired({ name, folder }) {
    return plainName(name) !== name || this.entries.some((entry) => entry.folder === folder && entry.name !== name && plainName(entry.name) === name)
  }

  // home is where a new drawing goes: the folder that somebody chose for them, else the one where the project keeps most
  // of its drawings.
  get home() {
    if (this.chosen !== null) return this.chosen
    const [first] = this.folders
    return first && first.n >= 3 && first.path ? first.path : HOME
  }

  // choose has new drawings go to a folder, for everybody who works on the project here; null leaves it to where most are.
  async choose(folder) {
    this.chosen = folder
    await (folder === null ? this.bridge.store.remove(CHOSEN) : this.bridge.store.set({ ...CHOSEN, value: folder }))
  }
}

const stampOf = (entry) => `${entry.path} ${entry.size} ${entry.modified}`
