// studio.js: what the parts of the page share: the board that is open, what is picked on it, the tool in
// hand, and the changes a person makes. canvas.js, layers.js, inspector.js and the rest draw it.
import { Board, boardsOf } from '../doc/board.js'
import { hold } from '../doc/box.js'
import { lostIn, nameIn, refreshAll } from '../doc/components.js'
import { classFor, inOrder, nameOf, refOf } from '../doc/edit.js'
import { rootOf } from '../doc/home.js'
import { elements, inside, isText, texts, wordsOf } from '../doc/markup.js'
import { framesIn, on, pageOf, sectionsOf } from '../doc/leaves.js'
import { reachOf, saysReach } from '../doc/reach.js'
import { hides, ofPart, saidOf, setState, setStyle } from '../doc/style.js'
import { tokensOf } from '../doc/tokens.js'
import { hasGuise } from '../doc/variants.js'
import { boardAt } from '../doc/versions.js'
import { wear } from '../doc/wearing.js'
import { ofAll, sweep } from '../doc/within.js'
import { Elsewhere } from './elsewhere.js'
import { keepUp, keepWhole, sizeParts } from './framing.js'
import { sayAway, sayLost } from './lost.js'
import { soon } from './soon.js'
import { Users } from './users.js'

const AWAY = 900 // ms a board's folder may be away while git writes it anew
const LONG = 300 // ms that a change may be on its way to its files before the page says that it is not saved
const LOOKS = 2500 // ms until the page looks again at a step that somebody may still be at

export const sameItem = (a, b) => a?.frame === b?.frame && a?.key === b?.key && a?.section === b?.section

export class Studio {
  constructor(bridge, { readOnly = false, draw = () => {} } = {}) {
    this.bridge = bridge
    this.readOnly = readOnly
    this.project = undefined
    this.boards = null // the project's boards, once they were read
    this.parts = new Set() // what is to be drawn: 'canvas' for what lies over it, 'all' for everything
    this.paint = draw
    this.frame = 0
    this.tellPicked = soon(() => this.sayPicked(), 200)
    this.scheme = 'light'
    this.rulers = false // whether the rulers and the frames' guides show
    this.grids = true // whether the columns show, of the frames that have some
    this.follows = true // whether the view goes along with what an AI does
    this.tab = 'layers'
    this.canvas = null // set by the page
    this.elsewhere = new Elsewhere(this) // who else opens a picture of the board
    this.users = new Users(this) // the other boards that use the design system
    this.went = 0 // how often the page has gone somewhere: what comes late leaves a person where they went since
    this.brought = 0 // how often tokens came from the project: where they are from is read again then
    this.whole = false // whether what is done now is for every size of a page (throughout)
    this.opening = false // whether one of the boards is about to open: the list of them waits
    this.lost = null // the board whose folder went while it was open: {board, went}
    this.onback = () => {} // set by the page: opens it again when it comes back
    this.ongo = () => {} // set by the page: opens a board at a place, (name, {frame, element, file})
    this.onbook = () => {} // set by the page: opens all that a board has as a page (book.js), at a part of it, (name, at)
    this.onuncover = () => {} // set by the page: takes away what lies over the canvas
    this.covered = false // whether something lies over it, as the page of a design system does (book.js)
    this.alone = null // the board that the page is open for alone (tab.js); null in the page that has them all
    this.last = true // whether this is the page of Design that the person came to last
    this.unsaved = new Set() // the changes that have been on their way to their files for a while (sends)
    this.goOnSoon = soon(() => this.attempt(() => this.goOn()), LOOKS)
    this.clear()
  }

  // project is {id, name, root}, or null when none is picked; undefined until the app said. own is the bridge to its files
  // and to what is kept with it: what is still on its way when another one is picked goes there.
  get project() {
    return this.about
  }
  set project(project) {
    this.about = project
    this.own = this.bridge.for(project)
  }

  // readOnly says that nothing can be changed: the app only reads, or an earlier version of the board shows.
  get readOnly() {
    return this.reads || !!this.past
  }
  set readOnly(on) {
    this.reads = on
  }

