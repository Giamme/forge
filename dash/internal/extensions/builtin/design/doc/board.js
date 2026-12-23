// board.js: a design board as a document: a folder of the project's design/boards with board.json, its
// frames as HTML pages, their stylesheets, the notes pinned on them and its pictures. The canvas and the
// background page (the AI's tools) both open it through here, so that what a person does and what an AI
// does is written, told and taken back in the same way.
import * as css from './css.js'
import * as json from './json.js'
import { Page } from './markup.js'
import { apply } from '../~kit/css.js'
import { diff, patch } from '../~kit/patch.js'

export const FOLDER = 'design/boards'

// The files of a board that are kept as text; the rest are its assets.
const TEXT = /^(board\.json|comments\.json|.*\.(css|html))$/i
const FRAME = /^(frames|components)\/[A-Za-z0-9_-][^?#]*\.html$/
const JOIN = 1200 // ms: changes of the same thing within it are one step
const KEPT = 600_000 // characters of steps kept
const AT_ONCE = 12 // files read at once
const PAST = 60 // pages kept as they were
const PAUSE = 50 // ms between two looks at whether a hand has let go

export const at = (name, path = '') => ({ folder: FOLDER, path: path ? `${name}/${path}` : name })

// Letters that are no plain ones with an accent, as they are written where there are only plain ones.
const LETTERS = { ß: 'ss', æ: 'ae', œ: 'oe', ø: 'o', đ: 'd', ð: 'd', þ: 'th', ł: 'l', ı: 'i' }
// latin writes a text without its accents.
export const latin = (text) =>
  String(text)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[ßæœøđðþłı]/gi, (letter) => LETTERS[letter] ?? LETTERS[letter.toLowerCase()].toUpperCase())

// slug is a file or folder name for what a person calls something.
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

