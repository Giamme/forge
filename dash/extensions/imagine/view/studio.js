// studio.js: what the parts of the page share: what Imagine made, the project's pictures, what is being drawn, what the
// person is about to draw, and where on the page they are. left.js, ask.js, wall.js, one.js and the others show it.
import { Background } from '../~kit/background.js'
import { following } from '../~kit/run-files.js'
import { whyNot } from '../engine/about.js'
import { Library, OWN } from '../library/library.js'
import { titleOf } from '../library/names.js'
import { Looks, told } from '../looks/looks.js'
import { bare, HEAVY, Project } from '../pictures/project.js'
import { Changed } from '../pictures/run.js'
import { SHAPES, shapeById } from '../pictures/shapes.js'
import { changeItem, CHANGE } from './changed.js'
import { Model } from './model.js'
import { many } from './words.js'

export const YOU = 'You'
const SEEDS = 1_000_000 // as many as a person can still read out
const OTHER = 'That is so in the window of the app that was opened first, which draws. Close that one, and this one goes on.'

export const freshSeed = () => crypto.getRandomValues(new Uint32Array(1))[0] % SEEDS

const SORTS = {
  heavy: (a, b) => b.size - a.size,
  new: (a, b) => b.modified - a.modified,
  name: (a, b) => a.path.localeCompare(b.path, undefined, { numeric: true }),
}

export class Studio {
  constructor(bridge, { readOnly = false, draw = () => {} } = {}) {
    this.bridge = bridge
    this.locked = readOnly // whether the app lets nothing be changed
    this.paint = draw
    this.frame = 0
    this.project = undefined // {id, name, root}, or null when none is picked; undefined until the app said
    this.library = new Library(bridge)
    this.looks = new Looks(bridge)
    this.files = null // the project's pictures (pictures/project.js)
    this.changed = null // those that a run of the project changed, once somebody came for them (pictures/run.js)
    this.hears = following(bridge) // of that run
    this.loaded = false
    this.orders = [] // what is being drawn, and what waits, as the page that runs unseen says it
    this.word = 0 // how often that page said so
    this.becoming = new Map() // an order's id -> the picture that it is at, as it is so far: {n, step, src}
    this.stands = null // whether each engine can draw: {bonsai: why it cannot, or null, comfyui: the same}
    this.model = new Model(this)
    this.background = new Background(bridge, { told: (data) => this.heard(data), opened: () => this.anew() }) // engine/door.js
    this.draft = { words: '', look: null, shape: SHAPES[0].id, width: SHAPES[0].width, height: SHAPES[0].height, count: 1, engine: null, seed: null }
    this.went = 0 // how often the page has gone somewhere: what comes late leaves a person where they went since
    this.place = 'made' // or starred, kept, files, run
    this.folder = null // in files: only this folder
    this.heavy = false // in files: only what is heavy
    this.sort = 'new'
    this.find = '' // the words that are looked for
    this.one = null // the picture that is open large, by its key: k3f9-1, or a file's path
    this.at = null // the one that the keys are at on the wall
    this.picked = new Set() // the keys of those that are picked
    this.busy = Promise.resolve() // what the keys Delete, undo and redo asked for goes in its turn
  }

  draw() {
    this.frame ||= requestAnimationFrame(() => {
      this.frame = 0
      this.paint()
    })
  }

  now() {
    cancelAnimationFrame(this.frame)
    this.frame = 0
    this.paint()
  }

  // ---- what there is

  // there is the project while its folder is: only then it has files, and a look of its own.
  get there() {
    return this.project && !this.project.missing ? this.project : null
  }

  async load() {
    // The app tells a page that ComfyUI has started or ended once that page has asked whether it runs.
    const heard = this.bridge.local('comfyui').status().catch(() => null) // the engine says what is wrong with it
    await Promise.all([this.library.load(), this.bridge.files.watch({ folder: OWN }), heard])
    if (this.library.left) this.say('Not all of your pictures show here', 'What Imagine noted about them does not read any more. Their files are there still, and so is the note.', 'red')
    this.loaded = true
    this.draw()
    await this.ask()
  }

  // ask has the page that runs unseen say what it can draw with, and what it is at.
  async ask() {
    const { word } = this
    const [{ engines, orders }, device] = await Promise.all([this.background.ask('stands'), this.bridge.models.device()])
    if (/cannot run here/.test(engines.bonsai ?? '') && !whyNot(device)) engines.bonsai += ` ${OTHER}`
    this.stands = engines
    if (word === this.word) this.orders = orders // else it has said more since
    this.draw()
  }