  clear() {
    this.board = null
    this.past = null // the earlier version that shows in the place of the board: {version, now, board} (lookAt)
    this.leaf = null // the page of the board that was gone to last (doc/leaves.js)
    this.places = new Map() // a page -> where the view was on it
    this.picked = [] // {frame, key}; key is null for the frame itself. A section is {frame: null, key: null, section}
    this.over = null // what the pointer is on, on the canvas or in a list
    this.tool = 'move'
    this.modes = {} // the modes of the tokens that the whole canvas is switched to for a look: {group: name}
    this.state = null // 'hover' and the like, when a person styles an element in it
    this.celled = null // the grid whose cells and lines show on the canvas, to edit (cells.js)
    this.part = null // '::before' or '::after', when a person styles that part of an element
    this.target = null // the rule a style goes to: {selector, path}, or null for the element's own
    this.guise = null // the variant that a component's own page is seen as, and changed for: {name, attributes, words}
    this.came = null // where somebody was who went from a copy to its component: {board, name, item, place} (copies.js)
    this.wide = null // the frame for one width whose changes hold at every size: {frame, made}, made for what came there just now
    this.reached = null // how far changes go on the frames: {turns, over, frames: Map}, until the board says something else
    this.held = null // what is picked as the board had it before a control began to move (ready), and at which turn of it
    this.editing = null // the words being edited (words.js)
    this.gesture = null // what a drag shows: guides, a line, a box
    this.twin = null // the copies made last, and what they are copies of: {file, keys, made}
    this.marks = [] // what an AI just changed: {id, frame, key, by}
    this.links = false // whether the links between frames are drawn
    this.looks = new Map() // a step's id -> what was picked before it, and after
    this.chose = 0 // how often something was picked: an undo that is slow to end leaves alone what was since
  }

  // draw has the page drawn again before the next picture.
  draw(part = 'all') {
    this.parts.add(part)
    this.frame ||= requestAnimationFrame(() => this.now())
  }

  now() {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    const { parts } = this
    this.parts = new Set()
    this.paint(parts.has('all') ? 'all' : 'canvas')
  }

  // ---- the board

  async list() {
    const { project, lost } = this
    const boards = await boardsOf(this.own)
    if (project?.id === this.project?.id) this.boards = boards // else another project was picked meanwhile
    // The board that went is there again: the person goes on where they were, unless they went somewhere else.
    if (lost && lost === this.lost && boards.some((one) => one.name === lost.board.name && !one.broken)) {
      this.lost = null
      if (lost.went === this.went) this.onback(lost.board.name)
    }
    this.draw()
    return boards
  }

  // open shows a board, unless the person went somewhere else before it was read: then it answers null.
  async open(name) {
    const went = ++this.went
    const board = await Board.open(this.own, name)
    if (went !== this.went) return null
    if (!this.covered) sizeParts(this, board)
    this.clear()
    this.board = board
    this.lost = null
    for (const { path } of board.assets) this.elsewhere.of(path) // a menu cannot wait for the answer
    this.draw()
    this.sayPicked()
    this.attempt(() => this.goOn())
    return board
  }

  // goOn does the rest of what a page had begun that is gone (doc/steps.js), and says so. While somebody may still be at it,
  // it looks again a little later.
  async goOn() {
    const { board } = this
    if (!board?.steps.going.length || this.readOnly) return
    const { done, isLater } = await this.sends(board.goOn())
    if (board !== this.board) return
    if (isLater) this.goOnSoon()
    this.held = null
    this.keep()
    this.draw()
    for (const { step, back } of done) {
      const is = back === null ? 'is in all its files now' : `is ${back ? 'undone' : 'done again'} in all its files now`
      this.bridge.ui.toast({ title: `"${step.title}" ${is}`, description: 'It was cut short when its page closed.' }).catch(() => {})
    }
  }

  // close goes back to the project's boards.
  close() {
    this.went++
    this.lost = null
    this.board?.show(null)
    this.clear()
    this.draw()
    this.sayPicked()
  }

