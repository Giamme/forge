// desk.js: the boards an AI works on. The background page has no canvas: a frame that a tool measures, checks or
// photographs is drawn out of sight, just as the canvas draws it for a person.
import { at, Board, boardsOf, isShared, placeOf, SYSTEM, unique } from '../doc/board.js'
import { contentHeight } from '../doc/box.js'
import { componentOf, componentsOf, fileOf, lostIn, refreshAll, titleOf } from '../doc/components.js'
import { addressOf, inOrder, isLocked, lockIn, locksOf, refOf, setHeight, spotFor, within } from '../doc/edit.js'
import { aloneIn, fitted, follows, freed, grows, isHome, longer, ownSize, sidesOf, WIDER } from '../doc/framing.js'
import { libraryOf, meant, pathIn } from '../doc/library.js'
import { elements, find } from '../doc/markup.js'
import { shownIn } from '../doc/modes.js'
import { reachOf } from '../doc/reach.js'
import { apart } from '../doc/text.js'
import { sweep } from '../doc/within.js'
import { takeIn } from '../view/files.js'
import { FrameView } from '../view/frame.js'
import { giveWay, showOwn, sizeParts, TURNS } from '../view/framing.js'
import { loaded } from './look.js'
import { COMPONENT, wantedComponent } from './variants.js'

const IDLE = 300_000 // ms after which a board nobody asks for is put away
const DRAWN = 40 // frames of a board kept drawn

export class Desk {
  // host is the element the frames are drawn in. seen gives the parts of an answer that show frames of a sheet, for a change that is
  // only tried; the tools set it.
  constructor(host) {
    this.host = host
    this.sheets = new Map() // a project's root and a board's name -> Sheet
    this.known = new Map() // that and who calls -> the steps of others that they were told of, and their own last one
    this.seen = async () => []
  }

  // picked is what the person has before them in the app, {board, items}; null when they have no board open.
  async picked(call) {
    const { found, value } = await call.store.get({ key: 'picked', scope: 'project' })
    return found && (await boardsOf(call)).some((one) => one.name === value.board) ? value : null
  }

  // on does some work on a board, once nobody else is at it: work gets the board's Sheet. Without a name it is
  // the board the person has open, or the only one there is.
  async on(call, name, work) {
    const project = await call.project.get()
    if (!project) throw new Error('The app knows no project here.')
    // A board goes by its folder, too, design/boards/shop, and as the design system does: design/shop.
    let board = name === SYSTEM ? name : name?.replace(/^(\.\/)?design\/(boards\/)?([^/]+)\/?$/, '$3')
    if (!board) {
      const all = await boardsOf(call)
      const open = (await this.picked(call))?.board
      const own = all.filter((one) => !one.system)
      board = all.find((one) => one.name === open)?.name ?? (own.length === 1 ? own[0].name : own.length ? null : (all[0]?.name ?? null))
      if (!board) throw new Error(all.length ? `Say which board: ${all.map((one) => one.name).join(', ')}.` : 'This project has no design board yet: board with do "new" makes one.')
    }
    const key = `${project.root}\n${board}`
    if (!this.sheets.has(key)) this.sheets.set(key, new Sheet(this.host, project))
    const sheet = this.sheets.get(key)
    return sheet.turn(async () => {
      clearTimeout(sheet.idle)
      try {
        await sheet.open(call, board)
        sheet.stand()
        const met = `${key}\n${sheet.by}`
        const { says, knows } = meanwhile(sheet.board, sheet.by, this.known.get(met))
        const answer = await work(sheet)
        this.known.set(met, sheet.last ? { told: sheet.last, own: sheet.last } : sheet.turned ? meanwhile(sheet.board, sheet.by).knows : knows)
        return await this.ended(sheet, answer, says)
      } catch (error) {
        if (!sheet.board) this.sheets.delete(key)
        throw error
      } finally {
        sheet.board?.show(null)
        await sheet.leave()
        sheet.idle = setTimeout(() => {
          sheet.clear()
          this.sheets.delete(key)
        }, IDLE)
      }
    })
  }

