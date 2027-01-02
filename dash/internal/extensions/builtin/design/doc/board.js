// board.js: a design board as a document: a folder of the project's design/boards with board.json, its
// frames as HTML pages, their stylesheets, the notes pinned on them and its pictures. The canvas and the
// background page (the AI's tools) both open it through here, so that what a person does and what an AI
// does is written, told and taken back in the same way.
//
// A project's design system is a board too, in a folder of its own (SYSTEM). Another board that says that it uses it
// holds that one's files beside its own, under ../../system/ (SHARED): it draws with them, and a change of one of them is
// a part of the step that makes it.
import * as css from './css.js'
import * as json from './json.js'
import { Page } from './markup.js'
import { apply } from '../~kit/css.js'
import { latin } from '../~kit/names.js'
import { Changes, merge, patch } from '../~kit/patch.js'
import { noted } from '../~kit/steps.js'
import { difference, ended, fresh, isLeft, noteOf, restOf, stepsIn, stepsKey, without, withNew, withoutStep, withStep } from './steps.js'

export const FOLDER = 'design/boards'
// SYSTEM is where a project has its design system, and what that is called among the boards: no other has a name with a /.
export const SYSTEM = 'design/system'
// SHARED is how a board says a file of it: the only way out of a board's folder.
export const SHARED = '../../system/'
export const isShared = (path) => path.startsWith(SHARED)