  // lookAt has the canvas show the board as a version had it (doc/versions.js), to look at; null goes back to how it is now.
  lookAt(version) {
    const now = this.past?.now ?? this.board
    this.editing?.end(false)
    this.pick([])
    this.over = this.guise = this.held = null
    this.tool = 'move'
    this.past = version && { version, now, board: this.boardOf(now, version) }
    this.board = this.past?.board ?? now
    this.draw()
  }
  boardOf = boardAt

  // follow takes in what somebody else wrote in the board's folder.
  async follow() {
    const { past } = this
    if (past) {
      try {
        const changed = await past.now.follow()
        Object.assign(past.board, { assets: past.now.assets, aside: past.now.aside })
        this.draw()
        return changed
      } catch (error) {
        if (error.kind !== 'unavailable') throw error
        this.lookAt(null) // its folder is gone, and that is looked at below
      }
    }
    const { board } = this
    let changed
    try {
      changed = await board?.follow()
    } catch (error) {
      if (error.kind !== 'unavailable') throw error
      changed = await this.miss(board)
    }
    if (changed?.size && board === this.board) {
      if (!this.covered) sizeParts(this, board, changed)
      this.held = null
      this.keep()
      this.draw()
    }
    return changed
  }

  // miss looks once more for the folder of a board that is not there: git takes files away and writes them anew when another
  // branch is checked out. A board that stays away is closed. lost keeps it as it was, to be put back.
  async miss(board) {
    await new Promise((done) => setTimeout(done, AWAY))
    try {
      return await board.follow()
    } catch (error) {
      if (error.kind !== 'unavailable') throw error
      if (board === this.board) {
        this.close()
        this.lost = { board, went: this.went }
        this.alone?.lost()
        await this.list()
      }
      return null
    }
  }

  get tokens() {
    return this.board ? tokensOf(this.board) : { path: null, list: [], dark: null, groups: [], sheets: [] }
  }

  // look is what the whole canvas is seen in: the light or the dark, and the modes of the tokens that it is switched to.
  get look() {
    return { scheme: this.scheme, modes: this.modes }
  }
  // setLook switches it to a mode of a group, or, with null, back to what each frame says.
  setLook(group, name) {
    const { [group]: _, ...rest } = this.modes
    this.modes = name === null ? rest : { ...rest, [group]: name }
    this.held = null
    this.draw()
  }

  // page is the page of the board that shows, by its id: null on a board of one. placed are the frames on it, and areas its
  // sections.
  get page() {
    return this.board && pageOf(this.board, { page: this.leaf })
  }
  get placed() {
    return this.lying()[0]
  }
  get areas() {
    return this.lying()[1]
  }
  lying() {
    const { board, page } = this
    if (!board) return [[], []]
    const { data } = board
    if (this.laid?.data !== data || this.laid.page !== page) this.laid = { data, page, all: [on(board, board.frames, page), on(board, sectionsOf(board), page)] }
    return this.laid.all
  }

  // toPage goes to another page of the board, where the view was on it, and answers whether it did. What is new comes there.
  // lets has it let go of what is picked.
  toPage(id, { back = true, lets = true } = {}) {
    const { board, page, canvas, places } = this
    if (!board || id === page || pageOf(board, { page: id }) !== id) return false
    if (canvas.stage) places.set(page, canvas.stage.place)
    this.leaf = id
    board.onto = id
    this.over = null
    if (lets && this.picked.length) this.pick([])
    if (back) canvas.back(places.get(id))
    this.draw()
    return true
  }
  pageOfItem = ({ frame, section }) => pageOf(this.board, (section ? sectionsOf(this.board).find((one) => one.id === section) : this.board.frame(frame)) ?? {})

  // ---- what is picked

  // items are the elements picked: {frame, key, view, page, node, file}; frames, the frames.
  get items() {
    return this.itemsOf(this.picked)
  }

  itemsOf(picked) {
    const list = []
    for (const { frame: id, key } of picked) {
      const frame = key && this.board?.frame(id)
      const page = frame && this.board.page(frame.file)
      const node = page?.node(key)
      if (node) list.push({ frame, key, node, page, file: frame.file, view: this.canvas.viewOf(id) })
    }
    return list
  }