  // ended is the answer of a tool with what else there is to say: that a change was only tried, and how it would look, and what
  // others did to the board meanwhile (says).
  async ended(sheet, answer, says) {
    const { tried } = sheet
    if (!tried && !says) return answer
    const parts = [answer?.content ?? answer ?? []].flat()
    if (tried) parts.push(...(await this.seen(sheet, tried)))
    const head = tried ? `Only tried: nothing is written. So it would be, “${tried.title}”:` : ''
    const first = parts.findIndex((part) => typeof part === 'string')
    const text = [head, first < 0 ? '' : parts[first], says].filter(Boolean).join('\n')
    if (first < 0) parts.unshift(text)
    else parts[first] = text
    return parts.length > 1 ? { content: parts } : text
  }
}

// meanwhile is what others did to a board since an AI, by, last had a hand on it: says has it in a line, '' for nothing new, and
// knows what the AI is told of by that, for the next time.
function meanwhile({ steps: { list, at } }, by, was) {
  const done = list.slice(0, at)
  const ownLast = done.findLastIndex((step) => step.by === by)
  const knows = { told: done.at(-1)?.id ?? null, own: done[ownLast]?.id ?? null }
  const from = Math.max(ownLast, done.findIndex(({ id }) => id === was?.told))
  const theirs = from < 0 && !was ? [] : done.slice(from + 1)
  const back = was?.own && list.findIndex(({ id }) => id === was.own) >= at ? list.find(({ id }) => id === was.own) : null
  const lines = [...Map.groupBy(theirs, (step) => step.by)].map(([who, steps]) => {
    const titles = [...new Set(steps.map(({ title }) => `“${title}”`))]
    return `${who === 'You' ? 'the user' : who} changed the board: ${titles.slice(-4).join(', ')}${titles.length > 4 ? ` and ${titles.length - 4} more` : ''}`
  })
  if (back) lines.unshift(`your last step, “${back.title}”, was taken back`)
  return { says: lines.length ? `Meanwhile ${lines.join('; ')}.${theirs.length ? ' history with since "mine" says what.' : ''}` : '', knows }
}

// Sheet is a board on the desk, with its drawn frames.
class Sheet {
  constructor(host, project) {
    this.host = host
    this.project = project
    this.board = null
    this.views = new Map() // a frame's id -> FrameView, the one drawn last at the end
    this.busy = Promise.resolve()
    this.come = [] // the files of the project that were copied into the board for the change that is being made
    this.last = null // the step that this call made last
    this.turned = false // whether this call took steps back, or did them again
    this.tried = null // the change that this call only tried, {title, frames}: the board shows it until the call is answered
  }

  turn(work) {
    const run = this.busy.then(work)
    this.busy = run.catch(() => {})
    return run
  }

  async open(call, name) {
    this.call = call
    this.by = call.by || 'An AI'
    this.last = this.tried = null
    this.turned = false
    if (this.board) {
      this.board.bridge = call
      await Promise.all([this.board.follow(), this.board.loadSteps()])
      return this.goOn()
    }
    try {
      this.board = await Board.open(call, name)
      await this.goOn()
    } catch (error) {
      if (error.kind !== 'unavailable') throw error
      const names = (await boardsOf(call).catch(() => [])).map((one) => one.name)
      throw new Error(`There is no board ${name}. ${names.length ? `The boards are ${names.join(', ')}.` : 'This project has none yet: board with do "new" makes one.'}`, { cause: error })
    }
  }

  // goOn does the rest of what a page had begun that is gone (doc/steps.js). Where it cannot, the AI has the board as it is.
  async goOn() {
    if (this.board.steps.going.length) await this.board.goOn().catch(() => {})
  }

  clear() {
    for (const view of this.views.values()) this.drop(view)
    this.views.clear()
  }

  drop(view) {
    view.stop()
    view.host.remove()
  }

  // ---- finding things

  // component is the name of the component that a frame's name means, or null.
  component(name) {
    const own = COMPONENT.test(name) ? name.replace(COMPONENT, '') : null
    return own && componentsOf(this.board).some((one) => one.name === own) ? own : null
  }

  // frame is a frame by its id, its title or its file; component:<name> is that component's own page, which need
  // not be on the board unless placed says so.
  frame(name, { placed = false } = {}) {
    const { frames } = this.board
    if (COMPONENT.test(name)) {
      const { name: own } = wantedComponent(this.board, name)
      const file = fileOf(own, this.board)
      const frame = frames.find((f) => f.file === file)
      if (!frame && placed) throw new Error(`The component ${own} has a page, but no frame on the board: this goes for frames.`)
      return frame ?? { id: name, title: `the component ${own}`, file, x: 0, y: 0, width: 640, height: 480 }
    }
    const words = String(name).toLowerCase()
    const found = this.board.frame(name) ?? frames.find((f) => f.title?.toLowerCase() === words || f.file === name || placeOf(this.board.name, f.file) === name)
    if (found) return found
    throw new Error(`There is no frame ${name} on ${this.board.name}. ${list(frames.map((f) => f.id), 'The frames are', 'It has none yet: add_frame makes one')}`)
  }