// The files of a board that are kept as text; the rest are its assets.
const TEXT = /^(\.\.\/\.\.\/system\/)?(board|comments|components)\.json$|\.(css|html)$/i
// What a board was once, or was made from, stands aside: nobody draws it, and it is read only when somebody asks (readAside).
export const isAside = (path) => /^(\.\.\/\.\.\/system\/)?(imported|versions)\//.test(path)
const FRAME = /^(frames|(\.\.\/\.\.\/system\/)?components)\/[A-Za-z0-9_-][^?#]*\.html$/
const PART = /^(?:\.\.\/\.\.\/system\/)?components\/([^/]+)\.html$/ // the page of a component
const JOIN = 1200 // ms: changes of the same thing within it are one step
const KEPT = 600_000 // characters of steps kept
const AT_ONCE = 12 // files read or written at once
const PAST = 60 // pages kept as they were
const PAUSE = 50 // ms between two looks at whether a hand has let go

// at is where a file of a board is, as the app takes it: a folder that Design may open, and the path in there.
export function at(name, path = '') {
  if (name === SYSTEM) return { folder: SYSTEM, path }
  if (isShared(path)) return { folder: SYSTEM, path: path.slice(SHARED.length) }
  return { folder: FOLDER, path: path ? `${name}/${path}` : name }
}

// placeOf is the path that a board, or a file of it, has in the project.
export function placeOf(name, path = '') {
  const { folder, path: inside } = at(name, path)
  return inside ? `${folder}/${inside}` : folder
}

// slug is a name for what a person calls something, in plain letters only: files, classes and ids are called so.
export const slug = (text, most = 48) =>
  latin(text)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .slice(0, most)
    .replace(/^-+|-+$/g, '')

// unique adds a number to a name until nobody has it.
export function unique(name, taken) {
  let next = name
  for (let n = 2; taken(next); n++) next = `${name}-${n}`
  return next
}

// boardsOf lists a project's boards, the one changed last first: {name, title, about, frames, modified}. One that uses the
// design system says so (uses), and when that changed (with). That one stands before them all, where the project has it, with
// system and how many components it has. None when the folder is not there yet.
export async function boardsOf({ files }) {
  const listed = async (what) => {
    try {
      return (await files.list(what)).entries
    } catch (error) {
      if (error.kind === 'unavailable') return []
      throw error
    }
  }
  const [entries, all, theirs] = await Promise.all([listed({ folder: FOLDER }), listed({ folder: FOLDER, deep: true }), listed({ folder: SYSTEM, deep: true })])
  const last = new Map(entries.filter((entry) => entry.dir).map((entry) => [entry.path, 0])) // name -> when a file of it changed
  for (const { path, dir, modified } of all) {
    const [name] = path.split('/')
    if (!dir && last.has(name)) last.set(name, Math.max(last.get(name), modified))
  }
  const its = theirs.filter(({ dir }) => !dir)
  const latest = Math.max(0, ...its.map(({ modified }) => modified))
  const read = async (name, title, modified, more = {}) => {
    try {
      const data = JSON.parse((await files.read(at(name, 'board.json'))).text)
      return { name, title: String(data.name || title), about: String(data.about ?? ''), frames: data.frames?.length ?? 0, modified, ...(data.system === true && { uses: true, with: latest }), ...more }
    } catch (error) {
      // A folder with no board.json is no board; one that does not read is shown, to be mended.
      return error.kind === 'unavailable' ? null : { name, title, about: '', frames: 0, modified, broken: error.message, ...more }
    }
  }
  const [system, ...found] = await Promise.all([
    its.some(({ path }) => path === 'board.json') ? read(SYSTEM, 'Design system', latest, { system: true, components: its.filter(({ path }) => PART.test(path)).length }) : null,
    ...[...last].map(([name, modified]) => read(name, name, modified)),
  ])
  return [system, ...found.sort((a, b) => (b?.modified ?? 0) - (a?.modified ?? 0))].filter(Boolean)
}

// What a frame's numbers may be in board.json, in px: its place on the board, and a side of its page.
const PLACE = { least: -200000, most: 200000 }
export const SIDE = { least: 16, most: 20000 }
const RANGES = { x: PLACE, y: PLACE, width: SIDE, height: SIDE }
const stamp = ({ size, modified }) => `${size} ${modified}`
const taken = (key, value) => (RANGES[key] ? Math.min(RANGES[key].most, Math.max(RANGES[key].least, Math.round(value))) : value)

// Where a file of a step is that is no text: in the board's folder, in the app's trash by the name it gave, or
// nowhere, when somebody deleted it.
const HERE = 'here'
const LOST = 'lost'

// nowhere is what fails when a board's folder is gone, or is no board any more.
const nowhere = (name) => Object.assign(new Error(`${name} has no board.json`), { kind: 'unavailable' })

// Draft is a change being made: what files will say, on top of the board as it was when the draft was begun.
export class Draft {
  constructor(board) {
    this.board = board
    this.base = new Map(board.texts)
    this.texts = new Map()
    this.pages = new Map()
    this.onto = board.onto ?? null // the page of the board that what is new comes onto (doc/leaves.js)
    this.assets = [] // the paths of pictures and fonts written along the way
    this.gone = [] // those of such files that are to go
  }

  text(path) {
    return this.texts.has(path) ? this.texts.get(path) : (this.base.get(path) ?? null)
  }

  has(path) {
    return this.text(path) !== null || this.board.assets.some((asset) => asset.path === path) || this.assets.includes(path)
  }

  page(path) {
    const text = this.text(path)
    if (text === null) return null
    const page = this.pages.get(path) ?? this.board.pageOf(path)
    return page?.text === text ? page : (page?.follow(text) ?? Page.of(text, path))
  }

  // write gives a file its whole text; null takes it away.
  write(path, text) {
    if (text !== null && /\.html$/.test(path)) this.pages.set(path, this.text(path) === null ? Page.of(text, path) : this.page(path).follow(text))
    this.texts.set(path, text)
  }

  // edit makes edits in a file (markup.js, css.js and json.js say them).
  edit(path, edits) {
    if (!edits?.length) return
    if (/\.html$/.test(path)) {
      const page = this.page(path).edit(edits)
      this.pages.set(path, page)
      this.texts.set(path, page.text)
    } else this.texts.set(path, apply(this.text(path) ?? '', edits))
  }

  // sheet is a stylesheet to change: a file, or a <style> of a page (node). edit takes edits counted in it.
  sheet(path, node = null) {
    if (!node) return { text: this.text(path) ?? '', edit: (edits) => this.edit(path, edits) }
    const page = this.page(path)
    const now = page.node(node.key) ?? node
    return { text: page.text.slice(now.open, now.close), edit: (edits) => this.edit(path, edits.map((e) => ({ ...e, start: e.start + now.open, end: e.end + now.open }))) }
  }

  get tokenSheets() {
    return tokenSheetsOf(this)
  }

  get data() {
    return stood(JSON.parse(this.text('board.json')), this)
  }

  // system says whether the board uses the design system.
  get system() {
    const text = this.texts.get('board.json')
    if (!text) return !!this.board.system
    if (this.says?.text !== text) this.says = { text, system: saysSystem(text) === true && this.board.name !== SYSTEM }
    return this.says.system
  }

  // land writes down where the components of a design system stand that has shown them by itself so far (stood).
  land() {
    const data = JSON.parse(this.text('board.json'))
    if (!isBare(data)) return
    for (const frame of stood(data, this).frames) this.edit('board.json', json.insert(this.text('board.json'), ['frames'], Infinity, frame))
  }

  // set changes a frame's fields in board.json, or the board's own (frame null).
  set(frame, fields) {
    if (frame !== null) this.land()
    for (const [key, value] of Object.entries(fields)) {
      const path = frame === null ? [] : ['frames', this.data.frames.findIndex((f) => f.id === frame)]
      this.edit('board.json', json.set(this.text('board.json'), [...path, key], frame === null ? value : taken(key, value)))
    }
  }

  addFrame(frame, index = Infinity) {
    this.land()
    const said = Object.fromEntries(Object.entries(frame).map(([key, value]) => [key, taken(key, value)]))
    this.edit('board.json', json.insert(this.text('board.json'), ['frames'], index, said))
  }

  // order puts the frames in another order: a later one lies over those before it.
  order(ids) {
    this.land()
    ids.forEach((id, i) => {
      const from = this.data.frames.findIndex((f) => f.id === id)
      if (from === i) return
      const frame = this.data.frames[from]
      this.edit('board.json', json.remove(this.text('board.json'), ['frames', from]))
      this.edit('board.json', json.insert(this.text('board.json'), ['frames'], i, frame))
    })
  }

  dropFrame(id) {
    this.land()
    const { frames, start } = this.data
    const i = frames.findIndex((f) => f.id === id)
    if (i < 0) return
    this.edit('board.json', json.remove(this.text('board.json'), ['frames', i]))
    if (start === id) this.edit('board.json', json.remove(this.text('board.json'), ['start']))
    // Another size of the same page keeps the file, and a component is there without a frame.
    const { file } = frames[i]
    if (!PART.test(file) && !frames.some((f, j) => j !== i && f.file === file)) this.write(file, null)
  }
}

export class Board {
  constructor(bridge, name) {
    this.bridge = bridge
    this.name = name
    this.texts = new Map() // path -> text, as the board has it
    this.disk = new Map() // path -> text, as the file was last seen or written
    this.seen = new Map() // path -> 'size modified' of the file as last read
    this.pages = new Map() // path -> Page
    this.past = [] // the pages before those, {path, page}, the newest last
    this.sheets = new Map() // path -> {text, items}
    this.assets = [] // {path, size, modified}
    this.aside = [] // the files that stand aside (isAside), {path, size, modified}
    this.root = '~project/' // where the project's files load from: an AI may work in another one than the page
    this.near = false // whether the board uses the design system, as its file was last read: that one's files are read then
    this.meets = false // whether they are read all the same (meetSystem)
    this.sizes = new Map() // the page of a component -> how large it is by itself, for one that has no frame yet (stood)
    this.onto = null // the id of the page that somebody is on: what is new comes there (leaves.js)
    this.spread = Promise.resolve([]) // what brings a change of the design system to the project's other boards, and tells what was lost there (spread.js)
    this.over = null // the draft being shown, such as during a drag
    this.hand = false // whether something of it is held on the canvas
    this.turns = 0 // how often a file of it came to say something else
    this.steps = { list: [], at: 0, going: [] } // steps.js
    this.changes = new Map() // path -> those that its file does not have yet
    this.last = null // the last step made here, with its changes, for the next to join
    this.busy = Promise.resolve() // what reads or writes the folder waits its turn
  }

  static async open(bridge, name) {
    const board = new Board(bridge, name)
    await board.load()
    await board.loadSteps()
    return board
  }

  // peek opens a board for a picture of its first frame: it reads that and what dresses it, and no more.
  static async peek(bridge, name) {
    const board = new Board(bridge, name)
    await board.load((path) => !path.endsWith('.html'))
    if (board.start) await board.load((path) => path === board.start.file)
    return board
  }

  queue(work) {
    const run = this.busy.then(work)
    this.busy = run.catch(() => {})
    return run
  }

  // still answers what read got of the folder at a moment when no hand was on the board. What a hand moves began
  // with the board as it was: what somebody else wrote comes in once it lets go.
  async still(read) {
    const held = () => !!this.over || this.hand
    for (;;) {
      const got = await read()
      if (!held()) return got
      while (held()) await new Promise((done) => setTimeout(done, PAUSE))
    }
  }

  // ---- what it holds

  text(path) {
    return this.over ? this.over.text(path) : (this.texts.get(path) ?? null)
  }

  pageOf(path) {
    const text = this.texts.get(path)
    if (text === undefined) return null
    const page = this.pages.get(path)
    if (page?.text === text) return page
    // A page that comes back, as by an undo, is the one it was: its elements keep their keys.
    const was = this.past.find((one) => one.path === path && one.page.text === text)
    return this.turn(path, was?.page ?? page?.follow(text) ?? Page.of(text, path))
  }

  // turn puts another page, or none, in the place of a file's.
  turn(path, page) {
    const had = this.pages.get(path)
    if (had && had !== page) this.past = [...this.past.filter((one) => one.page !== page && one.page !== had), { path, page: had }].slice(-PAST)
    if (page) this.pages.set(path, page)
    else this.pages.delete(path)
    return page
  }

  page(path) {
    return this.over ? this.over.page(path) : this.pageOf(path)
  }

  // sheet is a stylesheet read: {text, items}.
  sheet(path) {
    const text = this.text(path)
    if (text === null) return null
    if (this.sheets.get(path)?.text !== text) this.sheets.set(path, { text, items: css.parse(text).items })
    return this.sheets.get(path)
  }

  // data is board.json, problem says why some or all of it cannot be drawn.
  get data() {
    const text = this.text('board.json') ?? ''
    if (this.read?.text !== text) this.read = { text, ...readBoard(text) }
    const { data } = this.read
    if (!isBare(data)) return data
    const { stands, turns, over } = this
    if (stands?.of !== data || stands.turns !== turns || stands.over !== over || stands.sizes !== this.sizes) this.stands = { of: data, turns, over, sizes: this.sizes, data: stood(data, this) }
    return this.stands.data
  }

  get problem() {
    if (this.data && this.read.problem) return this.read.problem
    return this.system && !this.hasSystem ? `This board uses the project’s design system, which is not there: ${SYSTEM} has no board.json. It shows without it` : ''
  }

  // isBare says that this is a design system whose components have no place on the canvas yet: their frames are only shown.
  get isBare() {
    return !!this.data && isBare(this.read.data)
  }

  // isSystem says that this is the design system itself. system says that the board uses that, and hasSystem that it is there.
  get isSystem() {
    return this.name === SYSTEM
  }
  get system() {
    return !this.isSystem && this.data.system === true
  }
  get hasSystem() {
    return this.text(`${SHARED}board.json`) !== null
  }

  // place is the path that the board's folder has in the project.
  get place() {
    return placeOf(this.name)
  }

  get title() {
    return String(this.data.name || this.name)
  }

  get frames() {
    return this.data.frames
  }

  frame(id) {
    return this.frames.find((f) => f.id === id) ?? null
  }

  get start() {
    return this.frame(this.data.start) ?? this.frames[0] ?? null
  }

  get tokensPath() {
    const { tokens } = this.data
    return [tokens, 'tokens.css'].find((path) => typeof path === 'string' && this.text(path) !== null) ?? null
  }

  // tokenSheets are the stylesheets that say its tokens, the weakest first: {path, text, items, system}. The design system's
  // stands before the board's own, which may say some of them otherwise.
  get tokenSheets() {
    return tokenSheetsOf(this)
  }

  // address is where a file of the board loads from, another one each time the file changes.
  address(path) {
    const asset = this.assets.find((a) => a.path === path)
    return `${this.root}${placeOf(this.name, path).split('/').map(encodeURIComponent).join('/')}${asset ? `?v=${asset.modified}` : ''}`
  }

  // ---- the folder

  // fetch reads a file as it is now: {text, version}, a text of null where there is none.
  async fetch(path) {
    try {
      const { text = null, version } = await this.bridge.files.read(at(this.name, path))
      return { text, version }
    } catch (error) {
      if (error.kind === 'unavailable') return { text: null, version: '' }
      throw error
    }
  }

  // put writes a file, unless somebody else wrote it after its version was read: then it answers false.
  async put(path, text, version) {
    try {
      await this.bridge.files.write({ ...at(this.name, path), text, version })
      this.disk.set(path, text)
      return true
    } catch (error) {
      if (error.kind === 'changed') return false
      throw error
    }
  }

  // follow reads what changed in the folder since it was last read, and answers the paths that say something
  // else now. When the folder is gone it fails, and the board holds what it held.
  follow = () => this.queue(() => this.load())

  async load(wanted = () => true) {
    const { files, root, news } = await this.still(() => this.look(wanted))
    if (!files.some((file) => file.path === 'board.json')) throw nowhere(this.name)
    this.root = root ?? this.root
    const changed = new Set()
    const assets = files.filter((file) => !TEXT.test(file.path) && !isAside(file.path)).map(({ path, size, modified }) => ({ path, size, modified }))
    this.aside = files.filter((file) => isAside(file.path)).map(({ path, size, modified }) => ({ path, size, modified }))
    const had = new Map(this.assets.map((a) => [a.path, stamp(a)]))
    for (const a of assets) if (had.get(a.path) !== stamp(a)) changed.add(a.path)
    for (const a of this.assets) if (!assets.some((b) => b.path === a.path)) changed.add(a.path)
    this.assets = assets
    for (const { file, text } of news) {
      this.seen.set(file.path, stamp(file))
      if (this.meet(file.path, text)) changed.add(file.path)
    }
    const there = new Set(files.map((file) => file.path))
    for (const path of [...this.disk.keys()]) if (!there.has(path) && this.meet(path, null)) changed.add(path)
    return changed
  }

  // look reads the folder: its files, where the project's load from, and what is new in those wanted. With it, it reads that
  // of the design system where the board uses it. A board.json that does not read leaves that as it was.
  async look(wanted) {
    const own = await this.lookIn('', wanted)
    this.near = saysSystem(own.news.find(({ file }) => file.path === 'board.json')?.text ?? this.disk.get('board.json')) ?? this.near
    if (this.isSystem || !(this.near || this.meets)) return own
    if (this.near) this.meets = false
    const theirs = await this.lookIn(SHARED, wanted)
    return { root: own.root, files: [...own.files, ...theirs.files], news: [...own.news, ...theirs.news] }
  }

  async lookIn(before, wanted) {
    const place = at(this.name, before)
    let entries = []
    try {
      entries = (await this.bridge.files.list({ ...place, deep: true })).entries
    } catch (error) {
      if (!before || error.kind !== 'unavailable') throw error // the project has no design system
    }
    const known = entries.find((entry) => entry.href)
    const files = entries.filter((entry) => !entry.dir).map((entry) => ({ ...entry, path: `${before}${entry.path.slice(place.path ? place.path.length + 1 : 0)}` }))
    const reads = files.filter((file) => TEXT.test(file.path) && !isAside(file.path) && wanted(file.path) && this.seen.get(file.path) !== stamp(file))
    const news = await atOnce(reads, async (file) => ({ file, text: (await this.fetch(file.path)).text }))
    // Where they load from is what stands before the parts of a path: an address says each part in its own way.
    const above = known?.href.split('/').slice(0, -known.path.split('/').length).map((part) => `${part}/`).join('') ?? ''
    const root = above.endsWith(`${place.folder}/`) ? above.slice(0, -place.folder.length - 1) : null
    return { files, root, news }
  }

  // meetSystem has the board hold the files of the project's design system for some work, also where it does not use that yet:
  // the work may be a change by which it does.
  async meetSystem(work) {
    this.meets = !this.near
    if (this.meets) await this.follow()
    try {
      return await work()
    } catch (error) {
      this.meets = false
      throw error
    }
  }

  // meet brings into the board what somebody else wrote in a file, and answers whether the board says something else by
  // that. What the board changed there meanwhile stays, unless it is the same place: then theirs does.
  meet(path, there) {
    const was = this.disk.get(path) ?? null
    if (there === was) return false
    const mine = this.texts.get(path) ?? null
    const text = this.changesOf(path).onto(was, mine, there)
    if (there === null) this.disk.delete(path)
    else this.disk.set(path, there)
    if (text === mine) return false
    this.say(path, text)
    return true
  }

  // readAside answers what a file says that stands aside, null where there is none, and holds it for a draft to change. Once a
  // step is written the board lets go of it.
  readAside = (path) =>
    this.queue(async () => {
      const { text } = await this.fetch(path)
      this.meet(path, text)
      return this.texts.get(path) ?? null
    })

  // putAside writes a file that stands aside, or takes it away (null), and answers how that is put back. It is no step.
  putAside = (path, text) =>
    this.queue(async () => {
      await this.here()
      const place = at(this.name, path)
      const { trash } = text === null ? await this.bridge.files.remove(place) : await this.bridge.files.write({ ...place, text })
      await this.load()
      return trash ? () => this.queue(async () => void (await this.bridge.files.restore({ ...place, trash }), await this.load())) : null
    })

  letGo(paths) {
    for (const path of paths) if (isAside(path)) for (const has of [this.texts, this.disk, this.seen, this.changes, this.pages]) has.delete(path)
  }

  changesOf(path) {
    if (!this.changes.has(path)) this.changes.set(path, new Changes())
    return this.changes.get(path)
  }

  say(path, text, page = null) {
    this.turns++
    if (text === null) {
      this.texts.delete(path)
      this.turn(path, null)
      return
    }
    this.texts.set(path, text)
    if (page?.text === text) this.turn(path, page)
  }

  // here fails when the folder of the board is gone: part of a board is not to be written where there is none.
  async here() {
    if (this.disk.has('board.json') && (await this.fetch('board.json')).text === null) throw nowhere(this.name)
  }

  // putBack writes the board's pages, sheets and notes again after its folder went, and answers the files that it cannot
  // write, for it holds only where they were: its pictures and fonts. The design system is not the board's to bring back.
  putBack = () =>
    this.queue(async () => {
      if ((await this.fetch('board.json')).text !== null) return []
      this.disk.clear()
      this.seen.clear()
      this.changes.clear()
      this.last = null
      for (const [path, text] of [...this.texts].filter(([path]) => !isShared(path)).sort(([a], [b]) => (a === 'board.json') - (b === 'board.json'))) {
        await this.bridge.files.write({ ...at(this.name, path), text })
        this.disk.set(path, text)
      }
      const lost = this.assets.map(({ path }) => path).filter((path) => !isShared(path))
      await this.load()
      return lost.filter((path) => !this.assets.some((asset) => asset.path === path))
    })

  // write puts changes, a Map(path -> change), in their files, and answers what each of them did, for a step. Where somebody
  // else writes a file at the same moment, theirs is taken in first. What was changed on the board after them is not written
  // along with them: it has its own turn, and a page that goes in between leaves no half of it.
  async write(changes, done = []) {
    for (const { failed } of changes.values()) if (failed) throw failed
    const all = [...changes]
    // board.json has its turn by itself: a page is there before a frame has it, and goes after that.
    const i = all.findIndex(([path]) => path === 'board.json')
    const lost = []
    for (const some of i < 0 ? [all] : [all.slice(0, i), [all[i]], all.slice(i + 1)]) {
      await atOnce(some, async ([path, change]) => {
        await this.writeOne(path, change)
        this.changesOf(path).written(change)
        if (change.lost) lost.push(path)
        else done.push(difference(path, change.before, change.now))
      })
    }
    if (lost.length) throw new Error(`Somebody else changed the same place of ${lost.join(' and ')} meanwhile: what they wrote stays`)
  }

  async writeOne(path, change) {
    const waits = this.changesOf(path)
    for (let written = false; !written; ) {
      let there = await this.fetch(path)
      if (there.text !== (this.disk.get(path) ?? null)) there = await this.still(() => this.fetch(path))
      this.meet(path, there.text)
      if (!waits.list.includes(change)) return // it went there with one that was made on top of it
      let now = merge(waits.list[0].from, change.now, there.text)
      if (now === undefined) now = this.texts.get(path) ?? null
      if (now === there.text) return
      this.seen.delete(path)
      if (now === null) {
        try {
          await this.bridge.files.remove(at(this.name, path))
        } catch (error) {
          // Where somebody else was faster, it is gone as it should be.
          if (error.kind !== 'unavailable' || (await this.fetch(path)).text !== null) throw error
        }
        this.disk.delete(path)
        return
      }
      written = await this.put(path, now, there.version)
    }
  }

  // takeBack has the board say again what its files say, where they did not get what was changed. What was made on top of that
  // at the same place fails with it, for the same reason.
  takeBack(changes, error) {
    for (const [path, change] of changes) {
      const behind = this.changesOf(path)
      if (!behind.list.includes(change)) continue // the file has it
      const were = behind.list.filter(({ lost }) => !lost)
      const mine = this.texts.get(path) ?? null
      const text = behind.dropped(change, mine)
      for (const one of were) if (one.lost) one.failed = error
      if (text !== mine) this.say(path, text)
    }
  }

  // ---- changing it

  draft() {
    return new Draft(this)
  }

  // show has the board say what a draft says, without writing it; null goes back.
  show(draft) {
    this.over = draft
  }

  // change makes a change as one step, and answers the step once it is written; null when nothing changed.
  async change(title, by, work, { join = null } = {}) {
    const draft = this.draft()
    await work(draft)
    const done = this.commit(draft, { title, by, join })
    await done?.saved
    return done?.step ?? null
  }

  // commit makes a draft what the board says, at once, and has it written: {step, saved}, or null when it
  // changes nothing. What came into the board since the draft was begun stays, and fails it where that is the same
  // place. A change of the same thing (join) soon after another is one step with it. Where a file cannot be written,
  // saved fails and the board says what its files say: a change that nobody finds there later would be lost unseen.
  commit(draft, { title, by, join = null }) {
    this.over = null
    const before = new Map()
    const said = new Map()
    for (const [path, text] of draft.texts) {
      const [was, now] = [draft.base.get(path) ?? null, this.texts.get(path) ?? null]
      const next = merge(was, text, now)
      if (next === undefined) throw new Error(`${path} was changed at the same place meanwhile: what is there now stays`)
      if (next === now) continue
      before.set(path, now)
      said.set(path, next)
    }
    if (!before.size && !draft.assets.length && !draft.gone.length) return null
    const { last } = this
    const joined = join && last && last.step.join === join && last.step.by === by && Date.now() - last.step.when < JOIN && !draft.assets.length && !draft.gone.length ? last : null
    for (const [path, text] of said) this.say(path, text, text === draft.text(path) ? draft.pages.get(path) : draft.pages.get(path)?.follow(text))
    const changes = new Map([...said].map(([path, now]) => [path, { from: before.get(path), now }]))
    for (const [path, one] of joined?.changes ?? []) changes.set(path, { ...(changes.get(path) ?? { from: this.texts.get(path) ?? null, now: this.texts.get(path) ?? null }), before: one.before })
    for (const [path, one] of changes) changes.set(path, this.changesOf(path).add(one))
    const files = [...changes].map(([path, one]) => difference(path, one.before, one.now)).filter(Boolean)
    let assets = [...draft.assets.map((path) => ({ path, asset: HERE })), ...draft.gone.map((path) => ({ path, asset: HERE, gone: true }))]
    const step = { id: joined?.step.id ?? fresh(), title: joined?.step.title ?? title, by, join, when: Date.now(), files: [...files, ...assets] }
    this.last = { step, changes }
    const goes = this.assets.filter(({ path }) => draft.gone.includes(path))
    if (goes.length) this.assets = this.assets.filter((one) => !goes.includes(one))
    const saved = this.queue(async () => {
      await this.here()
      const done = []
      let [note, wrong] = [null, null]
      try {
        note = await this.begin(step, null, changes)
        await this.write(changes, done)
        for (const file of assets) if (file.gone) await this.toTrash(file)
      } catch (error) {
        wrong = error
        this.takeBack(changes, error)
        if (this.last?.step === step) this.last = null
        const stay = assets.filter(({ gone, asset }) => gone && asset === HERE)
        assets = assets.filter((file) => !stay.includes(file))
        this.assets = [...this.assets, ...goes.filter(({ path }) => stay.some((file) => file.path === path))]
      }
      step.files = [...done.filter(Boolean), ...assets]
      this.letGo(changes.keys())
      this.tellOthers(changes)
      await noted(() => this.keep(step, note), wrong)
    })
    return { step, saved }
  }

  // bring makes a draft what the board and its files say, and no step: it goes with a change that somebody made elsewhere.
  bring(draft) {
    const texts = new Map([...draft.texts].filter(([path, text]) => text !== (draft.base.get(path) ?? null)))
    return this.queue(async () => {
      if (!texts.size) return
      await this.here()
      await this.writeAll(texts)
    })
  }

  // tellOthers has the project's other boards follow what became of the design system's components and of the names of its
  // tokens (spread.js). changes is a Map(path -> {before, now}).
  tellOthers(changes) {
    const theirs = [...changes].filter(([path, { failed, lost }]) => isShared(path) !== this.isSystem && !failed && !lost)
    const parts = theirs.filter(([path]) => PART.test(path))
    const sheets = theirs.filter(([path]) => /(^|\/)tokens\.css$/.test(path))
    if (!parts.length && !sheets.length) return
    const { bridge, name } = this
    const told = parts.map(([path, { before, now }]) => [PART.exec(path)[1], { was: before, now }])
    this.goesOn(async ({ spread, spreadTokens }) => {
      for (const [, { before, now }] of sheets) await spreadTokens(bridge, name, before, now)
      return told.length ? spread(bridge, name, new Map(told)) : []
    })
  }

  // goesOn has work go on for the project's other boards, one after the other. What they do not get by it, as in a project
  // that only reads, stays as it was there.
  goesOn(work) {
    this.spread = this.spread.then(() => import('./spread.js')).then(work).then((lost) => lost ?? []).catch(() => [])
  }

  // toTrash takes a file of a step that is no text out of the folder, and fromTrash puts it back. One that
  // somebody deleted meanwhile is lost: it is gone as it should be, and does not come back.
  async toTrash(file) {
    try {
      file.asset = (await this.bridge.files.remove(at(this.name, file.path))).trash
    } catch (error) {
      if (error.kind !== 'unavailable') throw error
      file.asset = LOST
    }
  }

  async fromTrash(file) {
    if (file.asset === HERE) return
    if (file.asset === LOST) throw Object.assign(new Error(`${file.path} was deleted by somebody else`), { kind: 'unavailable' })
    const { size, modified } = await this.bridge.files.restore({ ...at(this.name, file.path), trash: file.asset })
    file.asset = HERE
    this.assets = [...this.assets, { path: file.path, size, modified }]
  }

  // ---- steps: what was done, to take it back. The extension's store keeps them, so they outlive the page.

  get stepsKey() {
    return stepsKey(this.name)
  }

  // loadSteps reads them again, after what this page is at: an answer from before that would not know of it.
  loadSteps = () => this.queue(() => this.readSteps())

  async readSteps() {
    this.steps = stepsIn((await this.bridge.store.get(this.stepsKey)).value)
  }

  // changeSteps has work answer the steps that follow those there are by now, or what of them is another: the extension's
  // other pages add to them too, in this window and in others. When one of them was faster, work is asked again about what
  // that one left.
  changeSteps(work) {
    return this.bridge.store.update(this.stepsKey, (value) => {
      const steps = stepsIn(value)
      const { list, at, going, isCut } = { ...steps, ...work(steps) }
      let from = list.length
      for (let size = 0; from > 0 && size < KEPT; from--) size += JSON.stringify(list[from - 1]).length
      const kept = { list: list.slice(from), at: Math.max(0, at - from), ...((isCut || from > 0) && { isCut: true }) }
      this.steps = { ...kept, going }
      return going.length ? this.steps : kept
    })
  }

  // begin has the steps know of one before its files are written, where they are more than one, and answers the note. Where
  // that cannot be, as on a full disk, the files have it all the same.
  async begin(step, back, changes) {
    const note = noteOf(step, back, [...changes].map(([path, { before, now }]) => ({ path, was: this.disk.get(path) ?? null, before, now })))
    if (!note) return null
    return this.changeSteps(({ going }) => ({ going: [...going, note] })).then(() => note, () => null)
  }

  // goOn does the rest of the steps that a page left which is gone, and answers those. isLater says that somebody may still
  // be at another one: that is to be looked at again a little later.
  goOn = () =>
    this.queue(async () => {
      await this.still(() => this.readSteps())
      const all = { done: [], isLater: false }
      if (!this.steps.going.length) return all
      await this.load()
      const modified = (path) => Number(this.seen.get(path)?.split(' ')[1] ?? 0)
      for (const note of this.steps.going) {
        if (!isLeft(note, modified)) {
          all.isLater = true
          continue
        }
        await this.still(async () => {})
        const rest = restOf(note, (path) => this.texts.get(path) ?? null)
        if (rest) {
          await this.writeAll(rest)
          for (const file of note.step.files) if (file.asset === HERE && !file.gone === !!note.back) await this.toTrash(file)
          all.done.push(note)
        }
        await this.changeSteps((steps) => (rest ? ended(steps, note) : without(steps, note.step.id)))
      }
      return all
    })

  // keep has a step that is done in the list, and its note is gone. Where another page has done the rest of it meanwhile, as
  // when the computer slept in between, it is there.
  keep(step, note) {
    const isIt = ({ id }) => id === step.id
    return this.changeSteps((steps) => {
      if (note && steps.list.some(isIt) && !steps.going.some((one) => isIt(one.step))) return steps
      return { ...withNew(steps, step), ...without(steps, step.id) }
    })
  }

  get undoes() {
    return this.steps.list[this.steps.at - 1] ?? null
  }

  get redoes() {
    return this.steps.list[this.steps.at] ?? null
  }

  // undo takes the last step back and redo does it again: each answers the step, or null when there is none.
  undo = () => this.queue(() => this.go(true))
  redo = () => this.queue(() => this.go(false))
  // goTo takes steps back, or does them again, until so many are done, and tells of each. A change made meanwhile comes after it.
  goTo = (n, tell) =>
    this.queue(async () => {
      while (this.steps.at !== n) {
        const back = this.steps.at > n
        const step = await this.go(back)
        if (!step) return
        tell(step, back)
      }
    })

  // stuck takes out a step that is in the way of those behind it, and says why it could not be taken.
  async stuck(step, back, why) {
    await this.changeSteps(({ list, at }) => {
      const i = list.findIndex((one) => one.id === step.id)
      return i < 0 ? { list, at } : { list: list.toSpliced(i, 1), at: i < at ? at - 1 : at }
    })
    throw new Error(`"${step.title}" cannot be ${back ? 'undone' : 'done again'}: ${why}`)
  }

  async go(back) {
    await this.still(() => this.readSteps())
    const step = back ? this.undoes : this.redoes
    if (!step) return null
    // The step may be another page's, whose files were not read here yet. It may be about the design system on a board that
    // does not use that any more.
    this.meets ||= step.files.some(({ path }) => isShared(path))
    await this.load()
    for (const { path, asset } of step.files) if (!asset && isAside(path)) this.meet(path, (await this.fetch(path)).text)
    const texts = new Map()
    for (const file of step.files) {
      if (file.asset) continue
      const now = this.texts.get(file.path) ?? null
      const [had, to] = (back ? [file.now, file.old] : [file.old, file.now]).map((text) => text ?? null)
      const said = file.hunks ? now && patch(now, file.hunks, back) : to
      if (file.hunks ? said === null : now !== had) await this.stuck(step, back, `${file.path} was changed since${file.hunks ? ' at the same place' : ''}`)
      texts.set(file.path, said)
    }
    // What the step took away comes back when it is undone, before the pages speak of it again; what it brought
    // goes once they no longer do.
    const others = step.files.filter((file) => file.asset)
    const goes = others.filter((file) => back === !file.gone)
    for (const file of others.filter((one) => !goes.includes(one))) {
      try {
        await this.fromTrash(file)
      } catch (error) {
        if (!/^(unavailable|invalid)$/.test(error.kind)) throw error
        await this.stuck(step, back, error.message)
      }
    }
    if (goes.length) this.assets = this.assets.filter(({ path }) => !goes.some((file) => file.path === path))
    // What the step changed is noted anew, with what stands around it by now.
    const next = { ...step }
    const noteAnew = (changes) => {
      const files = [...changes].map(([path, one]) => (back ? difference(path, one.now, one.before) : difference(path, one.before, one.now)))
      next.files = [...files.filter(Boolean), ...others]
    }
    try {
      const changes = await this.writeAll(texts, (changes) => {
        noteAnew(changes)
        return this.begin(next, back, changes)
      })
      noteAnew(changes)
      this.letGo(texts.keys())
      this.tellOthers(changes)
    } catch (error) {
      await this.changeSteps((steps) => without(steps, step.id)).catch(() => {})
      throw error
    }
    try {
      for (const file of goes) await this.toTrash(file)
    } finally {
      this.meets = false
      await this.changeSteps((steps) => ({ ...(back ? withoutStep(steps, next) : withStep(steps, next)), ...without(steps, step.id) }))
    }
    return next
  }

  // writeAll has the board and its files say other texts, a Map(path -> text), and answers the changes by which they do. first
  // is asked for with them before the files are written.
  async writeAll(texts, first = null) {
    const changes = new Map()
    for (const [path, now] of texts) {
      changes.set(path, this.changesOf(path).add({ from: this.texts.get(path) ?? null, now }))
      this.say(path, now)
    }
    this.last = null
    try {
      await first?.(changes)
      await this.write(changes)
    } catch (error) {
      this.takeBack(changes, error)
      throw error
    }
    return changes
  }
}

// saysSystem is whether a board.json says that the board uses the design system, null for one that does not read.
function saysSystem(text) {
  try {
    return JSON.parse(text)?.system === true
  } catch {
    return null
  }
}

// tokenSheetsOf is what a board, or a draft of one, says its tokens in (Board.tokenSheets).
function tokenSheetsOf(from) {
  const own = [from.data.tokens, 'tokens.css'].find((path) => typeof path === 'string' && from.text(path) !== null)
  return [from.system && `${SHARED}tokens.css`, own].flatMap((path) => {
    const text = path ? from.text(path) : null
    if (text === null) return []
    // A board has its sheets read already; one of a draft is read once somebody asks for what it says.
    return [{ path, text, system: isShared(path), get items() { return from.board ? css.parse(text).items : from.sheet(path).items } }]
  })
}

// isBare says that a board is a design system which has given its components no place on the canvas yet. They show all the
// same, each in a frame of its own (stood), and are written down with the first change of one (Draft.land).
const isBare = (data) => data.kind === 'system' && Array.isArray(data.frames) && !data.frames.length
const ACROSS = 1600 // px that a row of them goes before the next one begins
const APART = 120 // px between two of them
const ALONE = { width: 390, height: 240 } // one that nobody has measured

function stood(data, from) {
  if (!isBare(data)) return data
  const board = from.board ?? from
  const files = [...new Set([...board.texts.keys(), ...(from.board ? from.texts.keys() : [])])].filter((path) => PART.test(path) && from.text(path) !== null).sort()
  const frames = []
  let [x, y, high] = [0, 0, 0]
  for (const file of files) {
    const [, name] = PART.exec(file)
    const { width, height } = board.sizes.get(file) ?? ALONE
    if (x && x + width > ACROSS) [x, y, high] = [0, y + high + APART, 0]
    const id = unique(slug(`component-${name}`, 60), (one) => frames.some((frame) => frame.id === one))
    frames.push({ id, title: `Component: ${name}`.slice(0, 80), file, x, y, width, height })
    x += width + APART
    high = Math.max(high, height)
  }
  return { ...data, frames }
}

// atOnce has some work done for each of a list, a few at a time, and answers what came of them, in their order. Once one has
// failed no other is begun, and it fails when those under way are through.
async function atOnce(list, work) {
  const got = []
  const failed = []
  let next = 0
  const one = async () => {
    while (next < list.length && !failed.length) {
      const i = next++
      try {
        got[i] = await work(list[i])
      } catch (error) {
        failed.push(error)
      }
    }
  }
  await Promise.all(Array.from({ length: AT_ONCE }, one))
  if (failed.length) throw failed[0]
  return got
}

// isTorn says that git left both versions of a place in a file, for somebody to settle.
export const isTorn = (text) => /^<{7} .*\n[\s\S]*^={7}\r?$[\s\S]*^>{7} /m.test(text)

// readBoard reads board.json for the canvas: the frames that can be drawn, and what is wrong with the rest.
function readBoard(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch (error) {
    return { data: { name: '', frames: [] }, problem: isTorn(text) ? 'board.json has a merge conflict in it: once it is settled, the board shows again' : `board.json does not read: ${error.message}` }
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.frames)) return { data: { name: '', frames: [] }, problem: 'board.json has no list of frames' }
  const fine = (f) => typeof f?.id === 'string' && FRAME.test(f.file ?? '') && !f.file.replace(SHARED, '').split('/').some((part) => !part || part.startsWith('.')) && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(f[k]))
  const bad = data.frames.filter((f) => !fine(f))
  return { data: { ...data, frames: data.frames.filter(fine) }, problem: bad.length ? `board.json: the frame ${JSON.stringify(bad[0]?.id ?? bad[0])} needs an id, a file in frames/ or components/ and x, y, width and height` : '' }
}
