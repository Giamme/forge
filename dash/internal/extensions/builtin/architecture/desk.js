// desk.js: a project as the page and the AI's tools both work with it: its states, each read once; what two of them
// differ in; what its history says; and what people wrote of it. Nothing here draws.
import { Atlas } from './map/atlas.js'
import { Book } from './map/book.js'
import { changesOf, headline, wordsOf } from './map/compare.js'
import { turnsOf } from './map/together.js'
import { Git } from './read/git.js'
import { hash, Keep } from './read/keep.js'
import { isNear, nearLinks } from './read/near.js'
import { scan, stateOf } from './read/scan.js'
import { dirOf } from './read/resolve.js'

const STATES = 8 // held at once: a state of a large project takes some megabytes
const HEADLINES = 240 // kept in the store
const COMMITS = 500 // of which it is counted what changes together

// The branch others start from, by the name most projects give it.
const TRUNKS = ['dev', 'develop', 'main', 'master', 'trunk']

export class Desk {
  // bridge: the page's, or that of a call, which works in the project the call is about
  constructor(bridge) {
    this.bridge = bridge
    this.git = new Git(bridge)
    this.keep = new Keep(bridge.store)
    this.book = new Book(bridge)
    this.states = new Map()
    this.kept = null
  }

  // ---- what there is

  async open() {
    await this.book.read()
    this.names = null
  }

  // status is what is not committed yet: {branch, commit, files}.
  async status() {
    return (this.last = await this.git.status())
  }
  // refs are the branches and tags; trunk is the one the others start from.
  async refs({ fresh = false } = {}) {
    if (!this.names || fresh) this.names = await this.git.refs()
    return this.names
  }
  async trunk(except = '') {
    const refs = await this.refs()
    for (const kind of ['branch', 'remote']) {
      for (const name of TRUNKS) {
        const found = refs.find((ref) => ref.kind === kind && (kind === 'branch' ? ref.name : ref.name.slice(ref.name.indexOf('/') + 1)) === name)
        if (found && found.name !== except && !(kind === 'remote' && name === except)) return found
      }
    }
    return null
  }

  // ---- states

  // state reads the project at a commit; with now, as it stands on the disk. The same state is the same object.
  async state(commit, { now = false, work, signal } = {}) {
    const { aliases } = this.book.data
    const aka = JSON.stringify(aliases)
    if (!now) {
      const name = `${commit} ${aka}`
      let asked = this.states.get(name)
      if (!asked) {
        asked = scan({ git: this.git, keep: this.keep, commit, aliases, work, signal })
        asked.catch(() => this.states.delete(name))
      }
      // The one asked for last is the last to go.
      this.states.delete(name)
      this.states.set(name, asked)
      if (this.states.size > STATES) this.states.delete(this.states.keys().next().value)
      return asked
    }
    const status = await this.status()
    if (!status.commit) return null
    if (!status.files.length) return this.state(status.commit, { work, signal })
    const state = await scan({ git: this.git, keep: this.keep, commit: status.commit, now: status, aliases, work, signal })
    // Nothing was written since: what was made of it stands.
    if (this.lastNow?.sign === state.sign && this.lastNow.aka === aka) return this.lastNow.state
    this.lastNow = { sign: state.sign, aka, state }
    return state
  }

  // resolve leads what one asks for to a commit: a branch, a tag, a commit, or 'now' for the disk.
  async resolve(ref) {
    if (ref === 'now') return { commit: (await this.status()).commit, now: true }
    const commit = await this.git.commit(ref)
    if (!commit) throw new Error(`This project has no commit, branch or tag ${ref}`)
    return { commit, now: false }
  }

  // between reads two states, what moved from one to the other, and how many lines came and went in each file. Of a branch the comparison begins where it left
  // the other, unless direct is set.
  async between({ from, to, direct = false, work, signal }) {
    const two = await this.resolve(to)
    const start = await this.resolve(from)
    const one = direct || start.now ? start.commit : ((await this.git.base(start.commit, two.commit)) ?? start.commit)
    const [before, after, changed] = [await this.state(one, { signal, work }), await this.state(two.commit, { now: two.now, work, signal }), await this.git.changed(one, two.now ? null : two.commit)]
    const sizes = new Map(changed.map(({ path, more, less }) => [path, [more, less]]))
    const moved = new Map(changed.filter((file) => file.state === 'moved').map((file) => [file.from, file.path]))
    if (two.now) for (const { path, from: old } of this.last.files) if (old) moved.set(old, path)
    return { one, two: two.commit, now: two.now, before, after, moved, sizes }
  }

  // atlas makes the parts and links of a state, or of two.
  atlas({ after, before = null, moved, sizes, tests = false, packages = false, name = '' }) {
    return new Atlas({ after, before, moved, sizes, book: this.book.data, tests, packages, name })
  }