  // stand measures the components of a design system that has given them no frames yet (view/framing.js): the first change of a frame
  // writes down where all of them are, and how large. Those that say what they did are as large as they were.
  stand() {
    const { board } = this
    if (!board.isBare) return
    const now = new Map([...board.texts].filter(([path]) => /\.(html|css)$/.test(path)))
    const changed = new Set([...now].filter(([path, text]) => this.stood?.get(path) !== text).map(([path]) => path))
    if (changed.size || !board.sizes.size) sizeParts({ scheme: 'light' }, board, this.stood ? changed : null)
    this.stood = now
  }

  // placed is a frame to change on the canvas, which a draft puts there first for a component that has none: as large as the
  // component is by itself.
  placed(draft, name) {
    const own = this.component(name)
    const file = own && fileOf(own, this.board)
    if (!own || this.board.frames.some((frame) => frame.file === file)) return this.frame(name, { placed: true })
    const { node } = componentOf(this.board, own)
    const size = { width: aloneIn(this.board, node), height: 320 }
    const id = unique(`component-${own}`.slice(0, 60), (taken) => draft.data.frames.some((frame) => frame.id === taken))
    draft.addFrame({ id, title: titleOf(own), file, ...spotFor(draft, size), ...size })
    showOwn({ board: this.board, scheme: 'light' }, draft, id, WIDER)
    return draft.data.frames.find((frame) => frame.id === id)
  }

  // draw shows a frame as the board has it now, and waits for its pictures. guise is the variant that a component's page is
  // shown as. A frame that says its modes, or its scheme, shows those.
  async draw(frame, { scheme = 'light', modes = {}, guise = null } = {}) {
    let view = this.views.get(frame.id)
    this.views.delete(frame.id)
    if (!view) {
      const host = this.host.appendChild(document.createElement('div'))
      host.style.cssText = 'position: absolute; top: 0; left: 0'
      view = new FrameView(host)
    }
    this.views.set(frame.id, view)
    for (const [id, old] of this.views) {
      if (this.views.size <= DRAWN && (this.board.frame(id) || COMPONENT.test(id))) continue
      if (old === view) break
      this.drop(old)
      this.views.delete(id)
    }
    Object.assign(view.host.style, { width: `${frame.width}px`, height: `${frame.height}px` })
    view.draw(this.board, frame.file, { width: frame.width, height: frame.height, ...shownIn(frame, { scheme, modes }), guise })
    if (!view.page) throw new Error(`${frame.file}, the page of ${frame.id}, is not in the board's folder: write makes it, with where "replace" and no element.`)
    await loaded(view)
    return view
  }