  async start(project) {
    this.project = project
    this.files = null
    this.changed?.close()
    this.changed = null
    if (this.one && !this.isMade(this.one)) this.one = null
    if (this.place === 'files' || this.place === 'run') Object.assign(this, { place: 'made', folder: null, heavy: false })
    this.picked.clear()
    this.draw()
    // What is still on its way when another project is picked goes to this one.
    const files = this.there ? new Project(this.bridge.for(project)) : null
    await Promise.all([files?.load(), this.looks.load({ project: !!this.there })])
    if (this.project !== project) return
    this.files = files
    if (this.looks.here && !this.draft.words) this.draft.look = this.looks.here
    this.draw()
    if (files) await this.bridge.files.watch({ folder: '.' })
  }

  // reload takes in what changed: the project's files, or Imagine's own.
  async reload(own) {
    const { files } = this
    if (own) await this.library.load()
    else await files?.load()
    if (this.one && !this.item(this.one) && (this.isMade(this.one) ? own : files === this.files)) this.one = null // it is gone
    for (const key of this.picked) if (!this.item(key)) this.picked.delete(key)
    this.draw()
  }

  // came shows what a run changed, or one task of it, and of that the picture that somebody came for. Where it changed no
  // such picture, the project's own shows.
  async came({ run, task = '', file = null }) {
    const { project } = this
    if (this.changed?.run !== run || this.changed.task !== task) {
      this.changed?.close()
      this.changed = new Changed(this.bridge.for(project), { run, task }, { came: () => this.draw() })
    }
    const { changed } = this
    this.go('run')
    const { went } = this
    await this.hears(run)
    await changed.load()
    if (changed !== this.changed) return
    this.draw()
    if (went !== this.went || !file) return
    const one = changed.find(file)
    this.open(one ? CHANGE + one.path : file)
  }

  // follows takes in what that run has done since.
  async follows() {
    await this.changed?.load()
    if (this.one && !this.item(this.one)) this.one = null
    this.draw()
  }

  isMade = (key) => !/[/.]/.test(key)

  // item is a picture by its key, whether Imagine made it, the project has it or a run changed it.
  item(key) {
    if (!key) return null
    if (key.startsWith(CHANGE)) {
      const one = this.changed?.list?.find(({ path }) => CHANGE + path === key)
      return one ? changeItem(this.changed, one, key === this.one) : null
    }
    if (this.isMade(key)) {
      const found = this.library.find(key)
      return found?.ref === key ? madeItem(found) : null
    }
    const file = this.files?.find(key)
    return file ? fileItem(file) : null
  }

  // called is the name of the place that the wall shows.
  get called() {
    const { place, folder, heavy, project } = this
    if (place === 'files') return heavy ? 'Heavy' : (folder === '' ? 'The project’s own folder' : (folder ?? 'All pictures'))
    if (place === 'run') return titleOf(this.changed.goal || 'What a run changed', 60)
    return { made: 'Made here', starred: 'Starred', kept: `Kept in ${project?.name}` }[place]
  }

  // items are the pictures that the wall shows now.
  get items() {
    const { place, find, library, files, folder, heavy } = this
    const words = find.toLowerCase().split(/\s+/).filter(Boolean)
    const fits = (text) => words.every((word) => text.toLowerCase().includes(word))
    if (place === 'files') {
      const some = (files?.files ?? []).filter((one) => (folder === null || one.folder === folder) && (!heavy || one.size >= HEAVY) && fits(one.path))
      return some.toSorted(SORTS[this.sort]).map(fileItem)
    }
    if (place === 'run') return (this.changed.list ?? []).filter(({ path }) => fits(path)).map((one) => changeItem(this.changed, one))
    const busy = new Set(this.orders.filter(({ stage }) => stage !== 'left').map(({ id }) => id))
    return library.pictures
      .filter(({ drawing, picture }) => !busy.has(drawing.id) && (place !== 'starred' || picture.star) && (place !== 'kept' || picture.kept?.some((one) => one.project === this.project?.id)) && fits(`${drawing.sent} ${drawing.id}`))
      .map(madeItem)
  }

  get heavies() {
    return this.files?.files.filter(({ size }) => size >= HEAVY) ?? []
  }

  // chosen are the pictures that a command is for: those that are picked, else the one that is open, or that the keys are at.
  get chosen() {
    const keys = this.picked.size ? [...this.picked] : [this.one ?? this.at]
    return keys.map((key) => this.item(key)).filter(Boolean)
  }

  // ---- places

  go(place, { folder = null, heavy = false } = {}) {
    this.went++
    if (place === 'files' && this.place !== 'files') this.sort = heavy ? 'heavy' : 'new'
    if (heavy) this.sort = 'heavy'
    Object.assign(this, { place, folder, heavy, one: null, at: null, find: '' })
    this.picked.clear()
    this.draw()
  }

