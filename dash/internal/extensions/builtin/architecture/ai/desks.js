// desks.js: the projects the background page works in, for the AI's tools and for what shows in the app's own pages. Each
// has a desk of its own, so what one call read serves the next. A call brings the bridge that works in its project, and
// lends it to the desk for as long as it runs: so of one project there is one call at a time.
import { Desk } from '../desk.js'

const IDLE = 300_000 // ms after which a project nobody asks about is put away

export class Desks {
  // aside does what takes a while beside the page (aside.js).
  constructor(aside = null) {
    this.aside = aside
    this.all = new Map() // a project's folder -> {desk, busy, idle}
  }

  // at does some work in the project of a call, once no other call is at it: work gets the desk and the project.
  async at(call, work) {
    const project = await call.project.get()
    if (!project) throw new Error('No project is picked: pick one in the app first.')
    const own = this.all.get(project.root) ?? { desk: new Desk(call, { aside: this.aside }), busy: Promise.resolve(), idle: 0 }
    this.all.set(project.root, own)
    const run = own.busy.then(async () => {
      clearTimeout(own.idle)
      own.desk.lend(call)
      try {
        // Its map file and its branches may be others by now.
        await own.desk.open()
        return await work(own.desk, project)
      } finally {
        own.idle = setTimeout(() => this.all.delete(project.root), IDLE)
      }
    })
    own.busy = run.catch(() => {})
    return run
  }
}