  get frames() {
    return this.picked.filter((item) => !item.key).map((item) => this.board?.frame(item.frame)).filter(Boolean)
  }

  // sections are the sections picked. standing are the frames that go where those and the frames picked do.
  get sections() {
    return this.picked.filter((item) => item.section).map((item) => this.areas.find((one) => one.id === item.section)).filter(Boolean)
  }
  get standing() {
    const inside = this.sections.flatMap((one) => framesIn(this.board, one))
    return [...inside, ...this.frames.filter((frame) => !inside.some((one) => one.id === frame.id))]
  }

  // styled are the elements a style is for: those picked, or the page of the only frame that is. The frame of a component
  // stands for the component.
  get styled() {
    const { items, frames } = this
    if (items.length || frames.length !== 1) return items
    const [frame] = frames
    const page = this.board.page(frame.file)
    const node = page && ((nameIn(frame.file) && rootOf(page)) || page.body)
    return page ? [{ frame, key: node.key, node, page, file: frame.file, view: this.canvas.viewOf(frame.id) }] : []
  }

  // ready are those, each with what a change of it starts from (held): its rules, its style and its box as the
  // board has them. It is read once for all that a control shows while it moves.
  get ready() {
    const { turns } = this.board
    if (this.held?.turns !== turns) this.held = { turns, items: this.parted(this.styled).map((item) => ({ ...item, held: this.hold(item) })) }
    return this.held.items
  }

  // parted are elements as their style is changed: where a person picked a part of them, ::before, their views are about that.
  parted = (items) => (this.part ? items.map((item) => ({ ...item, view: ofPart(item.view, [item.key], this.part) })) : items)

  // one is the only element picked; null when there is none, or more.
  get one() {
    return this.picked.length === 1 ? (this.items[0] ?? null) : null
  }

  isPicked = (item) => this.picked.some((p) => sameItem(p, item))

  // pick picks these and nothing else; show brings the first into view. A page is picked as its frame.
  pick(list, { show = false } = {}) {
    const all = list.filter(Boolean).map(({ frame, key = null, section }) => (section ? { frame: null, key: null, section } : { frame, key: this.isGround(frame, key) ? null : key }))
    const unique = all.filter((item, i) => all.findIndex((other) => sameItem(other, item)) === i)
    if (unique.length !== this.picked.length || unique.some((item, i) => !sameItem(item, this.picked[i]))) {
      if (this.state) this.setState(null)
      this.part = null
      this.target = null
      if (this.guise && !unique.some((item) => this.guiseOf(this.board.frame(item.frame)?.file))) this.guise = null
      if (this.wide && (this.wide.made || unique.some((item) => item.frame !== this.wide.frame))) this.wide = null
    }
    this.held = null
    this.chose++
    this.picked = unique
    if (unique.length) this.toPage(this.pageOfItem(unique[0]), { lets: false })
    if (show) this.reveal(this.picked[0])
    this.draw()
    this.tellPicked()
  }

  // reveal takes away what lies over the canvas, and brings a thing on it into view.
  reveal(item = null) {
    this.onuncover()
    if (item) this.canvas.show(item)
  }

  // toggle adds to what is picked, or takes away from it.
  toggle(item) {
    if (this.isPicked(item)) return this.pick(this.picked.filter((p) => !sameItem(p, item)))
    // An element is not picked together with what it stands in.
    const page = item.key && this.board.page(this.board.frame(item.frame).file)
    const apart = (p) => {
      if (!page || !p.key || p.frame !== item.frame) return !!p.key === !!item.key
      const [a, b] = [page.node(p.key), page.node(item.key)]
      return a && !inside(a, b) && !inside(b, a)
    }
    this.pick([...this.picked.filter(apart), item])
  }

  isGround(id, key) {
    const page = key && this.board?.page(this.board.frame(id)?.file)
    return !!page && inside(page.body, page.node(key))
  }

  isThere = ({ frame, key, section }) => {
    if (section) return !!this.board && sectionsOf(this.board).some((one) => one.id === section)
    const now = this.board?.frame(frame)
    return !!now && (!key || !!this.board.page(now.file)?.node(key))
  }

