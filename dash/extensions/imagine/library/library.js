// library.js: what Imagine made: its pictures, and what is known of each. It keeps them for itself on this computer (the
// folder ~own of forge.files), so that nothing has to be decided before a picture is drawn, and no project is needed.
//   library.json                              {drawings: the newest first, gone: what was deleted last, pace}
//   pictures/2026-12/red-kettle-k3f9-1.png    a picture as it was drawn
//   pictures/2026-12/red-kettle-k3f9-1-s.webp the same, small, for the wall
// One page writes it, the one that runs unseen (background.js); every other reads it, and asks that one for changes.
//
// A drawing is {id, words, look, sent (the words with the look's), width, height, engine, model, by, project: {id, name},
// at, took (seconds), pictures: [{n, seed, path, small, bytes, star, kept: [{project, path}]}]}. A picture is called by both,
// as k3f9-1.
import { fileName } from './names.js'

export const OWN = '~own'
const FILE = 'library.json'
const BACK = 12 // deletions that can be taken back
const LETTERS = 'abcdefghjkmnpqrstuvwxyz23456789'

export const refOf = (drawing, picture) => `${drawing.id}-${picture.n}`

// isDrawing says whether something in the library has what every page asks of a drawing.
const isDrawing = (one) => [one?.id, one?.words, one?.at].every((said) => typeof said === 'string') && Array.isArray(one.pictures) && one.pictures.every((picture) => picture?.n > 0 && typeof picture.path === 'string')
const isDeletion = (one) => Array.isArray(one?.pieces)

// saidIn is what the library's text says, and left whether some of it does not read.
function saidIn(text) {
  let said = null
  try {
    said = JSON.parse(text)
  } catch {
    // It ends in the middle, or was never one.
  }
  const { drawings = [], gone = [], pace = {} } = said ?? {}
  const own = { drawings: [drawings].flat().filter(isDrawing), gone: [gone].flat().filter(isDeletion), pace: typeof pace === 'object' && pace ? pace : {} }
  return { ...own, left: !said || own.drawings.length !== drawings.length || own.gone.length !== gone.length }
}

const fresh = () => Array.from(crypto.getRandomValues(new Uint8Array(4)), (n) => LETTERS[n % LETTERS.length]).join('')

export class Library {
  constructor(bridge) {
    this.bridge = bridge
    this.took({})
    this.busy = Promise.resolve()
  }

  // left says that some of the library does not read, or none of it.
  took({ drawings = [], gone = [], pace = {}, left = false }) {
    Object.assign(this, { drawings, gone, pace, left })
  }

  async load() {
    try {
      this.took(saidIn((await this.bridge.files.read({ folder: OWN, path: FILE })).text))
    } catch (error) {
      if (error.kind !== 'unavailable') throw error
      this.took({}) // nothing was made yet
    }
    return this
  }

  // change has work done on what is there now, one after the other, and writes it.
  change(work) {
    const run = this.busy.then(async () => {
      await this.load()
      // What does not read stays beside the library that takes its place: the pictures it tells of are there still.
      if (this.left) await this.bridge.files.move({ folder: OWN, path: FILE, to: `library-${Date.now()}.json` })
      this.left = false
      const answer = await work(this)
      const { drawings, gone, pace } = this
      await this.bridge.files.write({ folder: OWN, path: FILE, text: JSON.stringify({ drawings, gone, pace }) })
      return answer
    })
    this.busy = run.catch(() => {})
    return run
  }

  // pictures are all of them, the newest first: [{ref, drawing, picture}].
  get pictures() {
    return this.drawings.flatMap((drawing) => drawing.pictures.map((picture) => ({ ref: refOf(drawing, picture), drawing, picture })))
  }

  // find answers {drawing, picture} by what it is called: k3f9-2, k3f9 for its first, or last for the newest there is.
  find(ref) {
    const said = String(ref).trim().toLowerCase()
    const [, id, n] = /^([a-z0-9]+)(?:-(\d+))?$/.exec(said) ?? []
    const drawing = said === 'last' ? this.drawings[0] : this.drawings.find((one) => one.id === id)
    const picture = drawing?.pictures.find((one) => (n ? one.n === Number(n) : true))
    return picture ? { ref: refOf(drawing, picture), drawing, picture } : null
  }

  freshId() {
    for (;;) {
      const id = fresh()
      if (!/^\d/.test(id) && id !== 'last' && !this.drawings.some((one) => one.id === id)) return id
    }
  }

  // put keeps the files of a picture, {full, small: Blobs}, and answers what the library knows of them. It can fail for
  // want of room.
  async put({ id, words, at }, n, { full, small }) {
    const base = `pictures/${at.slice(0, 7)}/${fileName(words)}-${id}-${n}`
    const [path, little] = [`${base}.png`, `${base}-s.${small.type === 'image/webp' ? 'webp' : 'jpg'}`]
    await this.bridge.files.put({ folder: OWN, path, data: full })
    await this.bridge.files.put({ folder: OWN, path: little, data: small })
    return { path, small: little, bytes: full.size }
  }

  // add keeps a picture of a drawing, which is new with its first one. It is there once also where two pages drew it: one that
  // goes away may draw for a moment beside the one that goes on in its place.
  add(drawing, picture) {
    return this.change((all) => {
      let one = all.drawings.find(({ id }) => id === drawing.id)
      if (!one) all.drawings.unshift((one = { ...drawing, pictures: [] }))
      Object.assign(one, drawing)
      const there = one.pictures.find(({ n }) => n === picture.n)
      if (there) Object.assign(there, picture)
      else one.pictures.push(picture)
    })
  }

  // set changes what is known of some pictures: work gets each.
  set(refs, work) {
    return this.change((all) => {
      for (const ref of refs) {
        const found = all.find(ref)
        if (found) work(found.picture, found.drawing)
      }
    })
  }

  // remove deletes some pictures, and says how many. back brings what was deleted last there again.
  remove(refs) {
    return this.change(async (all) => {
      const pieces = []
      for (const ref of refs) {
        const found = all.find(ref)
        if (!found) continue
        const { drawing, picture } = found
        const trash = {}
        for (const file of ['path', 'small']) trash[file] = await this.bridge.files.remove({ folder: OWN, path: picture[file] }).then((one) => one.trash, () => null) // it is gone already
        drawing.pictures = drawing.pictures.filter((one) => one !== picture)
        pieces.push({ drawing: { ...drawing, pictures: [] }, at: all.drawings.indexOf(drawing), picture, trash })
      }
      all.drawings = all.drawings.filter((one) => one.pictures.length)
      if (pieces.length) all.gone = [...all.gone, { when: Date.now(), pieces }].slice(-BACK)
      return pieces.length
    })
  }

  back() {
    return this.change(async (all) => {
      const { pieces } = all.gone.pop() ?? { pieces: [] }
      const refs = []
      for (const { drawing, at, picture, trash } of pieces.toReversed()) {
        let failed = false
        for (const file of ['path', 'small']) if (trash[file]) await this.bridge.files.restore({ folder: OWN, path: picture[file], trash: trash[file] }).catch(() => (failed = true)) // the trash was emptied
        if (failed || !trash.path) continue
        let one = all.drawings.find(({ id }) => id === drawing.id)
        if (!one) all.drawings.splice(Math.min(at, all.drawings.length), 0, (one = { ...drawing, pictures: [] }))
        one.pictures = [...one.pictures, picture].sort((a, b) => a.n - b.n)
        refs.unshift(refOf(one, picture))
      }
      return refs
    })
  }
}
