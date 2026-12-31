// desks.js: the projects the background page works in, for the AI's tools and for what shows in the app's own pages. Each
// has a desk of its own, so what one call read serves the next. A call brings the bridge that works in its project, and
// lends it to the desk for as long as it runs: so of one project there is one call at a time.
import { Desk } from '../desk.js'
import { SystemDesk, systemsOf } from '../system.js'

const IDLE = 300_000 // ms after which a project nobody asks about is put away

export class Desks {
  // aside does what takes a while beside the page (aside.js); forge is the page's own bridge, for the other projects of a
  // system.
  constructor(aside = null, forge = null) {
    this.aside = aside
    this.forge = forge
    this.all = new Map() // a project's folder -> {desk, busy, idle}
  }

  // at does some work in the project of a call, once no other call is at it: work gets the desk and the project. With
  // system it is the system that the project belongs to, by the name of that.
  async at(call, work, { system = !!call.system } = {}) {
    const project = await call.project.get()
    if (!project) throw new Error('No project is picked: pick one in the app first.')
    const [found] = system ? await systemsOf(this.bridge(call), project) : []
    if (system && !found) throw new Error('This project belongs to no system yet. A system is several repositories on one map: set_system makes one.')
    const key = found ? `${found.home.root}\n${project.root}` : project.root
    const lent = found && found.home.root !== project.root ? this.forge.for(found.home) : call
    const make = () => (found ? new SystemDesk(this.bridge(call), { home: found.home, from: project, bridge: lent, aside: this.aside }) : new Desk(call, { aside: this.aside }))
    const own = this.all.get(key) ?? { desk: make(), busy: Promise.resolve(), idle: 0 }
    this.all.set(key, own)
    const run = own.busy.then(async () => {
      clearTimeout(own.idle)
      own.desk.lend(lent)
      try {
        // Its map file and its branches may be others by now.
        await own.desk.open()
        return await work(own.desk, found ? { ...project, name: own.desk.title } : project)
      } finally {
        own.idle = setTimeout(() => this.all.delete(key), IDLE)
      }
    })
    own.busy = run.catch(() => {})
    return run
  }
  // bridge is what a system reads its repositories through: the page's own bridge, which goes to any project.
  bridge(call) {
    return this.forge ?? call
  }
}