  // keep lets go of what is no longer there.
  keep() {
    if (this.guise && !hasGuise(this.board, this.guise)) this.guise = null
    if (this.editing && !this.isThere(this.editing)) this.editing.end(false)
    if (!this.picked.every(this.isThere)) this.pick(this.picked.filter(this.isThere))
    if (this.over && !this.isThere(this.over)) this.over = null
    if (this.board) this.board.onto = this.page
  }

  // sayPicked writes down which board is open and what is picked on it, for the AI's tools to work on. Another board is
  // said at once, or an AI that asks in the same moment hears of the one before; picks wait a little. Of several pages the one
  // that they came to last says it, and none that is about to open a board says that there is none.
  sayPicked() {
    const { board, own, project } = this
    if (!project || !this.last || this.past || (!board && this.opening)) return
    const value = board && { board: board.name, items: this.words() }
    const said = `${project.id} ${JSON.stringify(value)}`
    if (said === this.told) return
    this.told = said
    const at = { key: 'picked', scope: 'project' }
    const saved = value ? own.store.set({ ...at, value }) : own.store.remove(at)
    saved.catch(() => {}) // the panel is closing
  }

  // here is told that the person came to this page, or that they went to another one of Design's, which says from then on what
  // is before them.
  here(last) {
    this.last = last
    if (!last) return
    this.told = null
    this.sayPicked()
  }

  // words are what is picked as an AI reads it: the frame, a selector and a name of each, and the variant that a component's
  // page is seen as.
  words() {
    const as = ({ file }) => {
      const guise = this.guiseOf(file)
      return guise && { variant: { attributes: guise.attributes, words: guise.words } }
    }
    return [
      ...this.standing.map((frame) => ({ frame: frame.id, title: frame.title ?? frame.id, ...as(frame) })),
      ...this.items.slice(0, 40).map(({ frame, page, node }) => ({ frame: frame.id, element: refOf(page, node), name: nameOf(page, node), ...as(frame) })),
    ]
  }

  // ---- changes

  // act makes a change of the board as one step: work gets a draft, and what it answers can be picked. The step says for which
  // sizes of a page it holds, unless its title does: isSized.
  act(title, work, { join = null, pick = null, isSized = false } = {}) {
    if (this.readOnly) throw new Error('The app runs read-only: nothing can be changed')
    const { board } = this
    const draft = board.draft()
    const got = work(draft)
    return this.commit(draft, title, { join, picks: pick?.(got), isSized })
  }

  // commit writes a draft that was made along the way, such as by a drag.
  commit(draft, title, { join = null, picks = null, isSized = false } = {}) {
    const { board, looks } = this
    const before = this.picked
    const made = picks?.find(({ frame }) => !board.frame(frame))
    this.held = null
    refreshAll(draft)
    sweep(draft)
    keepUp(this, draft)
    keepWhole(this, draft)
    const { spread } = board
    const done = board.commit(draft, { title: draft.reach && !isSized ? `${title}, ${saysReach(draft.reach).toLowerCase()}` : title, by: 'You', join })
    if (picks) this.pick(picks)
    this.keep()
    if (done) looks.set(done.step.id, { before: looks.get(done.step.id)?.before ?? before, after: this.picked })
    this.draw()
    if (made) this.canvas.show({ frame: made.frame, key: null }, { fresh: true })
    if (done) {
      sayLost(this, lostIn(draft))
      this.sends(done.saved)
        .then(
          () => {
            this.draw()
            return board.spread === spread ? [] : board.spread
          },
          (error) => {
            this.keep() // what the change brought is gone again
            this.fail(error)
          },
        )
        .then((told) => sayAway(this, told))
    }
    return done
  }

  // sends has the page say that it is not saved yet while a change takes long to be written, such as one of a component with
  // many copies: the app asks then before its window closes.
  async sends(saved) {
    const timer = setTimeout(() => {
      this.unsaved.add(saved)
      this.draw()
    }, LONG)
    try {
      return await saved
    } finally {
      clearTimeout(timer)
      if (this.unsaved.delete(saved)) this.draw()
    }
  }

