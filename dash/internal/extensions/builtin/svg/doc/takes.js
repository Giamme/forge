// takes.js: drawings that are no files yet: what the tracer, a model on this computer or an AI drew, kept until one is
// put into the project or thrown away. Every page of the extension sees the same ones. The list of them is one value of
// the store; what is large, the text of each and the copy of the picture that it was drawn from, has values of its own.
const MOST = 60
const ROOM = 2_500_000 // characters, of the 5 MB that all projects share
const LONG = 1_000_000 // bytes that one value may have
const DAY = 86_400_000 // ms that one which was thrown away can be had back

const at = (key) => ({ key, scope: 'project' })
const LIST = at('takes')
const textOf = (id) => at(`takes/${id}`)
const copyOf = (id) => at(`takes/${id}/picture`)

const fresh = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`
const takesIn = (value) => (Array.isArray(value) ? value.filter((take) => typeof take?.id === 'string') : [])
// kept is a result as the list has it. One of before the texts had values of their own has no size, and goes on as it was.
const kept = ({ text, ...take }) => (take.size === undefined ? { ...take, text } : take)
const sizeOf = (take) => take.size ?? take.text.length

// A take is {id, when, text, title, folder (where it is to go), engine: tracer | model | ai | run, by, from (the picture's
// path, or its name), copied (that a copy of the picture is kept), about (the words it was made from), request (the id of
// what was asked for, asks.js), settings (what the tracer or the model was told), tokens, seconds and why (of the model:
// how much it wrote, how long that took, and what ended it early), rest (the id by which the model can go on with it, for a
// day: model/notes.js), size (of the text and the copy), kept (the path it was put at), gone (when it was thrown away)}.
export class Takes {
  constructor(bridge) {
    this.bridge = bridge
    this.all = [] // with those that were thrown away not long ago
    this.texts = new Map() // by id
    this.busy = Promise.resolve()
  }

  get list() {
    return this.all.filter((take) => !take.gone && take.text)
  }

  // turn does one thing with the results after another.
  turn(work) {
    const run = this.busy.then(work)
    this.busy = run.catch(() => {})
    return run
  }

  load = () =>
    this.turn(async () => {
      await this.read(takesIn((await this.bridge.store.get(LIST)).value))
      return this.list
    })

  // read takes a list as it is kept, and has the texts here that it does not say.
  async read(list) {
    await Promise.all(list.map(async ({ id, text }) => this.texts.has(id) || this.texts.set(id, text ?? (await this.bridge.store.get(textOf(id))).value ?? '')))
    this.all = list.map(this.whole)
  }

  whole = (take) => ({ ...take, text: take.text ?? this.texts.get(take.id) ?? '' })

  // change has the list as it is now in its hands, whoever changed it last. When another page was faster, work is done
  // again on what that one left.
  change = (work) => this.turn(() => this.alter(work))

  async alter(work) {
    let answer
    let left
    const all = await this.bridge.store.update(LIST, (value) => {
      const were = takesIn(value).map(this.whole)
      this.all = were
      answer = work()
      // What was thrown away makes room first, then the oldest.
      let room = ROOM
      const recent = this.all.filter((take) => take.gone > Date.now() - DAY)
      const stay = new Set([...this.all.filter((take) => !take.gone), ...recent].slice(0, MOST).filter((take) => (room -= sizeOf(take)) > 0).map((take) => take.id))
      left = were.filter((take) => !stay.has(take.id))
      return this.all.filter((take) => stay.has(take.id)).map(kept)
    })
    await this.read(all) // another page may have added some of them
    for (const { id, copied } of left) {
      this.texts.delete(id)
      await this.bridge.store.remove(textOf(id))
      if (copied) await this.bridge.store.remove(copyOf(id))
    }
    return answer
  }

  // add puts new ones before all others, in the order they were given. picture is an address that holds a copy of the
  // picture that one was drawn from. instead is the rest that the model went on with: the result that had it goes, or only
  // has it no more where it is in the project.
  add = (...takes) =>
    this.turn(async () => {
      const made = []
      const on = new Set()
      for (const { picture, instead, ...take } of takes) {
        if (instead) on.add(instead)
        const one = { id: fresh(), when: Date.now(), ...take, ...(picture && { copied: true }), size: take.text.length + (picture?.length ?? 0) }
        await this.put(textOf(one.id), one.text)
        if (picture) await this.put(copyOf(one.id), picture)
        this.texts.set(one.id, one.text)
        made.push(one)
      }
      const others = (take) => (!on.has(take.rest) ? take : take.kept ? { ...take, rest: undefined } : [])
      await this.fit(() => this.alter(() => void (this.all = [...made, ...this.all.flatMap(others)])))
      return made
    })

  put(where, value) {
    if (new TextEncoder().encode(JSON.stringify(value)).length > LONG) throw new Error('It is too large to wait among the results: add it to the project')
    return this.fit(() => this.bridge.store.set({ ...where, value }))
  }

  // fit does what takes room in the store. That is one for all projects: where it is full, results of this one make room.
  async fit(work) {
    for (;;) {
      try {
        return await work()
      } catch (error) {
        if (error.kind !== 'too_large') throw error
        if (!(await this.alter(() => this.part()))) throw new Error('There is no room for more results: throw some away in your other projects', { cause: error })
      }
    }
  }

  // part lets go of the result that was thrown away the longest ago, or of the oldest. It says whether there was one.
  part() {
    const one = this.all.filter((take) => take.gone).sort((a, b) => a.gone - b.gone)[0] ?? this.all.at(-1)
    this.all = this.all.filter((take) => take !== one)
    return !!one
  }

  // picture is an address that holds the copy of the picture that a result was drawn from, or null.
  picture = async (take) => take.picture ?? (await this.bridge.store.get(copyOf(take.id))).value ?? null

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