// boardsOf lists a project's boards, the one changed last first: {name, title, about, frames, modified}. None
// when the folder is not there yet.
export async function boardsOf({ files }) {
  let lists
  try {
    lists = await Promise.all([files.list({ folder: FOLDER }), files.list({ folder: FOLDER, deep: true })])
  } catch (error) {
    if (error.kind === 'unavailable') return []
    throw error
  }
  const [{ entries }, all] = lists
  const last = new Map(entries.filter((entry) => entry.dir).map((entry) => [entry.path, 0])) // name -> when a file of it changed
  for (const { path, dir, modified } of all.entries) {
    const [name] = path.split('/')
    if (!dir && last.has(name)) last.set(name, Math.max(last.get(name), modified))
  }
  const found = await Promise.all(
    [...last].map(async ([name, modified]) => {
      try {
        const data = JSON.parse((await files.read(at(name, 'board.json'))).text)
        return { name, title: String(data.name || name), about: String(data.about ?? ''), frames: data.frames?.length ?? 0, modified }
      } catch (error) {
        // A folder with no board.json is no board; one that does not read is shown, to be mended.
        return error.kind === 'unavailable' ? null : { name, title: name, about: '', frames: 0, modified, broken: error.message }
      }
    }),
  )
  return found.filter(Boolean).sort((a, b) => b.modified - a.modified)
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

// Draft is a change being made: what files will say, on top of the board as it is.
export class Draft {
  constructor(board) {
    this.board = board
    this.texts = new Map()
    this.pages = new Map()
    this.assets = [] // the paths of pictures and fonts written along the way
    this.gone = [] // those of such files that are to go
  }

  text(path) {
    return this.texts.has(path) ? this.texts.get(path) : (this.board.texts.get(path) ?? null)
  }

  has(path) {
    return this.text(path) !== null || this.board.assets.some((asset) => asset.path === path) || this.assets.includes(path)
  }

  page(path) {
    const text = this.text(path)
    if (text === null) return null
    const page = this.pages.get(path) ?? this.board.pageOf(path)
    return page.text === text ? page : page.follow(text)
  }

  // write gives a file its whole text; null takes it away.
  write(path, text) {
    if (text !== null && /\.html$/.test(path)) this.pages.set(path, this.text(path) === null ? Page.of(text) : this.page(path).follow(text))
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

  get data() {
    return JSON.parse(this.text('board.json'))
  }

  // set changes a frame's fields in board.json, or the board's own (frame null).
  set(frame, fields) {
    for (const [key, value] of Object.entries(fields)) {
      const path = frame === null ? [] : ['frames', this.data.frames.findIndex((f) => f.id === frame)]
      this.edit('board.json', json.set(this.text('board.json'), [...path, key], frame === null ? value : taken(key, value)))
    }
  }

  addFrame(frame, index = Infinity) {
    const said = Object.fromEntries(Object.entries(frame).map(([key, value]) => [key, taken(key, value)]))
    this.edit('board.json', json.insert(this.text('board.json'), ['frames'], index, said))
  }

  // order puts the frames in another order: a later one lies over those before it.
  order(ids) {
    ids.forEach((id, i) => {
      const from = this.data.frames.findIndex((f) => f.id === id)
      if (from === i) return
      const frame = this.data.frames[from]
      this.edit('board.json', json.remove(this.text('board.json'), ['frames', from]))
      this.edit('board.json', json.insert(this.text('board.json'), ['frames'], i, frame))
    })
  }

  dropFrame(id) {
    const { frames, start } = this.data
    const i = frames.findIndex((f) => f.id === id)
    if (i < 0) return
    this.edit('board.json', json.remove(this.text('board.json'), ['frames', i]))
    if (start === id) this.edit('board.json', json.remove(this.text('board.json'), ['start']))
    // Another size of the same page keeps the file.
    if (!frames.some((f, j) => j !== i && f.file === frames[i].file)) this.write(frames[i].file, null)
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
    this.base = `~project/${FOLDER}/` // where its files load from: an AI may work in another project than the page
    this.over = null // the draft being shown, such as during a drag
    this.hand = false // whether something of it is held on the canvas
    this.turns = 0 // how often a file of it came to say something else
    this.steps = { list: [], at: 0 }
    this.last = null // the last step made here, with the texts before it, for the next to join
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
    return this.turn(path, was?.page ?? page?.follow(text) ?? Page.of(text))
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
    return this.read.data
  }

  get problem() {
    return this.data && this.read.problem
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

  // address is where a file of the board loads from, another one each time the file changes.
  address(path) {
    const asset = this.assets.find((a) => a.path === path)
    return `${this.base}${[this.name, ...path.split('/')].map(encodeURIComponent).join('/')}${asset ? `?v=${asset.modified}` : ''}`
  }

  // ---- the folder

  async fetch(path) {
    try {
      return (await this.bridge.files.read(at(this.name, path))).text ?? null
    } catch (error) {
      if (error.kind === 'unavailable') return null
      throw error
    }
  }

  // follow reads what changed in the folder since it was last read, and answers the paths that say something
  // else now. When the folder is gone it fails, and the board holds what it held.
  follow = () => this.queue(() => this.load())

  async load(wanted = () => true) {
    const { files, base, news } = await this.still(() => this.look(wanted))
    if (!files.some((file) => file.path === 'board.json')) throw nowhere(this.name)
    if (base) this.base = base
    const changed = new Set()
    const assets = files.filter((file) => !TEXT.test(file.path)).map(({ path, size, modified }) => ({ path, size, modified }))
    const had = new Map(this.assets.map((a) => [a.path, stamp(a)]))
    for (const a of assets) if (had.get(a.path) !== stamp(a)) changed.add(a.path)
    for (const a of this.assets) if (!assets.some((b) => b.path === a.path)) changed.add(a.path)
    this.assets = assets
    for (const { file, text } of news) {
      this.seen.set(file.path, stamp(file))
      if (this.meet(file.path, text).changed) changed.add(file.path)
    }
    const there = new Set(files.map((file) => file.path))
    for (const path of [...this.disk.keys()]) if (!there.has(path) && this.meet(path, null).changed) changed.add(path)
    return changed
  }

  // look reads the folder: its files, where they load from, and what is new in those wanted.
  async look(wanted) {
    const { entries } = await this.bridge.files.list({ ...at(this.name), deep: true })
    const known = entries.find((entry) => entry.href?.endsWith(`/${entry.path}`))
    const files = entries.filter((entry) => !entry.dir).map((entry) => ({ ...entry, path: entry.path.slice(this.name.length + 1) }))
    const reads = files.filter((file) => TEXT.test(file.path) && wanted(file.path) && this.seen.get(file.path) !== stamp(file))
    const news = []
    for (let i = 0; i < reads.length; i += AT_ONCE) news.push(...(await Promise.all(reads.slice(i, i + AT_ONCE).map(async (file) => ({ file, text: await this.fetch(file.path) })))))
    return { files, base: known?.href.slice(0, -known.path.length), news }
  }

  // meet brings into the board what somebody else wrote in a file. What the board changed there meanwhile
  // stays, unless it is the same place: then theirs does, and clash says so.
  meet(path, there) {
    const was = this.disk.get(path) ?? null
    const mine = this.texts.get(path) ?? null
    if (there === was) return { changed: false, clash: false }
    if (there === null) this.disk.delete(path)
    else this.disk.set(path, there)
    if (there === mine) return { changed: false, clash: false }
    const both = mine === was ? there : mine !== null && was !== null && there !== null ? patch(mine, diff(was, there)) : null
    const clash = both === null && mine !== was
    this.say(path, clash ? there : both)
    return { changed: true, clash }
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
    if (this.disk.has('board.json') && (await this.fetch('board.json')) === null) throw nowhere(this.name)
  }

  // putBack writes the board's pages, sheets and notes again after its folder went, and answers the files that it cannot
  // write, for it holds only where they were: its pictures and fonts.
  putBack = () =>
    this.queue(async () => {
      if ((await this.fetch('board.json')) !== null) return []
      this.disk.clear()
      this.seen.clear()
      for (const [path, text] of [...this.texts].sort(([a], [b]) => (a === 'board.json') - (b === 'board.json'))) {
        await this.bridge.files.write({ ...at(this.name, path), text })
        this.disk.set(path, text)
      }
      const lost = this.assets.map(({ path }) => path)
      await this.load()
      return lost.filter((path) => !this.assets.some((asset) => asset.path === path))
    })

  // write puts files as the board has them.
  async write(paths) {
    const clashes = []
    for (const path of paths) {
      let there = await this.fetch(path)
      if (there !== (this.disk.get(path) ?? null)) there = await this.still(() => this.fetch(path))
      if (this.meet(path, there).clash) clashes.push(path)
      const now = this.texts.get(path) ?? null
      if (now === there) continue
      this.seen.delete(path)
      if (now === null) {
        await this.bridge.files.remove(at(this.name, path))
        this.disk.delete(path)
      } else {
        await this.bridge.files.write({ ...at(this.name, path), text: now })
        this.disk.set(path, now)
      }
    }
    if (clashes.length) throw new Error(`Somebody else changed the same place of ${clashes.join(' and ')} meanwhile: what they wrote stays`)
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
  // changes nothing. A change of the same thing (join) soon after another is one step with it.
  commit(draft, { title, by, join = null }) {
    this.over = null
    const before = new Map()
    for (const [path, text] of draft.texts) if ((this.texts.get(path) ?? null) !== text) before.set(path, this.texts.get(path) ?? null)
    if (!before.size && !draft.assets.length && !draft.gone.length) return null
    const { last } = this
    const joined = join && last && last.step.join === join && last.step.by === by && Date.now() - last.step.when < JOIN && !draft.assets.length && !draft.gone.length ? last : null
    for (const path of before.keys()) this.say(path, draft.text(path), draft.pages.get(path))
    const written = [...before.keys()]
    if (joined) for (const [path, text] of joined.before) before.set(path, text)
    const files = [...before].map(([path, old]) => difference(path, old, this.texts.get(path) ?? null)).filter(Boolean)
    const assets = [...draft.assets.map((path) => ({ path, asset: HERE })), ...draft.gone.map((path) => ({ path, asset: HERE, gone: true }))]
    const step = { id: joined?.step.id ?? fresh(), title: joined?.step.title ?? title, by, join, when: Date.now(), files: [...files, ...assets] }
    this.last = { step, before }
    if (draft.gone.length) this.assets = this.assets.filter(({ path }) => !draft.gone.includes(path))
    const saved = this.queue(async () => {
      await this.here()
      try {
        await this.write(written)
        for (const file of assets) if (file.gone) await this.toTrash(file)
      } finally {
        await this.keep(step)
      }
    })
    return { step, saved }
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

  async loadSteps() {
    const { found, value } = await this.bridge.store.get(this.stepsKey)
    const list = found && Array.isArray(value?.list) ? value.list : []
    this.steps = { list, at: Math.min(value?.at ?? list.length, list.length) }
  }

  async saveSteps() {
    const { list } = this.steps
    let from = list.length
    for (let size = 0; from > 0 && size < KEPT; from--) size += JSON.stringify(list[from - 1]).length
    if (from > 0) this.steps = { list: list.slice(from), at: Math.max(0, this.steps.at - from) }
    await this.bridge.store.set({ ...this.stepsKey, value: this.steps })
  }

  // keep adds a step after the last one done; what was undone is gone with it. The extension's other page
  // may have added one since.
  async keep(step) {
    await this.loadSteps()
    const list = this.steps.list.slice(0, this.steps.at)
    if (list.at(-1)?.id === step.id) list.pop()
    if (step.files.length) list.push(step)
    this.steps = { list, at: list.length }
    await this.saveSteps()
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

  // stuck takes out a step that is in the way of those behind it, and says why it could not be taken.
  async stuck(step, back, why) {
    const i = this.steps.list.indexOf(step)
    this.steps = { list: this.steps.list.toSpliced(i, 1), at: back ? i : this.steps.at }
    await this.saveSteps()
    throw new Error(`"${step.title}" cannot be ${back ? 'undone' : 'done again'}: ${why}`)
  }

  async go(back) {
    await this.still(() => this.loadSteps())
    const step = back ? this.undoes : this.redoes
    if (!step) return null
    await this.here()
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
    for (const [path, text] of texts) this.say(path, text)
    if (goes.length) this.assets = this.assets.filter(({ path }) => !goes.some((file) => file.path === path))
    this.last = null
    await this.write(texts.keys())
    this.steps.at += back ? -1 : 1
    try {
      for (const file of goes) await this.toTrash(file)
    } finally {
      await this.saveSteps()
    }
    return step
  }
}

// stepsKey is where the store keeps the steps of a board.
export const stepsKey = (name) => ({ key: `steps:${name}`, scope: 'project' })

const fresh = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

// difference is what a step keeps of one file.
function difference(path, old, now) {
  if (old === now) return null
  if (old === null) return { path, now }
  if (now === null) return { path, old }
  return { path, hunks: diff(old, now) }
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
  const fine = (f) => typeof f?.id === 'string' && FRAME.test(f.file ?? '') && !f.file.split('/').some((part) => !part || part.startsWith('.')) && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(f[k]))
  const bad = data.frames.filter((f) => !fine(f))
  return { data: { ...data, frames: data.frames.filter(fine) }, problem: bad.length ? `board.json: the frame ${JSON.stringify(bad[0]?.id ?? bad[0])} needs an id, a file in frames/ and x, y, width and height` : '' }
}