  // show has the board look as a draft says, the copies of its components with it; null goes back.
  show(draft) {
    if (draft) {
      refreshAll(draft)
      keepUp(this, draft, ({ id }) => this.picked.some(({ frame }) => frame === id))
    }
    this.board.show(draft)
  }

  // preview shows a change without making it: null goes back to the board as it is.
  preview(work) {
    const draft = work && this.board.draft()
    work?.(draft)
    this.show(draft)
    this.draw()
  }

  // attempt runs what a person asked for, and says what went wrong.
  async attempt(work) {
    try {
      return await work()
    } catch (error) {
      this.fail(error)
      return undefined
    }
  }

  // fail says what went wrong. The board shows what it holds, and nothing of a change that was half made.
  fail(error) {
    this.board?.show(null)
    this.draw()
    if (error.kind === 'cancelled') return
    this.bridge.ui.toast({ title: error.message, lamp: 'red' }).catch(() => {})
  }

  async undo(back = true) {
    const { board, chose } = this
    this.held = null
    const step = await this.sends(back ? board.undo() : board.redo())
    this.showStep(board, step, back, chose)
    return step
  }
  // showStep shows what a step has left that was taken back, or done again, with what was picked then: unless somebody has
  // picked something else since, which chose counts.
  showStep(board, step, back, chose) {
    const look = this.looks.get(step?.id)
    if (look && board === this.board && chose === this.chose) {
      this.pick((back ? look.before : look.after).filter(this.isThere))
      this.chose = chose
    }
    this.keep()
    this.draw()
  }

  // goTo takes steps back, or does them again, until so many are done.
  goTo(n) {
    const { board, chose } = this
    this.held = null
    return this.sends(board.goTo(n, (step, back) => this.showStep(board, step, back, chose)))
  }

  // ---- style

  // setState shows what is picked as it is under the pointer and the like: its style is then changed for that.
  setState(state) {
    for (const { view, key } of this.items) view.pretend(key, state)
    this.state = state
    this.held = null
    this.draw()
  }

  // setPart has a style be for a part of what is picked, ::before or ::after, null for the thing itself.
  setPart(part) {
    this.part = part
    this.target = null
    this.held = null
    this.draw()
  }

  // guiseOf is the variant that the page of a file is seen as, null for as it is.
  guiseOf = (file) => (this.guise && nameIn(file ?? '') === this.guise.name ? this.guise : null)
  // setGuise shows a component's page as one of its variants: a style is then changed for that one.
  setGuise(guise) {
    this.guise = guise
    this.target = null
    this.held = null
    this.draw()
  }

  // reachOf is how far a change on a frame goes, by its id: null at every size, as on the first frame of a page. wide says
  // that it is to hold at every size all the same.
  reachOf(id) {
    const { board, wide } = this
    if (!board) return null
    const { turns, over } = board
    if (this.reached?.turns !== turns || this.reached.over !== over) this.reached = { turns, over, frames: new Map() }
    const { frames } = this.reached
    if (!frames.has(id)) frames.set(id, board.frame(id) ? reachOf(board, board.frame(id)) : null)
    const reach = frames.get(id)
    return reach && { ...reach, wide: !!this.whole || wide?.frame === id }
  }

  // setWide has the changes on a frame for one width hold at every size, or only there again. made is for what was put on it
  // just now, until something else is picked: what is new is for every size.
  setWide(frame, made = false) {
    this.wide = frame && this.reachOf(frame) ? { frame, made } : null
    this.held = null
    this.draw()
  }

  // throughout does something that is for every size of a page, wherever it is done: what goes into a box does so on all of
  // its frames, and is to stand in it there, too.
  throughout(work) {
    const { whole } = this
    this.whole = true
    try {
      return work()
    } finally {
      this.whole = whole
    }
  }

  // entry is the rule of an element that a person chose to change; null for the one it belongs to.
  entry(rules) {
    const { target, state } = this
    if (state) return rules.findLast((entry) => entry.state === state && (target ? isSame(entry, target) : entry.own)) ?? null
    return target ? (rules.find((entry) => isSame(entry, target)) ?? null) : null
  }