  // open shows one picture large.
  open(key) {
    if (!this.item(key)) return
    this.went++
    const place = key.startsWith(CHANGE) ? 'run' : this.isMade(key) ? 'made' : 'files'
    const here = place === 'made' ? !['files', 'run'].includes(this.place) : this.place === place
    if (!here) Object.assign(this, { place, folder: null, heavy: false, find: '' })
    Object.assign(this, { one: key, at: key })
    this.picked.clear()
    this.draw()
  }

  close() {
    this.went++
    this.one = null
    this.draw()
  }

  // step goes to the next picture of the wall, or to the one before.
  step(by) {
    const { items } = this
    const at = items.findIndex(({ key }) => key === this.one)
    const next = items[at + by]
    if (next) this.open(next.key)
  }

  pick(key, how = 'only') {
    const { picked } = this
    if (how === 'only') {
      picked.clear()
      picked.add(key)
    } else if (how === 'toggle') {
      if (!picked.delete(key)) picked.add(key)
    } else {
      const keys = this.items.map((item) => item.key)
      const [from, to] = [keys.indexOf(this.at ?? key), keys.indexOf(key)].sort((a, b) => a - b)
      for (const one of keys.slice(from, to + 1)) picked.add(one)
    }
    this.at = key
    this.draw()
  }

  // ---- drawing

  // engine is the one that would draw now: the one that was picked, or the first that can. null when none can.
  get engine() {
    const { stands, draft } = this
    if (!stands) return null
    if (draft.engine) return stands[draft.engine] === null ? draft.engine : null
    return Object.keys(stands).find((id) => stands[id] === null) ?? null
  }

  // takes is how many seconds the draft would take, once an engine has drawn on this computer before.
  get takes() {
    const { count, width, height } = this.draft
    const pace = this.library.pace[this.engine]
    return pace ? (pace.draws * count * width * height) / 1e6 + (pace.turns ? pace.reads : 0) : null
  }

  async order(draft = this.draft) {
    this.must()
    const words = draft.words.trim()
    if (!words) return null
    const look = this.looks.find(draft.look)
    const wanted = {
      words,
      look: look?.title ?? null,
      sent: told(words, look),
      width: draft.width,
      height: draft.height,
      count: draft.count,
      seed: draft.seed ?? freshSeed(),
      engine: draft.engine,
      by: YOU,
      project: this.project ? { id: this.project.id, name: this.project.name } : null,
    }
    const { went } = this
    const id = await this.background.ask('draw', wanted)
    if (went === this.went && (this.place !== 'made' || this.one)) this.go('made')
    return id
  }

  stop = (id) => this.attempt(() => this.background.ask('stop', { id }))
  goOn = (id) => this.attempt(() => this.background.ask('goOn', { id }))

  // use puts the words of a drawing before the person again, with its look and shape; same keeps its seed too, so that a
  // change of the words changes little else.
  use({ drawing, picture }, { same = false } = {}) {
    const { draft } = this
    const shape = SHAPES.find(({ width, height }) => width === drawing.width && height === drawing.height)
    Object.assign(draft, { words: drawing.words, look: this.looks.find(drawing.look)?.id ?? null, shape: shape?.id ?? null, width: drawing.width, height: drawing.height, seed: same ? picture.seed : null })
    this.close()
  }

  // again draws the same words once more, from other seeds.
  again({ drawing }, count = 1) {
    return this.order({ words: drawing.words, look: drawing.look, width: drawing.width, height: drawing.height, count, engine: null, seed: null })
  }

  shaped(id) {
    const { width, height } = shapeById(id)
    Object.assign(this.draft, { shape: id, width, height })
    this.draw()
  }

  // ---- what the page that runs unseen tells

  // anew is for when another page draws from now on: the last one's window was closed, or loaded again. It goes on with what
  // a person ordered, where that could be noted. What an AI asked for ended with its call.
  anew() {
    const were = this.orders
    this.word++
    this.becoming.clear()
    this.attempt(async () => {
      await this.ask().catch((error) => {
        this.orders = []
        throw error
      })
      await this.library.load()
      const done = ({ id, count }) => this.library.drawings.find((one) => one.id === id)?.pictures.some(({ n }) => n >= count)
      const ended = were.filter((one) => !done(one) && !this.orders.some(({ id }) => id === one.id))
      if (ended.length) this.say('The drawing ended early', 'The window that drew it was closed.', 'amber')
    })
    this.draw()
  }