  // keys are the elements of a frame that a selector finds; there is one at least.
  keys(view, frame, selector) {
    let keys
    try {
      keys = view.find(selector)
    } catch {
      throw new Error(`${selector} is not a CSS selector.`)
    }
    if (keys.length) return keys
    if (isHome(frame) && /\[data-/.test(selector)) throw new Error(`Nothing in ${frame.id} fits ${selector}: the page of a component shows it plain. How a variant of it looks is a rule in css, ${selector} { … }.`)
    throw new Error(`Nothing in ${frame.id} fits ${selector}. ${list(near(view.page, selector), 'Near it are', `read with frame ${frame.id} shows what is there`)}`)
  }

  // key is the only element a selector finds.
  key(view, frame, selector) {
    const keys = this.keys(view, frame, selector)
    if (keys.length === 1) return keys[0]
    throw new Error(`${selector} fits ${keys.length} elements of ${frame.id}. Say which one: ${keys.slice(0, 6).map((key) => refOf(view.page, view.page.node(key))).join(', ')}${keys.length > 6 ? ' …' : '.'}`)
  }

  // ---- the project's own pictures and typefaces

  // take copies files of the project into the board, which shows only what is in its folder: by what an AI calls them. It
  // answers the paths they have there, and says which it took and which it could not tell apart. into is the page that is to
  // show them: for one of the design system they go there.
  async take(names, into = '') {
    const { call, project } = this
    const [paths, says] = [new Map(), []]
    const asked = new Map([...names].map((name) => [name, pathIn(name, project.root)]).filter(([, path]) => path))
    if (!asked.size) return { paths, says }
    const library = await libraryOf(call)
    const files = new Map() // what it is called -> the file
    for (const [name, path] of asked) {
      const found = meant(library, path)
      if (found.length === 1) files.set(name, found[0])
      else if (found.length) says.push(`${name} may be ${list(found.map((one) => one.path), '', '').trim()} Say which one, by its path.`)
    }
    const { names: here } = await this.copied([...new Set(files.values())], into)
    for (const [name, { path }] of files) if (here.has(path)) paths.set(name, here.get(path))
    const told = new Map([...files.values()].filter(({ path }) => here.has(path)).map(({ path }) => [path, here.get(path)]))
    if (told.size) says.unshift(`In the ${isShared(into) ? 'design system' : 'board'}'s folder now: ${[...told].map(([path, own]) => `${path} as ${own}`).join(', ')}.`)
    return { paths, says }
  }

  // copied copies files that libraryOf lists into the board's folder. They go again where no step comes of it.
  async copied(files, into = '') {
    const { board, call } = this
    const done = await takeIn({ board, bridge: call, follow: () => board.follow() }, files, into)
    this.come.push(...done.added)
    return done
  }

  // bring has a page show pictures and typefaces of the project that some HTML or CSS names: they are copied into the
  // board. say(lead) gives the HTML and CSS with each address as lead(address) says it; bring answers that, and says.
  async bring(file, say) {
    const strange = new Set()
    const said = say((address) => {
      if (!this.board.assets.some(({ path }) => path === within(file, address))) strange.add(address)
      return address
    })
    const { paths, says } = await this.take(strange, file)
    return { said: paths.size ? say((address) => (paths.has(address) ? addressOf(file, paths.get(address)) : address)) : said, says }
  }

  // leave takes away what was copied for a change that came to nothing.
  async leave() {
    const files = this.come.splice(0)
    for (const path of files) await this.call.files.remove(at(this.board.name, path)).catch(() => {}) // it stays among the pictures
    if (files.length) await this.board.follow().catch(() => {})
  }

  // ---- changing things

  // mind refuses a change of elements of a page that the user locked; whole, also of one that holds a locked one,
  // for a change that writes over what is in them.
  mind(page, keys, { whole = false } = {}) {
    for (const node of keys.map((key) => page.node(key)).filter(Boolean)) {
      const lock = locksOf(node)[0] ?? (whole ? lockIn(node) : null)
      if (lock) throw new Error(`${refOf(page, lock)} is locked: the user wants it left as it is. Nothing was changed. Leave it out, or ask them to unlock it.`)
    }
  }

  // seenIn is what one reads of a frame as it is drawn once a draft holds.
  async seenIn(draft, id, read) {
    this.board.show(draft)
    try {
      const frame = this.board.frame(id)
      return read(await this.draw(frame), frame)
    } finally {
      this.board.show(null)
    }
  }

  // giveWay has what has too little room on a narrower frame that a draft adds, for the page of another one, give way there
  // (view/framing.js), but for what the user locked. It answers what did, and how: [{how, n, name, ref}], name the component
  // that says so.
  async giveWay(draft, id, was) {
    const done = []
    for (let turn = 0; turn < TURNS; turn++) {
      const wide = await this.seenIn(draft, was.id, (view) => view)
      const ways = await this.seenIn(draft, id, (view, frame) => {
        const here = Object.create(view, { reach: { value: reachOf(draft, frame) } })
        const keeps = (node) => locksOf(node).length > 0 || elements(node).some(isLocked)
        return giveWay(draft, this.board, frame, here, wide, keeps).map(({ node, how, n, name }) => ({ how, n, name, ref: refOf(view.page, node) }))
      })
      if (!ways.length) break
      done.push(...ways)
    }
    return done
  }

  // heightIn is how high the page of a frame is then; a component's frame, how high the component is.
  heightIn = (draft, id) => this.seenIn(draft, id, (view, frame) => (isHome(frame) && ownSize(frame, view)?.height) || contentHeight(view))

  // keepUp gives the frames of components that a draft changes the size that their components have by it, those that were as
  // large as they were (doc/framing.js).
  async keepUp(draft) {
    const uses = (frame) => this.views.get(frame.id)?.uses?.map(([path]) => path) ?? null
    for (const { frame, now, free } of follows(draft, this.board.frames, uses)) {
      const sides = freed(sidesOf(frame, await this.draw(frame)), free)
      const size = (sides.width || sides.height) && (await this.seenIn(draft, frame.id, (view) => fitted(now, sides, view)))
      if (size) draft.set(frame.id, size)
    }
  }

  // grow gives the frames that show all of their page the height that they need to go on doing so once a draft holds
  // (doc/framing.js). It answers those it changed.
  async grow(draft) {
    const grown = []
    const uses = (frame) => this.views.get(frame.id)?.uses?.map(([path]) => path) ?? []
    for (const { frame, now } of grows(draft, this.board.frames, uses)) {
      if (!this.board.page(frame.file)) continue
      const was = contentHeight(await this.draw(frame))
      const height = longer(now, was, await this.heightIn(draft, frame.id))
      if (!height) continue
      setHeight(draft, frame.id, height)
      grown.push(frame.id)
    }
    return grown
  }

  // commit makes a draft what the board says, as one step in the AI's name, once it is written, and shows the
  // person what changed. touched are {frame, keys}; all is for a change of the whole board. It answers {grown, lost, away},
  // or null when nothing changed.
  async commit(draft, title, touched = [], all = false) {
    draft.assets.push(...this.come.filter((path) => !draft.assets.includes(path)))
    refreshAll(draft)
    sweep(draft)
    await this.keepUp(draft)
    const grown = await this.grow(draft)
    if (this.call.tries) return this.tries(draft, title, touched, grown)
    const { spread } = this.board
    const done = this.board.commit(draft, { title: title.slice(0, 80), by: this.by })
    if (!done) return null
    this.come = []
    this.last = done.step.id
    await done.saved
    // As long as the call goes on, the files of its project can be written.
    const away = this.board.spread === spread ? [] : await this.board.spread
    const marks = touched.flatMap(({ frame: { id }, keys = [] }) => {
      const frame = this.board.frame(id)
      const page = frame && this.board.page(frame.file)
      return frame ? [{ frame: id, refs: page ? inOrder(page, keys).slice(0, 12).map((node) => refOf(page, node)) : [] }] : []
    })
    this.tell(title, marks, { all })
    return { grown, lost: lostIn(draft), away }
  }

  // tries has the board show what a draft says until the call is answered, and nothing written of it. It answers what commit does.
  tries(draft, title, touched, grown) {
    if (![...draft.texts].some(([path, text]) => text !== (draft.base.get(path) ?? null)) && !draft.gone.length) return null
    this.board.show(draft)
    this.tried = { title, frames: [...new Set(touched.map(({ frame }) => frame.id))] }
    return { grown, lost: lostIn(draft), away: [] }
  }

  // brought is for a step that this AI had other code make on the board, such as doc/landing.js. frames are the ids of what it is about.
  brought(step, frames = []) {
    if (!step) return
    this.last = step.id
    this.tell(step.title, frames.map((frame) => ({ frame, refs: [] })))
  }

  // tell has the page of the extension, if it is open, take in what was done and show where. all is for a change of the
  // whole board, and fresh for a board that was just made.
  tell(title, marks = [], { all = false, fresh = false } = {}) {
    const data = { project: this.project.id, board: this.board.name, by: this.by, title, marks, ...(all && { all }), ...(fresh && { fresh }) }
    this.call.bus.send({ topic: 'done', data }).catch(() => {}) // it is closed
  }
}

export const list = (names, before, none) => (names.length ? `${before} ${names.slice(0, 30).join(', ')}${names.length > 30 ? ' …' : '.'}` : `${none}.`)

// near are the classes and ids of a page that look like those a selector names.
function near(page, selector) {
  const names = new Set()
  find(page.root, (node) => {
    for (const a of node.attrs ?? []) {
      if (a.name === 'id') names.add(`#${a.value}`)
      if (a.name === 'class') for (const name of a.value.split(/\s+/).filter(Boolean)) names.add(`.${name}`)
    }
    return false
  })
  const asked = [...selector.matchAll(/[.#]?([a-zA-Z][\w-]*)/g)].map((m) => m[1].toLowerCase())
  const alike = (name) => asked.some((word) => Math.min(name.length, word.length) > 2 && (name.includes(word) || word.includes(name) || apart(name, word) < Math.min(3, word.length / 2)))
  return [...names].filter((name) => alike(name.slice(1).toLowerCase())).slice(0, 8)
}
