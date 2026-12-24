// album.js: small pictures that are kept in the extension's store, so that a page of them is there at once and nothing
// is drawn that was drawn before. They can all be drawn again: what does not fit goes.
import { filesOf } from '../doc/scene.js'
import { soon } from './soon.js'

// keyFor says what a kept picture is of: a file as it was changed last, on the ground of a theme.
export const keyFor = (one, back = '') => `${one.path} ${one.modified} ${back}`

// asImage is a small picture (small.js) as it is kept and shown.
export const asImage = ({ canvas, wrong, ...rest }) => ({ src: written(canvas), ...rest, ...(wrong ? { wrong } : {}) })

// written is a canvas as an address. WebKit writes no WebP and gives a PNG in its place, which is ten times as long.
function written(canvas) {
  const src = canvas.toDataURL('image/webp', 0.86)
  return src.startsWith('data:image/webp') ? src : canvas.toDataURL('image/jpeg', 0.86)
}

// leftOf goes with a picture of which not all is seen: what of its file does not read.
const leftOf = ([first, ...more]) => (first ? { left: `${first.where}: ${first.message}${more.length ? `, and ${more.length} more` : ''}` } : {})

// drawn takes a picture for an album: read gives { scene, problems }, and small draws the scene as an image. With it goes
// of which files it is, as they were before they were read (Library.which), and so whether it still shows what is there:
// shelf gives the Shelf that small reads from, which knows what they name beside them. wrong is why there is none.
export async function drawn(key, { read, small, library, shelf }) {
  const { now } = library
  const made = { key, of: {} }
  try {
    const { partsOf } = await shelf()
    const { scene, problems } = await read()
    const { problems: more = [], ...image } = await small(scene).catch((error) => ({ wrong: error.message }))
    return { ...made, ...image, ...leftOf([...problems, ...more]), of: library.which(filesOf(scene).flatMap(partsOf), now) }
  } catch (error) {
    return { ...made, wrong: error.message }
  }
}

const ROOM = 900_000 // letters that the pictures of one album take

export class Album {
  // name is the key in the store, which is the project's or, with scope global, one for all of them; most is how many are
  // kept.
  constructor(bridge, name, { most = 48, scope = 'project' } = {}) {
    Object.assign(this, { bridge, name, most, scope })
    this.all = {}
    this.fresh = new Set() // the ids of those that were put in here
    this.keep = soon(() => this.save(), 1500)
  }

  async load() {
    return (await this.bridge.store.get({ key: this.name, scope: this.scope }).catch(() => null))?.value ?? {}
  }

  // begin takes what is kept for the project that is open.
  async begin() {
    this.fresh.clear()
    this.all = await this.load()
  }

  // of is the picture of something: { key, src, … }, whatever its key says it is a picture of.
  of = (id) => this.all[id] ?? null

  put(id, made) {
    this.all = { ...this.all, [id]: made }
    this.fresh.add(id)
    this.keep()
  }

  // there says of an id whether what it is of is still there.
  there = () => true

  // save keeps them, beside those that another page has put in since.
  async save() {
    const others = await this.load()
    const own = Object.entries(this.all).filter(([id]) => this.fresh.has(id))
    const list = Object.entries({ ...others, ...Object.fromEntries(own) }).filter(([id]) => this.there(id))
    // The last ones are the newest.
    list.sort(([a], [b]) => this.fresh.has(a) - this.fresh.has(b))
    let room = ROOM
    const kept = list.slice(-this.most).reverse().filter(([, { src = '' }]) => (room -= src.length) > 0)
    this.all = { ...this.all, ...Object.fromEntries(kept.toReversed()) }
    await this.bridge.store.set({ key: this.name, scope: this.scope, value: Object.fromEntries(kept.toReversed()) }).catch(() => {}) // they are drawn again the next time
  }
}
