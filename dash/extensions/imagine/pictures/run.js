// run.js: the pictures that a run of Forge changed, or one task of it: which they are, what each weighs, and each of them
// as it was where the run began and as it is where its work stands (the kit's run-files.js, by the actions of the manifest).
import { bothOf, changesOf, read } from '../~kit/run-files.js'
import { smallOf } from './canvas.js'
import { bare, kindOf } from './project.js'

// What can have become of a picture, as a page says it.
export const HOW = { changed: 'Changed', new: 'New', moved: 'Moved', gone: 'Gone' }

const MANY = 60 // names that git is asked for at once: 64 KB of them can go in
const MOST = 16 * 1024 * 1024 // bytes of a picture that the app hands over
const TOGETHER = 6 // pictures that are read before the next are taken up
const WHOLE = 6 // pictures that are kept as they are, beside the small ones: those that were looked at last
const LARGE_FILE = /^version https:\/\/git-lfs\.github\.com\/spec\/v1\n[^]*^size (\d+)$/m // what Git LFS has in a file's place

const cannot = (words) => Object.assign(new Error(words), { kind: 'cannot' })

// nameOf is what git calls one side of a picture, before or after. null where there is none.
function nameOf({ from, was, to, path, how }, side) {
  if (side === 'before') return was && `${from}:${was}`
  return how === 'gone' ? null : `${to}:${path}`
}
const idOf = (one) => `${nameOf(one, 'before')} ${nameOf(one, 'after')}`
const forget = ({ before, after }) => [before, after].forEach((side) => side?.small && URL.revokeObjectURL(side.small))

// pictures are the files, but for one that went while its name came with another ending: that is the same picture, most
// often made lighter.
function pictures(files) {
  const went = new Map(files.filter(({ how }) => how === 'gone').map(({ path }) => [bare(path), path]))
  const list = files.map((one) => {
    const was = one.how === 'new' && went.get(bare(one.path))
    if (!was) return one
    went.delete(bare(one.path))
    return { ...one, was, how: 'changed' }
  })
  const left = new Set(went.values())
  return list.filter(({ how, path }) => how !== 'gone' || left.has(path))
}

// picturesOf are those of a run, and with a task its own: {goal, list: [{path, was, how, from, to}]}, how being one of HOW.
export const picturesOf = (bridge, about) => changesOf(bridge, about, pictures)

export class Changed {
  // about is {run, task}; came is told whenever there is more to see; most is the size that a picture has at most where it
  // is shown small.
  constructor(bridge, { run, task = '' }, { came = () => {}, most } = {}) {
    Object.assign(this, { bridge, run, task, came, most })
    this.goal = ''
    this.list = null // {path, was, how, from, to}, and before and after once they were looked at; null until it is known
    this.line = [] // those that wait to be read, for as long as reads goes on
    this.reads = null
    this.weights = new Map() // what git calls a picture -> its bytes
    this.whole = new Map() // the same -> its address on this page, or null while it is read
  }

  // load finds out which they are. What was seen of one stays: for good while its commits are the same, and after another
  // commit of the run until it was read anew.
  async load() {
    const { goal, list } = await picturesOf(this.bridge, this)
    await this.weigh(list.flatMap((one) => [nameOf(one, 'before'), nameOf(one, 'after')]).filter((name) => name && !name.includes('\n') && !this.weights.has(name)))
    const known = new Map((this.list ?? []).map((one) => [one.path, one]))
    this.goal = goal
    this.list = Object.keys(HOW).flatMap((how) => list.filter((one) => one.how === how)).map((one) => {
      const last = known.get(one.path)
      known.delete(one.path)
      if (!last) return one
      return idOf(last) === idOf(one) ? last : { ...one, before: last.before, after: last.after }
    })
    known.forEach(forget)
  }

  async weigh(names) {
    for (let at = 0; at < names.length; at += MANY) {
      const some = names.slice(at, at + MANY)
      const said = (await read(this.bridge, 'weights', { names: some.join('\n') }))?.split('\n') ?? []
      some.forEach((name, i) => /^\d+$/.test(said[i]) && this.weights.set(name, Number(said[i])))
    }
  }

  // weight is how many bytes one side has, or null where nobody knows.
  weight = (one, side) => this.weights.get(nameOf(one, side)) ?? null

  find = (path) => this.list?.find((one) => one.path === path || one.was === path) ?? null

  // look has some of them read, each once: before and after are {small, width, height} then, or {wrong}, which says why
  // there is nothing to see. All that ask while it goes on wait for the same end.
  look(some) {
    this.line.push(...some.filter((one) => !one.read && !this.line.includes(one)))
    this.reads ??= this.readAll().finally(() => {
      this.line = []
      this.reads = null
    })
    return this.reads
  }

  async readAll() {
    while (this.line.length) {
      const some = this.line.slice(0, TOGETHER)
      const last = some.map(({ before, after }) => ({ before, after }))
      await bothOf(some, (commit, path) => this.seen(`${commit}:${path}`), this.came)
      last.forEach(forget)
      for (const one of some) if (!this.list?.includes(one)) forget(one) // the run has gone on meanwhile
      this.line = this.line.filter((one) => !some.includes(one))
    }
  }

  async seen(name) {
    try {
      const picture = await createImageBitmap(await this.file(name)).catch(() => Promise.reject(cannot('This does not read as a picture.')))
      const { width, height } = picture
      const small = URL.createObjectURL(await smallOf(picture, this.most))
      picture.close()
      return { small, width, height }
    } catch (error) {
      if (error.kind !== 'cannot') throw error
      return { wrong: error.message }
    }
  }

  // file is a picture as git has it, a Blob.
  async file(name) {
    if (this.weights.get(name) > MOST) throw cannot('It is too heavy to show here.')
    const data = await read(this.bridge, 'picture', { at: name }, { base64: true })
    if (data === null) throw cannot('Git could not read it.')
    const bytes = Uint8Array.from(atob(data), (letter) => letter.charCodeAt(0))
    const [, large] = (bytes.length < 1024 && LARGE_FILE.exec(new TextDecoder().decode(bytes))) || []
    if (large) {
      this.weights.set(name, Number(large))
      throw cannot('Git LFS keeps it, outside of the repository.')
    }
    return new Blob([bytes], { type: `image/${kindOf(name).replace('jpg', 'jpeg')}` })
  }

  // address is where a page finds one side as it is, to show it large. Until it was read that is null.
  address(one, side) {
    const { whole } = this
    const name = nameOf(one, side)
    const there = whole.get(name)
    whole.delete(name)
    whole.set(name, there ?? null) // those that were asked for last are the last of them
    if (there === undefined) this.bring(name)
    return there ?? null
  }

  async bring(name) {
    const { whole } = this
    try {
      whole.set(name, URL.createObjectURL(await this.file(name)))
      for (const [old, address] of whole) {
        if (whole.size <= WHOLE) break
        whole.delete(old)
        if (address) URL.revokeObjectURL(address)
      }
      this.came()
    } catch {
      // The small one stays, or the words that say why there is none.
    }
  }

  // close gives back what the pictures take of the computer's memory.
  close() {
    this.list?.forEach(forget)
    for (const address of this.whole.values()) if (address) URL.revokeObjectURL(address)
    this.whole.clear()
    this.list = null
  }
}