  // near reads what the files of one folder use of each other where that needs no import, and adds it to the state.
  // It answers whether there was something new.
  async near(state, folder) {
    state.nearRead ??= new Set()
    if (state.nearRead.has(folder)) return false
    state.nearRead.add(folder)
    const files = [...state.files.values()].filter(({ path }) => dirOf(path) === folder && isNear(path))
    if (files.length < 2) return false
    // Kept by the contents of all of them: the links are between names in one folder.
    const name = `near ${files.every(({ blob }) => blob) ? hash(files.map(({ path, blob }) => `${path.slice(folder.length)} ${blob}`).join()) : ''}`
    let links = name.length > 5 ? this.keep.get(name) : null
    if (!links) {
      const texts = new Map()
      const blobs = files.filter(({ blob }) => blob)
      const plain = files.filter(({ blob }) => !blob).map(({ path }) => path)
      const paths = new Map()
      for (const { path, blob } of blobs) paths.get(blob)?.push(path) ?? paths.set(blob, [path])
      await this.git.blobs([...new Map(blobs.map((file) => [file.blob, file])).values()], (blob, text) => paths.get(blob).forEach((path) => texts.set(path, text)))
      if (plain.length) for (const [path, text] of await this.git.now(plain)) texts.set(path, text)
      links = nearLinks([...texts].map(([path, text]) => ({ path: path.slice(folder ? folder.length + 1 : 0), text })))
      if (name.length > 5) {
        this.keep.set(name, links)
        this.keep.save()
      }
    }
    const full = (path) => (folder ? `${folder}/${path}` : path)
    state.near = [...(state.near ?? []), ...links.map(({ from, to, at }) => ({ from: full(from), to: full(to), at }))]
    return links.length > 0
  }
  // wantsNear tells whether a folder holds files that may use each other without an import, and was not looked into.
  wantsNear(state, folder) {
    if (!state || state.nearRead?.has(folder)) return false
    let count = 0
    for (const { path } of state.files.values()) if (dirOf(path) === folder && isNear(path) && ++count > 1) return true
    return false
  }

  // history says how often each file changed in the last commits, and which change together.
  async history() {
    const { commit } = this.last ?? (await this.status())
    if (!commit) return null
    if (this.kept?.commit !== commit) this.kept = { commit, turns: turnsOf(await this.git.together(commit, COMMITS)) }
    return this.kept.turns
  }

  // aliased leads the imports again with what people said certain names stand for; nothing is read.
  aliased(state) {
    return stateOf({ ...state, aliases: this.book.data.aliases })
  }

  // ---- what a branch, a run or a commit does, in a few words

  // told answers {words, bad, count} for two commits: from the store when they were compared before.
  async told({ from, to, direct, signal }) {
    const [start, two] = [await this.resolve(from), await this.resolve(to)]
    const one = direct ? start.commit : ((await this.git.base(start.commit, two.commit)) ?? start.commit)
    const name = `${one.slice(0, 12)}..${two.commit.slice(0, 12)}`
    if (!two.now) {
      this.headlines ??= (await this.bridge.store.get({ key: 'headlines', scope: 'project' })).value ?? {}
      if (this.headlines[name]) return { ...this.headlines[name], one, two: two.commit }
    }
    const both = await this.between({ from: one, to: two.now ? 'now' : two.commit, direct: true, signal })
    const atlas = this.atlas(both)
    const said = tell(atlas)
    if (!two.now) {
      this.headlines[name] = said
      const names = Object.keys(this.headlines)
      for (const old of names.slice(0, Math.max(0, names.length - HEADLINES))) delete this.headlines[old]
      await this.bridge.store.set({ key: 'headlines', scope: 'project', value: this.headlines }).catch(() => {}) // a full store keeps none
    }
    return { ...said, one, two: two.commit }
  }

  // runPair is what a run changed: where it began, and where it stands. The branch it gathers its work on goes away
  // once that is merged; then the commit its review looked at says it. null when the repository knows none of them.
  async runPair(run) {
    const first = async (refs) => {
      for (const ref of refs) {
        const commit = ref ? await this.git.commit(ref) : null
        if (commit) return commit
      }
      return null
    }
    const { integration, final_review: review, run_id: id } = run
    const to = await first([id && `forge/${id}-integration`, integration?.accepted, review?.integration, review?.tip])
    const from = to && (await first([integration?.base, review?.base, run.base]))
    return from ? { from, to } : null
  }
}

// tell says a comparison in few words, and how it is to be marked.
export function tell(atlas) {
  const changes = changesOf(atlas)
  const [first] = changes
  return {
    words: headline(atlas, changes),
    ...(first && first.weight >= 40 && { first: wordsOf(atlas, first.say).slice(0, 200) }),
    bad: changes.filter((one) => one.tone === 'bad').length,
    good: changes.filter((one) => one.tone === 'good').length,
    count: changes.filter((one) => one.weight >= 40).length,
    files: atlas.root.changed,
  }
}
