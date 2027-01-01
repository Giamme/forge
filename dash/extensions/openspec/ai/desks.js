// desks.js: the projects as the background page knows them, for the app's own panels and for an AI: a desk for each, which
// stays a while. One call after the other has it, for each of them asks through a bridge of its own that ends with it.
import { Desk } from '../desk/desk.js'
import { FOLDER } from '../desk/folder.js'

const FRESH = 2000 // ms that what was read is taken as it is: the app asks for several things in one go
const IDLE = 10 * 60_000 // ms after which a desk that nobody asked is let go

// has says whether the project of a call uses OpenSpec, with one look and no git.
export const has = async (call) => {
  const project = await call.project.get()
  return !!project && !project.missing && !(await call.files.list({ folder: FOLDER, deep: false })).missing
}

export class Desks {
  constructor() {
    this.all = new Map() // project's id -> {desk, at, busy, idle}
  }

  // stale has each of them read anew what may be another by now, once somebody asks.
  stale() {
    for (const one of this.all.values()) one.at = 0
  }

  // at does some work at the desk of the project that a call is about, and answers with what came of it.
  async at(call, work) {
    const project = await call.project.get()
    if (!project) throw new Error('No project is picked: pick one in the app first.')
    if (project.missing) throw new Error(`The project’s folder is gone: ${project.root}`)
    const one = this.all.get(project.id) ?? { desk: new Desk(call), at: 0, busy: Promise.resolve(), idle: 0 }
    this.all.set(project.id, one)
    const done = one.busy.then(async () => {
      const { desk } = one
      clearTimeout(one.idle)
      desk.lend(call)
      try {
        if (!desk.ready) await desk.begin(project, { forge: call })
        else if (Date.now() - one.at > FRESH) await Promise.all([desk.look(), desk.ran(), desk.writer.read()])
        one.at = Date.now()
        if (desk.trouble) throw desk.trouble
        return await work(desk, project)
      } finally {
        one.idle = setTimeout(() => this.all.delete(project.id), IDLE)
      }
    })
    one.busy = done.catch(() => {})
    return done
  }
}