  // together are things that are changed alike. On a frame for one width each knows of the selector that finds them all, for one
  // rule to say it, where there is such a one.
  together(items) {
    const [{ frame, view }] = items
    const reach = !this.part && items.length > 1 && items.every((item) => item.frame.id === frame.id) ? view.reach : null
    const all = reach && !reach.wide ? ofAll(view, items.map(({ key }) => key)) : null
    if (!all) return items
    const at = Object.create(view, { reach: { value: { ...reach, all } } })
    return items.map((item) => ({ ...item, view: at, held: item.held && { ...item.held, view: at } }))
  }

  // dress writes style properties of elements, {name: value}, null for one to take away, into a draft: where a
  // person chose, or where each belongs. byClass has an element that is dressed by utility classes say them by another one of
  // those, where its page has it (doc/wearing.js).
  dress(draft, values, items = this.ready, { byClass = false } = {}) {
    const { state, target } = this
    for (const { view, key, held, ...item } of this.together(items)) {
      const { rules } = held ?? this.hold({ view, key })
      const left = byClass && !target ? wear(draft, view, key, values, { rules, state }) : values
      if (!Object.keys(left).length) continue
      const entry = this.entry(rules)
      if (state && !(target && entry)) setState(draft, view, key, left, state, { name: this.nameFor(item), rules })
      else setStyle(draft, view, key, left, entry, rules)
    }
  }

  // adjust is a change made with a control: live shows it while the control moves, each time from what the
  // board had before, and the last one writes it. work gets a draft and what is picked (ready).
  adjust(title, work, { live = false, join = title } = {}) {
    const items = this.ready
    try {
      if (live) return this.preview((draft) => work(draft, items))
      return this.act(title, (draft) => work(draft, items), { join: `${join} ${items.map((item) => item.key)}` })
    } catch (error) {
      // While a control moves there is nothing to say: it may be on its way to something that goes.
      return live ? this.preview(null) : this.fail(error)
    }
  }

  // style changes how what is picked looks. Where a rule that a person chose says it and a stronger one hides that on what is
  // picked, the page says so.
  style(title, values, { live = false } = {}) {
    if (!this.styled.length) return
    const hidden = live || !this.target ? null : this.hiddenBy(values)
    this.adjust(title, (draft, items) => this.dress(draft, values, items, { byClass: !live }), { live, join: `style ${Object.keys(values)}` })
    if (hidden) this.bridge.ui.toast({ title: `What is picked goes on as ${hidden} says`, description: 'That rule is stronger. Choose it, or This element, to change how this one looks.' }).catch(() => {})
  }

  // hiddenBy is the rule that hides on what is picked what the rule says that a person chose, null for none.
  hiddenBy(values) {
    for (const { held } of this.ready) {
      const [entry, { rules, view }] = [this.entry(held.rules), held]
      if (!entry || (view.reach && !view.reach.wide)) continue
      for (const [name, to] of Object.entries(values)) {
        const now = saidOf(rules, name)
        if (to !== null && !now?.entry.inline && hides(rules, now, entry)) return now.entry.selector
      }
    }
    return null
  }

  hold = ({ view, key }) => hold(view, key)

  // called is what a step says of an element; nameFor, a class name for one that gets it.
  called = ({ page, node }) => clip(nameOf(page, node))
  nameFor = ({ page, node }) => classFor(page, node)
}

const clip = (words) => (words.length > 36 ? `${words.slice(0, 35).trimEnd()}…` : words)
const isSame = (entry, target) => !entry.inline && entry.selector === target.selector && (entry.sheet.path ?? null) === (target.path ?? null)

// editable says that an element has words to edit: it is a text, or has them beside a drawing, as a button does.
export const editable = ({ page, node }) => isText(page.text, node) || (wordsOf(page.text, node).length > 0 && !elements(node).some((kid) => texts(page.text, kid)))

// tops are the elements picked in one frame, in their order, without those inside another of them.
export function tops(items) {
  const [first] = items
  if (!first) return []
  const mine = items.filter((item) => item.file === first.file && item.frame.id === first.frame.id)
  return inOrder(first.page, mine.map((item) => item.key)).map((node) => mine.find((item) => item.key === node.key))
}

