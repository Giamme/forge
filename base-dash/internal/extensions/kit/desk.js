// desk.js: a project as an AI works on it. The background page of an extension answers the calls of its live tools for each
// project one after the other, on what it has read before. A Desk keeps that at hand, and puts it away once nobody has
// asked for it for a while: import { Desk } from './~kit/desk.js'.
//
//   const desk = new Desk(async (call, project, before) => (before ?? new Notes(project)).open(call))
//   forge.tools.handle('write', ({ name, text }, call) => desk.on(call, (notes) => notes.write(name, text)))
const IDLE = 300_000 // ms

export class Desk {
  // open answers what the tools of a project work with. before is what it answered for the call before, or null. close is
  // told of what is put away: for one that holds a worker, a model or a canvas.
  constructor(open, { idle = IDLE, close = () => {} } = {}) {
    Object.assign(this, { open, idle, close })
    this.places = new Map() // a project's root -> {busy, had, timer}
  }

  // on does some work in the project that a call is for, once the calls before it are done. What takes long and touches
  // nothing that they share is better done after it.
  async on(call, work) {
    const project = await call.project.get()
    if (!project) throw new Error('The app knows no project here.')
    const { root } = project
    const place = this.places.get(root) ?? { busy: Promise.resolve(), had: null, timer: 0 }
    this.places.set(root, place)
    const run = place.busy.then(async () => {
      clearTimeout(place.timer)
      try {
        place.had = await this.open(call, project, place.had)
        return await work(place.had)
      } finally {
        place.timer = setTimeout(() => {
          this.places.delete(root)
          if (place.had) this.close(place.had)
        }, this.idle)
      }
    })
    place.busy = run.catch(() => {})
    return run
  }
}

// inside is a path of the project as an AI says it: from the project's folder, with the disk's own path before it, or as if
// the project were all there is (/src/icons). For that one, has says whether the project has a folder at its top. A place
// outside the project throws.
export function inside(said, { root }, has = () => false) {
  const plain = (path) => String(path).trim().replaceAll('\\', '/')
  const [path, home] = [plain(said), plain(root).replace(/\/$/, '')]
  const here = `${path.toLowerCase()}/`.startsWith(`${home.toLowerCase()}/`)
  const own = (here ? path.slice(home.length) : path).replace(/^(\.?\/)+/, '').replace(/\/+$/, '')
  const parts = own.split('/')
  const absolute = !here && /^(\/|[a-z]:)/i.test(path)
  if (parts.includes('..') || (absolute && !has(parts[0]))) throw new Error(`${said} is not in the project, whose folder is ${root}.`)
  return own
}
