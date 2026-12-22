// takes.js: drawings that are no files yet: what the tracer, a model on this computer or an AI drew, kept until one is
// put into the project or thrown away. Every page of the extension sees the same ones.
const PLACE = { key: 'takes', scope: 'project' }
const MOST = 60
const ROOM = 3_000_000 // characters
const DAY = 86_400_000 // ms that one which was thrown away can be had back

const fresh = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`

// A take is {id, when, text, title, folder (where it is to go), engine: tracer | model | ai | run, by, from (the picture's
// path, or its name), about (the words it was made from), request (the id of what was asked for, asks.js), settings (what
// the tracer or the model was told), tokens, seconds and why (of the model: how much it wrote, how long that took, and
// what ended it early), kept (the path it was put at), gone (when it was thrown away)}.
export class Takes {
  constructor(bridge) {
    this.bridge = bridge
    this.all = [] // with those that were thrown away not long ago
    this.busy = Promise.resolve()
  }

  get list() {
    return this.all.filter((take) => !take.gone)
  }

  async load() {
    const { found, value } = await this.bridge.store.get(PLACE)
    this.all = found && Array.isArray(value) ? value : []
    return this.list
  }

  // change has the list as it is now in its hands, whoever changed it last.
  change(work) {
    const run = this.busy.then(async () => {
      await this.load()
      const answer = work()
      // What was thrown away makes room first, then the oldest.
      let room = ROOM
      const recent = this.all.filter((take) => take.gone > Date.now() - DAY)
      const kept = new Set([...this.list, ...recent].slice(0, MOST).filter((take) => (room -= take.text.length) > 0))
      this.all = this.all.filter((take) => kept.has(take))
      await this.bridge.store.set({ ...PLACE, value: this.all })
      return answer
    })
    this.busy = run.catch(() => {})
    return run
  }

  // add puts new ones before all others, in the order they were given.
  add = (...takes) =>
    this.change(() => {
      const made = takes.map((take) => ({ id: fresh(), when: Date.now(), ...take }))
      this.all = [...made, ...this.all]
      return made
    })

  set = (id, fields) => this.change(() => void (this.all = this.all.map((take) => (take.id === id ? { ...take, ...fields } : take))))
  get = (id) => this.list.find((take) => take.id === id) ?? null

  remove = (...ids) =>
    this.change(() => {
      const gone = Date.now()
      this.all = this.all.map((take) => (ids.includes(take.id) && !take.gone ? { ...take, gone } : take))
    })

  // thrown says when something was thrown away last, 0 where nothing was; back has it here again, and answers with it.
  get thrown() {
    return Math.max(0, ...this.all.map((take) => take.gone ?? 0))
  }

  back = () =>
    this.change(() => {
      const { thrown } = this
      const back = this.all.filter((take) => take.gone && take.gone === thrown).map((take) => take.id)
      this.all = this.all.map(({ gone, ...take }) => (gone && gone !== thrown ? { ...take, gone } : take))
      return this.list.filter((take) => back.includes(take.id))
    })
}