  heard({ tells, ...data }) {
    if (tells === 'now') return this.follow(data.orders)
    if (tells === 'picture') this.becoming.set(data.id, data)
    else if (tells === 'wrong') this.say(`“${titleOf(data.words, 40)}” was not drawn`, data.wrong, 'red')
    return this.draw()
  }

  // follow takes in what is being drawn now. The library is read first where a picture was made: the app tells of the new
  // file a moment later, and until then the picture would be neither in its order nor on the wall.
  async follow(orders) {
    const word = ++this.word
    const made = ({ id, refs }) => orders.find((one) => one.id === id)?.refs.length !== refs.length
    if (this.orders.some(made)) await this.library.load().catch(() => {}) // it is read again with the app's word
    if (word !== this.word) return
    this.orders = orders
    for (const id of this.becoming.keys()) if (!orders.some((one) => one.id === id)) this.becoming.delete(id)
    this.draw()
  }

  // ---- changes

  star = (items) =>
    this.attempt(async () => {
      this.must()
      const on = !items.every(({ picture }) => picture.star)
      await this.background.ask('star', { refs: items.map(({ key }) => key), on })
    })

  // turn has a press of a key wait for the one before it: only then it is known what there is to delete or to take back.
  turn(work) {
    this.busy = this.busy.then(() => this.attempt(work))
    return this.busy
  }

  // remove deletes pictures: those that Imagine made from its library, the others from the project.
  remove = (asked) =>
    this.turn(async () => {
      this.must()
      const items = asked.filter(({ key, change }) => !change && this.item(key)) // some may have gone with the press before
      if (!items.length) return
      const keys = new Set(items.map(({ key }) => key))
      const next = this.one ? this.after(keys) : null
      const made = items.filter((item) => item.drawing)
      if (made.length) await this.background.ask('remove', { refs: made.map(({ key }) => key) })
      else await this.files.remove([...keys], { by: YOU })
      await this.reload(made.length > 0)
      this.picked.clear()
      if (next) this.open(next)
      this.say(`${items.length === 1 ? 'The picture is' : `${many(items.length, 'picture')} are`} deleted`, 'Undo brings it back.')
    })

  // after is the picture that shows once some are gone: the next one that stays, or the one before.
  after(keys) {
    const { items } = this
    const at = items.findIndex(({ key }) => key === this.one)
    const stays = ({ key }) => !keys.has(key)
    return (items.slice(at).find(stays) ?? items.slice(0, Math.max(0, at)).findLast(stays))?.key ?? null
  }

  // canBack says what undo and redo would do: {title, own} or null. The library and the project each know what was done to
  // them; the later of the two goes first.
  get canBack() {
    const own = this.library.gone.at(-1)
    const step = this.files?.steps.undoes()
    const redo = this.files?.steps.redoes()
    const undo = own && (!step || own.when > step.when) ? { title: own.pieces.length > 1 ? `Delete ${own.pieces.length} pictures` : 'Delete a picture', own: true } : step && { title: step.title }
    return { undo: undo ?? null, redo: redo ? { title: redo.title } : null }
  }

  back = (undo = true) =>
    this.turn(async () => {
      this.must()
      const { [undo ? 'undo' : 'redo']: what } = this.canBack
      if (!what) return
      if (what.own) {
        const [first] = await this.background.ask('back')
        await this.reload(true)
        if (first && this.one) this.open(first)
      } else {
        const { one } = this
        await this.files.steps[undo ? 'undo' : 'redo']()
        await this.reload(false)
        // The picture that was open may have another ending now.
        const other = one && !this.one && this.files.files.find(({ path }) => bare(path) === bare(one))
        if (other) this.open(other.path)
      }
    })

  // ---- saying things

  must() {
    if (this.locked) throw new Error('The app is started to look only, so nothing can be changed.')
  }

  say(title, description, lamp = 'green') {
    this.bridge.ui.toast({ title, description, lamp }).catch(() => {}) // the panel is closing
  }

  fail(error) {
    if (error?.kind === 'cancelled') return
    this.say('That did not work', error?.message ?? String(error), 'red')
  }

  async attempt(work) {
    try {
      return await work()
    } catch (error) {
      this.fail(error)
      return undefined
    }
  }
}

const madeItem = ({ ref, drawing, picture }) => ({
  key: ref,
  drawing,
  picture,
  title: titleOf(drawing.words, 90),
  src: `${OWN}/${picture.path}`,
  small: `${OWN}/${picture.small}`,
  width: picture.width ?? drawing.width,
  height: picture.height ?? drawing.height,
  size: picture.bytes,
  day: drawing.at,
})

const fileItem = (file) => ({ key: file.path, file, title: file.name, src: file.href, small: file.href, width: file.width, height: file.height, size: file.size, day: null })
