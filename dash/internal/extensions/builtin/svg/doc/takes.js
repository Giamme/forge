// takes.js: drawings that are no files yet: what the tracer, a model on this computer or an AI drew, kept until one is
// put into the project or thrown away. Every page of the extension sees the same ones.
const PLACE = { key: 'takes', scope: 'project' }
const MOST = 60
const ROOM = 3_000_000 // characters

const fresh = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

// A take is {id, when, text, title, engine: tracer | model | ai, by, from (the picture's path, or its name), about (the
// words or the settings it was made with), kept (the path it was put at)}.
export class Takes {
  constructor(bridge) {
    this.bridge = bridge
    this.list = []
    this.busy = Promise.resolve()
  }

  async load() {
    const { found, value } = await this.bridge.store.get(PLACE)
    this.list = found && Array.isArray(value) ? value : []
    return this.list
  }

  // change has the list as it is now in its hands, whoever changed it last.
  change(work) {
    const run = this.busy.then(async () => {
      await this.load()
      const answer = work()
      let room = ROOM
      this.list = this.list.slice(0, MOST).filter((take) => (room -= take.text.length) > 0)
      await this.bridge.store.set({ ...PLACE, value: this.list })
      return answer
    })
    this.busy = run.catch(() => {})
    return run
  }

  // add puts new ones before all others, in the order they were given.
  add = (...takes) =>
    this.change(() => {
      const made = takes.map((take) => ({ id: fresh(), when: Date.now(), ...take }))
      this.list = [...made, ...this.list]
      return made
    })

  set = (id, fields) => this.change(() => void (this.list = this.list.map((take) => (take.id === id ? { ...take, ...fields } : take))))
  remove = (...ids) => this.change(() => void (this.list = this.list.filter((take) => !ids.includes(take.id))))
  get = (id) => this.list.find((take) => take.id === id) ?? null
}
