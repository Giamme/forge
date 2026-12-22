// board.js: a design board as a document: a folder of the project's design/boards with board.json, its
// frames as HTML pages, their stylesheets, the notes pinned on them and its pictures. The canvas and the
// background page (the AI's tools) both open it through here, so that what a person does and what an AI
// does is written, told and taken back in the same way.
import * as css from './css.js'
import * as json from './json.js'
import { apply, Page } from './markup.js'
import { diff, patch } from './patch.js'

export const FOLDER = 'design/boards'

// The files of a board that are kept as text; the rest are its assets.
const TEXT = /^(board\.json|comments\.json|.*\.(css|html))$/i
const FRAME = /^frames\/[A-Za-z0-9_-][^?#]*\.html$/
const JOIN = 1200 // ms: changes of the same thing within it are one step
const KEPT = 600_000 // characters of steps kept

export const at = (name, path = '') => ({ folder: FOLDER, path: path ? `${name}/${path}` : name })

// slug is a file or folder name for what a person calls something.
export const slug = (text, most = 48) =>
  String(text)
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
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

// boardsOf lists a project's boards: {name, title, about, frames}. None when the folder is not there yet.
export async function boardsOf({ files }) {
  const { entries } = await files.list({ folder: FOLDER })
  const found = await Promise.all(
    entries
      .filter((entry) => entry.dir)
      .map(async ({ path: name }) => {
        try {
          const data = JSON.parse((await files.read(at(name, 'board.json'))).text)
          return { name, title: String(data.name || name), about: String(data.about ?? ''), frames: data.frames?.length ?? 0 }
        } catch (error) {
          // A folder with no board.json is no board; one that does not read is shown, to be mended.
          return error.kind === 'unavailable' ? null : { name, title: name, about: '', frames: 0, broken: error.message }
        }
      }),
  )
  return found.filter(Boolean)
}

// Draft is a change being made: what files will say, on top of the board as it is.
export class Draft {
  constructor(board) {
    this.board = board
    this.texts = new Map()
    this.pages = new Map()
    this.assets = [] // pictures written along the way: {path}
  }

  text(path) {
    return this.texts.has(path) ? this.texts.get(path) : (this.board.texts.get(path) ?? null)
  }

  has(path) {
    return this.text(path) !== null || this.board.assets.some((asset) => asset.path === path) || this.assets.some((asset) => asset.path === path)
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
      this.edit('board.json', json.set(this.text('board.json'), [...path, key], value))
    }
  }

  addFrame(frame, index = Infinity) {
    this.edit('board.json', json.insert(this.text('board.json'), ['frames'], index, frame))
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
    this.pages = new Map() // path -> Page
    this.sheets = new Map() // path -> {text, items}
    this.assets = [] // {path, size, modified}
    this.known = new Map() // path -> 'size modified' of the file as read
    this.over = null // the draft being shown, such as during a drag
    this.steps = { list: [], at: 0 }
    this.last = null // the last step, with the texts before it, for the next to join
    this.busy = Promise.resolve()
    this.waiting = 0 // writes under way
  }

  static async open(bridge, name) {
    const board = new Board(bridge, name)
    await board.load()
    await board.loadSteps()
    return board
  }

  // ---- what it holds

  get now() {
    return this.over ?? this
  }

  text(path) {
    return this.over ? this.over.text(path) : (this.texts.get(path) ?? null)
  }

  pageOf(path) {
    const text = this.texts.get(path)
    if (text === undefined) return null
    const page = this.pages.get(path)
    if (page?.text === text) return page
    const next = page ? page.follow(text) : Page.of(text)
    this.pages.set(path, next)
    return next
  }

  page(path) {
    return this.over ? this.over.page(path) : this.pageOf(path)
  }

  sheet(path) {
    const text = this.text(path)
    if (text === null) return null
    if (this.sheets.get(path)?.text !== text) this.sheets.set(path, { text, items: css.parse(text).items })
    return this.sheets.get(path)
  }

  // data is board.json; problem says why it cannot be drawn, when it cannot.
  get data() {
    const text = this.text('board.json')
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
    return typeof this.data.tokens === 'string' && this.text(this.data.tokens) !== null ? this.data.tokens : this.text('tokens.css') === null ? null : 'tokens.css'
  }

  // address is where a file of the board loads from, fresh after it changed.
  address(path) {
    const asset = this.assets.find((a) => a.path === path)
    const version = asset ? asset.modified : this.known.get(path)?.split(' ')[1]
    return `~project/${FOLDER}/${encodeURIComponent(this.name)}/${path.split('/').map(encodeURIComponent).join('/')}${version ? `?v=${version}` : ''}`
  }

  // ---- reading the folder

  // load reads what changed in the folder since the last time, and answers the paths that say something else.
  async load() {
    const { entries } = await this.bridge.files.list({ ...at(this.name), deep: true })
    const listed = entries.filter((entry) => !entry.dir).map((entry) => ({ ...entry, path: entry.path.slice(this.name.length + 1) }))
    const changed = new Set()
    const assets = listed.filter((entry) => !TEXT.test(entry.path)).map(({ path, size, modified }) => ({ path, size, modified }))
    const was = new Map(this.assets.map((a) => [a.path, a.modified]))
    for (const a of assets) if (was.get(a.path) !== a.modified) changed.add(a.path)
    for (const a of this.assets) if (!assets.some((b) => b.path === a.path)) changed.add(a.path)
    this.assets = assets
    const mine = listed.filter((entry) => TEXT.test(entry.path))
    const reads = mine.filter((entry) => this.known.get(entry.path) !== `${entry.size} ${entry.modified}`)
    for (let i = 0; i < reads.length; i += 12) {
      await Promise.all(
        reads.slice(i, i + 12).map(async (entry) => {
          const text = await this.fetch(entry.path)
          if (text === null) return
          this.known.set(entry.path, `${entry.size} ${entry.modified}`)
          if (this.texts.get(entry.path) === text) return
          this.texts.set(entry.path, text)
          changed.add(entry.path)
        }),
      )
    }
    for (const path of [...this.texts.keys()]) {
      if (mine.some((entry) => entry.path === path)) continue
      this.texts.delete(path)
      this.pages.delete(path)
      this.known.delete(path)
      changed.add(path)
    }
    if (!this.texts.has('board.json')) throw Object.assign(new Error(`${this.name} has no board.json`), { kind: 'unavailable' })
    return changed
  }

  // follow reads the folder again once nothing of the board's own is still being written.
  async follow() {
    await this.busy
    if (this.waiting) return new Set()
    return this.load()
  }

  async fetch(path) {
    try {
      return (await this.bridge.files.read(at(this.name, path))).text ?? null
    } catch (error) {
      if (error.kind === 'unavailable') return null
      throw error
    }
  }

  // ---- changing it

  draft() {
    return new Draft(this)
  }

  // show draws a draft without writing it, such as during a drag; null goes back to the board as it is.
  show(draft) {
    this.over = draft
  }

  // change makes a change and keeps it as one step: work gets a draft. Changes of the same thing in a row
  // (join) are one step. It answers the step, or null when nothing changed.
  async change(title, by, work, { join = null } = {}) {
    const draft = this.draft()
    await work(draft)
    return this.commit(draft, { title, by, join })
  }

  async commit(draft, { title, by, join = null }) {
    this.over = null
    const before = new Map()
    for (const [path, text] of draft.texts) if ((this.texts.get(path) ?? null) !== text) before.set(path, this.texts.get(path) ?? null)
    if (!before.size && !draft.assets.length) return null
    this.take(draft)
    const last = this.last
    const joins = join && last && !draft.assets.length && last.step.join === join && last.step.by === by && Date.now() - last.step.when < JOIN && this.steps.list[this.steps.at - 1]?.id === last.step.id
    if (joins) for (const [path, text] of last.before) before.set(path, text)
    const files = [...before].map(([path, old]) => difference(path, old, this.texts.get(path) ?? null)).filter(Boolean)
    const step = { id: joins ? last.step.id : `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`, title: joins ? last.step.title : title, by, join, when: Date.now(), files: [...files, ...draft.assets.map(({ path }) => ({ path, asset: 'here' }))] }
    this.last = { step, before }
    await this.write(draft, before)
    await this.keep(step, joins)
    return step
  }

  // take makes a draft what the board holds.
  take(draft) {
    for (const [path, text] of draft.texts) {
      if (text === null) {
        this.texts.delete(path)
        this.pages.delete(path)
      } else {
        this.texts.set(path, text)
        if (draft.pages.get(path)?.text === text) this.pages.set(path, draft.pages.get(path))
      }
    }
  }

  // write puts files as they were changed, one after the other. Somebody else may have written one since:
  // the change is made on what they wrote, or not at all when they wrote the same place.
  write(draft, before) {
    this.waiting++
    const work = async () => {
      const lost = []
      for (const [path, text] of draft.texts) {
        const old = before.has(path) ? before.get(path) : text
        if (old === text) continue
        const there = await this.fetch(path)
        let to = text
        // What was there before a joined step is not on the disk any more: the last writes are.
        if (there !== old && there !== text && there !== this.written?.get(path)) {
          to = there === null || old === null || text === null ? (text === null ? there : text) : patch(there, diff(old, text))
          if (to === null || (text === null && there !== null)) {
            lost.push(path)
            this.texts.set(path, there ?? '')
            continue
          }
          this.texts.set(path, to)
        }
        if (to === null) {
          if (there !== null) await this.bridge.files.remove(at(this.name, path))
        } else if (to !== there) await this.bridge.files.write({ ...at(this.name, path), text: to })
        ;(this.written ??= new Map()).set(path, to)
        this.known.delete(path)
      }
      if (lost.length) throw new Error(`${lost.join(' and ')} was changed by somebody else at the same place: this change was not written there`)
    }
    const run = this.busy.then(work)
    this.busy = run.catch(() => {}).finally(() => this.waiting--)
    return run
  }

  // ---- steps: what was done, to take it back; kept in the extension's store, so they outlive the page

  get stepsKey() {
    return { key: `steps:${this.name}`, scope: 'project' }
  }

  async loadSteps() {
    const { found, value } = await this.bridge.store.get(this.stepsKey)
    this.steps = found && Array.isArray(value?.list) ? { list: value.list, at: Math.min(value.at ?? 0, value.list.length) } : { list: [], at: 0 }
    return this.steps
  }

  async saveSteps() {
    const { list } = this.steps
    let size = 0
    let from = list.length
    while (from > 0 && size < KEPT) size += JSON.stringify(list[--from]).length
    if (from > 0) this.steps = { list: list.slice(from), at: Math.max(0, this.steps.at - from) }
    await this.bridge.store.set({ ...this.stepsKey, value: this.steps })
  }

  // keep adds a step. The other page of the extension may have added one since: it is read again first.
  async keep(step, joins) {
    await this.loadSteps()
    const list = this.steps.list.slice(0, this.steps.at)
    if (joins && list.at(-1)?.id === step.id) list[list.length - 1] = step
    else list.push(step)
    this.steps = { list, at: list.length }
    await this.saveSteps()
  }

  get undoes() {
    return this.steps.list[this.steps.at - 1] ?? null
  }

  get redoes() {
    return this.steps.list[this.steps.at] ?? null
  }

  // undo takes the last step back, redo does it again; each answers the step, or null when there is none.
  undo = () => this.go(true)
  redo = () => this.go(false)

  async go(back) {
    await this.loadSteps()
    const step = back ? this.undoes : this.redoes
    if (!step) return null
    const draft = this.draft()
    const before = new Map()
    for (const file of step.files) {
      if (file.asset) continue
      const old = this.texts.get(file.path) ?? null
      const to = file.hunks ? old !== null && patch(old, file.hunks, back) : back ? (file.old ?? null) : (file.now ?? null)
      if (file.hunks && (to === null || to === false)) throw new Error(`${file.path} was changed since at the same place: "${step.title}" cannot be ${back ? 'undone' : 'done again'}`)
      before.set(file.path, old)
      draft.write(file.path, to)
    }
    for (const file of step.files) {
      if (!file.asset) continue
      if (back) file.asset = (await this.bridge.files.remove(at(this.name, file.path))).trash
      else {
        await this.bridge.files.restore({ ...at(this.name, file.path), trash: file.asset })
        file.asset = 'here'
      }
    }
    this.take(draft)
    this.last = null
    await this.write(draft, before)
    this.steps.at += back ? -1 : 1
    await this.saveSteps()
    return step
  }
}

// difference is what a step keeps of one file.
function difference(path, old, now) {
  if (old === now) return null
  if (old === null) return { path, now }
  if (now === null) return { path, old }
  return { path, hunks: diff(old, now) }
}

// readBoard reads board.json for the canvas: the frames that can be drawn, and what is wrong with the rest.
function readBoard(text) {
  let data
  try {
    data = JSON.parse(text)
  } catch (error) {
    return { data: { name: '', frames: [] }, problem: `board.json does not read: ${error.message}` }
  }
  if (!data || typeof data !== 'object' || !Array.isArray(data.frames)) return { data: { name: '', frames: [] }, problem: 'board.json has no list of frames' }
  const fine = (f) => typeof f?.id === 'string' && FRAME.test(f.file ?? '') && !f.file.split('/').some((part) => !part || part.startsWith('.')) && ['x', 'y', 'width', 'height'].every((k) => Number.isFinite(f[k]))
  const bad = data.frames.filter((f) => !fine(f))
  return { data: { ...data, frames: data.frames.filter(fine) }, problem: bad.length ? `board.json: the frame ${JSON.stringify(bad[0]?.id ?? bad[0])} needs an id, a file in frames/ and x, y, width and height` : '' }
}
