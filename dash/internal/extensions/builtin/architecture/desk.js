// desk.js: a project as the page and the AI's tools both work with it: its states, each read once; what two of them
// differ in; what its history says; and what people wrote of it. Nothing here draws.
import { Atlas } from './map/atlas.js'
import { Book } from './map/book.js'
import { changesOf, headline, wordsOf } from './map/compare.js'
import { Found } from './map/found.js'
import { movesOf, Past } from './map/past.js'
import { joinedOf } from './map/specs.js'
import { joinsOf, nowIn } from './map/things.js'
import { tiesBoth } from './map/ties.js'
import { turnsOf } from './map/together.js'
import { Deep } from './read/deep.js'
import { Git, MOST_BYTES } from './read/git.js'
import { hash, Keep } from './read/keep.js'
import { isNear, nearBy } from './read/near.js'
import { planned } from './read/plan.js'
import { more, planOf, scan, stateOf } from './read/scan.js'
import { addedOf, Ran } from './read/ran.js'
import { codesOf, papersIn, specsOf } from './read/specs.js'
import { dirOf } from './read/resolve.js'

const STATES = 8 // held at once: a state of a large project takes some megabytes
const LARGE = 1_500 // files read, from which on what takes a while is done beside the page
const RECENT = 12_000_000 // letters of the files read last
const ALONG = 1_000_000 // bytes of those that are fetched along with others, as they may be asked for next
const HEADLINES = 240 // kept in the store
const HEADLINE = 2 // the form of them: what an older version kept is told anew
const STEPS = 200 // of a run's branch, in which one of its tasks is looked for
const COMMITS = 500 // of which it is counted what changes together
const FETCHED = 6000 // files git may have to fetch for a film
const LONG_AGO = 1_350_000 // bytes kept of what files said at earlier commits (map/past.js)

// The branch others start from, by the name most projects give it.
const TRUNKS = ['dev', 'develop', 'main', 'master', 'trunk']

export class Desk {
  // bridge: the page's, or that of a call, which works in the project the call is about; aside: who does what takes a
  // while beside the page (aside.js); states: how many it holds
  constructor(bridge, { aside = null, states = STATES } = {}) {
    this.bridge = bridge
    this.aside = aside
    this.most = states
    this.git = new Git(bridge)
    this.keep = new Keep(bridge)
    this.book = new Book(bridge)
    this.states = new Map()
    this.pairs = new Map()
    this.steps = new Map()
    this.ran = new Ran(this) // what the tests ran, by their reports
    this.recent = new Map() // the mark of a file's contents to its text
    this.kept = null
    this.plan = null // which files of a very large project are read (scan.js: planOf), the same in all its states
    this.also = new Set() // and those that somebody looked at since, whatever the plan says
  }

  // lend has the desk work through another bridge from now on: that of the call it is asked by.
  lend(bridge) {
    this.bridge = bridge
    this.git.forge = bridge
    this.keep.bridge = bridge
    this.book.bridge = bridge
  }

  // usual is the version one sees first; locked says why nothing can be written of it, '' where it can.
  get usual() {
    return 'now'
  }
  get locked() {
    return ''
  }
  // sign is what of the map file decides how the project is read: with another one it is read anew.
  get sign() {
    return JSON.stringify(this.book.data.aliases)
  }
  // reread takes in what somebody wrote of it since; it answers whether something was.
  reread() {
    this.ran.again()
    return this.book.read()
  }
  // before are the last commits that led to what a comparison ends with.
  before({ two, plan }, count) {
    return plan ? [] : this.git.history(two, 0, count)
  }

  // ---- what there is

  async open() {
    this.ran.again()
    await this.book.read()
    this.names = null
    this.said = null
  }
  // mapped tells whether somebody has had this project read before: then it is quickly read again.
  async mapped() {
    if (!this.keep.all.size) this.keep.forget() // it may be there by now
    await this.keep.load()
    return this.keep.all.size > 0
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
        const found = refs.find((ref) => ref.kind === kind && plain(ref) === name)
        if (found && found.name !== except && !(kind === 'remote' && name === except)) return found
      }
    }
    return null
  }

  // ---- states

  // state reads the project at a commit; with now, as it stands on the disk. The same state is the same object. sketch
  // hears of its files by their names when it takes a while to read them.
  async state(commit, { now = false, work, signal, sketch } = {}) {
    const { aliases } = this.book.data
    const aka = JSON.stringify(aliases)
    const how = { ...this.reading, work, signal, sketch }
    if (!now) {
      const name = `${commit} ${aka}`
      let asked = this.states.get(name)
      if (!asked) {
        asked = scan({ ...how, commit, like: this.last?.commit })
        asked.catch(() => this.states.delete(name))
      }
      // The one asked for last is the last to go.
      this.states.delete(name)
      this.states.set(name, asked)
      if (this.states.size > this.most) this.states.delete(this.states.keys().next().value)
      return asked
    }
    const status = await this.status()
    if (!status.commit) return null
    if (!status.files.length) return this.state(status.commit, { work, signal, sketch })
    const state = await scan({ ...how, commit: status.commit, now: status })
    // Nothing was written since: what was made of it stands.
    if (this.lastNow?.sign === state.sign && this.lastNow.aka === aka) return this.lastNow.state
    this.lastNow = { sign: state.sign, aka, state }
    return state
  }

  // reading is what every state of this project is read with.
  get reading() {
    return { git: this.git, keep: this.keep, aliases: this.book.data.aliases, plan: (paths) => (this.plan ??= planOf(paths)), also: this.also, looks: this.aside?.looks }
  }
  // more reads files of some states that were there by their names only. It answers whether there were any.
  async more(states, paths, { work, signal } = {}) {
    const news = []
    for (const state of states.filter(Boolean)) news.push(await more({ ...this.reading, state, paths, work, signal }))
    for (const path of paths) this.also.add(path)
    return news.some(Boolean)
  }
  // even has two states read as far as each other, and all that lies between them: else what was not read in one of them
  // would look new, or gone.
  async even(before, after, changed, { work, signal } = {}) {
    if (!before.unread && !after.unread) return
    const only = (one, other) => [...one.facts].filter(([path, said]) => !said.unread && other.facts.get(path)?.unread).map(([path]) => path)
    await this.more([before], [...changed.map(({ from, path }) => from ?? path), ...only(after, before)], { work, signal })
    await this.more([after], [...changed.map(({ path }) => path), ...only(before, after)], { work, signal })
  }

  // resolve leads what one asks for to a commit: a branch, a tag, a commit, or 'now' for the disk. A branch that only a
  // remote has goes by its own name too.
  async resolve(ref) {
    if (ref === 'now') return { commit: (await this.status()).commit, now: true }
    const commit = (await this.git.commit(ref)) ?? (await this.refs()).find((one) => one.kind === 'remote' && plain(one) === ref)?.commit
    if (!commit) throw new Error(`This project has no branch, tag or commit ${ref}. One that only a remote has must be fetched first.`)
    return { commit, now: false }
  }

  // between reads two states, what moved from one to the other, and how many lines came and went in each file. Of a
  // branch the comparison begins where it left the other, unless direct is set.
  async between({ from, to, direct = false, plan = null, work, signal }) {
    if (plan) return this.meant({ plan, from, work, signal })
    const two = await this.resolve(to)
    const start = await this.resolve(from)
    const one = direct || start.now ? start.commit : ((await this.git.base(start.commit, two.commit)) ?? start.commit)
    // First what differs: where this clone left old files on its server, git fetches with that all that is needed.
    const [changed, before, after] = [await this.git.changed(one, two.now ? null : two.commit), await this.state(one, { signal, work }), await this.state(two.commit, { now: two.now, work, signal })]
    await this.even(before, after, changed, { work, signal })
    const { moved, sizes } = movesOf(changed)
    if (two.now) for (const { path, from: old } of this.last.files) if (old) moved.set(old, path)
    return { one, two: two.commit, now: two.now, before, after, moved, sizes }
  }

  // meant is a plan against what there is: the project as it would be with it (read/plan.js).
  async meant({ plan, from = this.usual, work, signal }) {
    const { commit, now } = await this.resolve(from)
    const before = await this.state(commit, { now, work, signal })
    const { state: after, moved } = planned(before, plan)
    return { one: commit, two: after.commit, now: false, before, after, moved, sizes: new Map(), plan }
  }

  // past is the project's life up to a commit, its stops chosen and not yet read (map/past.js). The same life is the
  // same object: what was read of it stays.
  async past(commit) {
    const aka = JSON.stringify(this.book.data.aliases)
    if (this.life?.commit !== commit || this.life.aka !== aka) {
      this.keepsPast ??= new Keep(this.bridge, { name: 'past', most: LONG_AGO, under: this.keep })
      this.keepsPast.bridge = this.bridge
      const past = new Past({ ...this.reading, keep: this.keepsPast, commit })
      const life = (this.life = { commit, aka })
      life.past = Promise.all([this.refs(), this.state(commit)]).then(async ([refs, state]) => {
        // Of each stop git fetches what differs from a later one: so what this clone left of the last one on its server
        // comes first, unless that is very much. Where it can't be had, the film goes by the names of files.
        const away = [...state.facts.keys()].filter((path) => state.facts.get(path).unread && state.all.get(path)?.away)
        if (away.length && away.length <= FETCHED) await this.more([state], away).catch(() => {})
        await past.plan({ refs, size: state.files.size - state.unread })
        return past
      })
      life.past.catch(() => this.life === life && (this.life = null))
    }
    return this.life.past
  }

  // atlas makes the parts and links of a state, or of two.
  atlas({ after, before = null, moved, sizes, plan = null, tests = false, packages = false, name = '' }) {
    const { words: book } = this
    // What a plan says of a part that is to come stands on the map as if it were written there.
    const about = Object.fromEntries((plan?.add ?? []).filter((one) => one.about).map((one) => [one.path, { about: one.about }]))
    return Object.assign(new Atlas({ after, before, moved, sizes, book: plan ? { ...book, parts: { ...about, ...book.parts } } : book, tests, packages, name }), { plan })
  }
  // words are what is said of the project on its map.
  get words() {
    return this.book.data
  }

  // near reads what the files of some folders use of each other where that needs no import, and adds it to the state.
  // It answers whether there was something new. All folders are read together: each time git is asked it takes a while.
  async near(state, folders) {
    const reading = (state.nearRead ??= new Map())
    const missing = [folders].flat().filter((folder) => !reading.has(folder))
    if (missing.length) {
      const work = this.nearOf(state, missing)
      for (const folder of missing) reading.set(folder, work)
    }
    const news = await Promise.all([folders].flat().map((folder) => reading.get(folder)))
    return !!missing.length && news.some(Boolean)
  }
  async nearOf(state, folders) {
    // Kept by the contents of all the files of a folder: the links are between names in one.
    const nameOf = (folder, files) => (files.every(({ blob }) => blob) ? `near ${hash(files.map(({ path, blob }) => `${path.slice(folder.length)} ${blob}`).join())}` : '')
    const groups = folders.map((folder) => ({ folder, files: this.nearIn(state).get(folder) ?? [] })).filter(({ files }) => files.length > 1)
    for (const one of groups) {
      one.name = nameOf(one.folder, one.files)
      one.said = one.name ? this.keep.get(one.name) : null
    }
    const missing = groups.filter(({ said }) => !said)
    if (missing.length) {
      const texts = await this.texts(state, missing.flatMap(({ files }) => files.map(({ path }) => path)))
      for (const one of missing) {
        const { folder, files, name } = one
        one.said = nearBy(files.filter(({ path }) => texts.has(path)).map(({ path }) => ({ path: path.slice(folder ? folder.length + 1 : 0), text: texts.get(path) })))
        if (name) this.keep.set(name, one.said)
      }
      this.keep.save()
    }
    state.nearKnown ??= new Set()
    const found = groups.flatMap(({ folder, said: { links } }) => {
      const full = (path) => (folder ? `${folder}/${path}` : path)
      state.nearKnown.add(folder)
      return links.map(({ from, to, at }) => ({ from: full(from), to: full(to), at }))
    })
    state.near = [...(state.near ?? []), ...found]
    return found.length > 0
  }
  // nearIn are the files of each folder that may use each other without an import.
  nearIn(state) {
    return (state.nearIn ??= Map.groupBy([...state.files.values()].filter(({ path }) => isNear(path)), ({ path }) => dirOf(path)))
  }
  // wantsNear tells whether a folder holds such files, and was not looked into.
  wantsNear(state, folder) {
    if (!state || state.nearRead?.has(folder)) return false
    const files = this.nearIn(state).get(folder) ?? []
    return files.length > 1 && files.every(({ path }) => this.within(state, path))
  }
  // within tells whether a file is to be had: not where this clone left it on a server that did not answer.
  within(state, path) {
    return !this.git.alone || !state?.all.get(path)?.away
  }

  // texts reads some files of a state: Map(path -> text). Those read last are held for a while: who asks for one soon
  // asks for it again, or for what stands beside it. next are files that may be asked for after them: where git has to be
  // asked anyway, as many of those come along as its answer has room for. It takes a while each time, for however few.
  async texts(state, paths, next = []) {
    const out = new Map()
    const files = paths.map((path) => state.all.get(path)).filter(Boolean)
    const blobs = Map.groupBy(files.filter(({ blob }) => blob), ({ blob }) => blob)
    const give = (blob, text) => {
      blobs.get(blob)?.forEach(({ path }) => out.set(path, text))
      this.recent.delete(blob)
      this.recent.set(blob, text)
    }
    const missing = [...blobs].filter(([blob]) => !this.recent.has(blob) || give(blob, this.recent.get(blob)))
    if (missing.length) {
      const wanted = new Map(missing.map(([blob, [first]]) => [blob, first]))
      let room = Math.min(ALONG, MOST_BYTES - (missing.reduce((sum, [, [{ size }]]) => sum + size, 0) % MOST_BYTES))
      for (const file of next.map((path) => state.all.get(path))) {
        if (!file?.blob || file.away || file.size > room || wanted.has(file.blob) || this.recent.has(file.blob)) continue
        wanted.set(file.blob, file)
        room -= file.size
      }
      const away = [...wanted.values()].filter((file) => file.away)
      if (away.length) await this.git.bring(state.commit, away)
      await this.git.blobs([...wanted.values()], give)
      let size = 0
      for (const text of this.recent.values()) size += text.length
      for (const [blob, text] of this.recent) {
        if (size <= RECENT) break
        this.recent.delete(blob)
        size -= text.length
      }
    }
    const plain = files.filter(({ blob }) => !blob).map(({ path }) => path)
    if (plain.length) for (const [path, text] of await this.git.now(plain)) out.set(path, text)
    return out
  }
  // textOf is one file of a state as it is written, null where there is none; diffOf the change of one in a comparison, then
  // being where it was.
  async textOf(state, path) {
    const blob = state.all.get(path)?.blob
    return (blob ? await this.git.blob(blob) : (await this.git.now([path])).get(path)) ?? null
  }
  diffOf({ one, two, now, plan }, path, then = path) {
    return plan ? '' : this.git.diff(one, now ? null : two, path, then)
  }
  // deep is what is in the files of a state, and how one gets from a function to the next (read/deep.js).
  deep(state) {
    return (state.deep ??= new Deep(state, {
      texts: (of, paths, next) => this.texts(of, paths, next),
      near: (of, folders) => this.near(of, folders),
    }))
  }

  // found are the ways through the code of a state that were followed so far (map/found.js).
  found(state) {
    const deep = this.deep(state)
    if (state.found?.deep !== deep) state.found = new Found(deep)
    return state.found
  }

  // insides reads what some files of a map hold, before and after, as the map takes it (map/things.js). With users it
  // also finds which functions of the project use what is in them; without, that is told by the names files take.
  async insides(atlas, paths, how) {
    await this.look(atlas, paths, how)
    return this.insidesNow(atlas, paths)
  }
  async look(atlas, paths, { users = false } = {}) {
    for (const side of ['before', 'after']) {
      if (!atlas[side]) continue
      const deep = this.deep(atlas[side])
      const own = paths.map((path) => atlas.files.get(path)?.[side]?.path).filter(Boolean)
      await deep.read(own)
      if (!users) continue
      for (const path of own) {
        await deep.worked([deep.all.get(path)])
        await deep.led((deep.all.get(path)?.uses ?? []).flat().filter((use) => use.path))
        await deep.users(path)
        await deep.offspring(path)
      }
    }
  }
  // insidesNow is the same for those that were read already; the others are left out.
  insidesNow(atlas, paths) {
    const out = new Map()
    for (const path of paths) {
      const sides = this.sides(atlas, path)
      if (!sides) continue
      for (const [side, { one, deep }] of Object.entries(sides)) sides[side].joins = joinsOf(deep, one, deep.found.get(one.path))
      out.set(path, sides)
    }
    return out
  }
  // sides are a file's insides before and after, { one, deep }; null while one of them was not read.
  sides(atlas, path) {
    const out = {}
    for (const side of ['before', 'after']) {
      const own = atlas[side] && atlas.files.get(path)?.[side]?.path
      if (!own) continue
      const deep = this.deep(atlas[side])
      const one = deep.all.get(own)
      if (one) out[side] = { one, deep }
      else if (!deep.all.has(own)) return null
    }
    return out.before || out.after ? out : null
  }

  // seek looks for who uses one thing of an opened file by its name, where very many use that file.
  async seek(atlas, { thing, one, old, was }) {
    const sides = [was !== 'gone' && [atlas.after, one, thing], was === 'gone' ? [atlas.before, one, thing] : old && [atlas.before, old.one, old.thing]].filter(Boolean)
    await Promise.all(sides.map(([state, { path }, { id }]) => this.deep(state).usersOf(path, id)))
  }
  // ties are what a thing of an opened file uses, and what uses it, by their own names (map/ties.js): of a comparison
  // with what came and went.
  ties(atlas, { thing, one, old, was }) {
    const side = (state, own, id) => ({ deep: this.deep(state), one: own, id })
    const now = was === 'gone' ? null : side(atlas.after, one, thing.id)
    const then = was === 'gone' ? side(atlas.before, one, thing.id) : old ? side(atlas.before, old.one, old.thing.id) : null
    return tiesBoth(now, then, (path, id) => {
      const at = atlas.nowAt(path)
      const sides = id && atlas.files.has(at) && this.sides(atlas, at)
      return [at, sides ? nowIn(sides)(id) : id]
    })
  }

  // covered is which lines of a state the tests ran, null where no report says it; added are the lines a comparison brings,
  // and bare those of them that no test ran.
  covered(state) {
    return this.ran.of(state)
  }
  added(atlas, compare, covered) {
    return addedOf(this, atlas, compare, covered)
  }
  bare(atlas, compare) {
    return this.ran.bare(atlas, compare)
  }

  // specs is what a state says the project is to do, joined with its code (map/specs.js): {specs, joined}, null where
  // there is no openspec folder.
  async specs(state) {
    if (!state) return null
    const said = this.words.specs ?? {}
    const sign = JSON.stringify(said)
    state.specs ??= this.specsIn(state)
    state.specs.catch(() => (state.specs = null))
    const read = await state.specs
    if (!read) return null
    if (read.sign !== sign) Object.assign(read, { sign, joined: joinedOf(read.specs, state, { said, found: read.found }) })
    return read
  }
  async specsIn(state) {
    const { read, past } = papersIn(state.all.keys(), (path) => state.all.get(path).size)
    if (!read.length && !past.length) return null
    const texts = await this.texts(state, read)
    const specs = specsOf(new Map(read.filter((path) => texts.has(path)).map((path) => [path, texts.get(path)])), past)
    const codes = specs ? codesOf(specs) : []
    return specs && { specs, found: codes.length ? await this.git.codes(state.now ? null : state.commit, codes) : [], sign: null, joined: null }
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
    return stateOf({ ...state, facts: state.own, aliases: this.book.data.aliases })
  }

  // ---- what a branch, a run or a commit does, in a few words

  // told answers {words, first, bad, good, count, files, one, two} for two commits, from the store when they were
  // compared before. With known it reads nothing: null when it is not kept.
  async told({ from, to, direct, signal }, { known = false } = {}) {
    const [start, two] = [await this.resolve(from), await this.resolve(to)]
    const one = direct ? start.commit : ((await this.git.base(start.commit, two.commit)) ?? start.commit)
    const name = `${one.slice(0, 12)}..${two.commit.slice(0, 12)}`
    const kept = two.now ? null : (await this.headlines())[name]
    if (kept || known) return kept ? { ...kept, one, two: two.commit } : null
    const said = await this.telling({ from: one, to: two.now ? 'now' : two.commit, direct: true }, { signal })
    if (!two.now) await this.keepHeadline(name, said)
    return { ...said, one, two: two.commit }
  }
  // telling works that out: of a large project beside the page, unless both states are here already.
  async telling(pair, { signal }) {
    const here = [pair.from, pair.to].every((commit) => this.states.has(`${commit} ${JSON.stringify(this.book.data.aliases)}`))
    if (!here && this.aside && (await this.mapped()) && this.keep.all.size > LARGE) {
      // The other desk begins with what this one kept.
      await this.keep.saving
      const said = await this.aside.told(this, pair, { signal })
      if (said) return said
    }
    return tell(this.atlas(await this.between({ ...pair, signal })))
  }
  // headlines are those kept, by '<one>..<two>'. The names, layers and rules people gave are in them, so with
  // another map file they are told anew.
  async headlines() {
    const sign = `${HEADLINE} ${hash(this.book.text ?? '')}`
    if (this.said?.sign !== sign) {
      const { value } = await this.bridge.store.get({ key: 'headlines', scope: 'project' })
      this.said = value?.sign === sign ? value : { sign, all: {} }
    }
    return this.said.all
  }
  async keepHeadline(name, said) {
    const { sign, all } = this.said
    this.said = { sign, all: { ...all, [name]: said } }
    // The extension's other pages keep some too. A full store keeps none.
    const kept = (value) => ({ sign, all: Object.fromEntries(Object.entries({ ...(value?.sign === sign && value.all), ...this.said.all }).slice(-HEADLINES)) })
    await this.bridge.store.update({ key: 'headlines', scope: 'project' }, kept).catch(() => {})
  }

  // run is all that forge knows of a run, by its key.
  async run(key) {
    const said = await this.bridge.runs.get({ run: key })
    return said.run && typeof said.run === 'object' ? said.run : said
  }
  // pairOf is runPair for a row of one of the app's lists, {run, status, branch}: a run whose branch stands where it
  // stood is not asked for again.
  async pairOf({ run, status, branch }) {
    const at = branch ? (await this.refs()).find((ref) => ref.name === branch)?.commit : ''
    const sign = `${status} ${at}`
    const known = this.pairs.get(run)
    if (known?.sign === sign) return known.pair
    const pair = await this.runPair(await this.run(run))
    this.pairs.set(run, { sign, pair })
    return pair
  }
  // pairFor is what a run changed, or one task of it, with a title; it says why when there is nothing to compare.
  async pairFor({ run, task }) {
    const one = await this.run(run)
    const pair = task ? await this.taskPair(one, task) : await this.runPair(one)
    if (!pair) throw Object.assign(new Error(task ? `The task ${task} has no commits here` : 'This run’s branch and commits are no longer in the repository'), { kind: 'gone' })
    if (pair.from === pair.to) throw Object.assign(new Error('Nothing is committed for this run yet'), { kind: 'early' })
    const branch = !task && `forge/${one.run_id}-integration`
    return {
      ...pair,
      title: task ? titlesOf(one).get(task) || task : one.goal || one.run_id,
      called: task ? ['before it', task] : [one.repo_branch || 'its start', 'the run'],
      ...(branch && one.repo_branch && (await this.refs()).some((ref) => ref.name === branch) && { branch, base: one.repo_branch }),
    }
  }
  // runPair is what a run changed: where it began, and where it stands. The branch it gathers its work on goes away
  // once that is merged; then the commit its review looked at says it. null when the repository knows none of them.
  async runPair(run) {
    const { integration, final_review: review } = run
    const to = await this.tipOf(run)
    const from = to && (await this.first([integration?.base, review?.base, run.base]))
    return from ? { from, to } : null
  }
  tipOf({ run_id: id, integration, final_review: review, held = [] }) {
    return this.first([id && `forge/${id}-integration`, integration?.accepted, review?.integration, review?.tip, ...held])
  }
  // taskPair is what one task of a run changed: the merge that brought it in, or what its own branch holds so far. A part
  // of a task that was split goes by its path, cart/cart-code: forge gathers the parts as a run of their own (sub), and
  // brings them into the task's branch once all are there.
  async taskPair(run, path) {
    const [task, ...part] = path.split('/')
    const branch = `forge/${run.run_id}/${task}`
    const tip = await this.tipOf(run)
    if (!tip) return null
    const merged = (await this.stepsTo(tip)).find((one) => one.parent && taskOf(one.about) === task)
    if (part.length) {
      const { sub, tasks } = run.tasks?.find(({ id }) => id === task)?.decomposition ?? {}
      return sub ? this.taskPair({ run_id: sub.run_id, tasks, held: [branch, merged && `${merged.commit}^2`] }, part.join('/')) : null
    }
    if (merged) return { from: merged.parent, to: merged.commit, direct: true }
    const own = await this.first([branch])
    return own && own !== tip ? { from: tip, to: own } : null
  }
  // stepsTo are the last commits that led to one, kept while the tasks of a run are asked for one after the other.
  async stepsTo(commit) {
    let known = this.steps.get(commit)
    if (!known) {
      known = this.git.history(commit, 0, STEPS)
      known.catch(() => this.steps.delete(commit))
    }
    this.steps.delete(commit)
    this.steps.set(commit, known)
    if (this.steps.size > 6) this.steps.delete(this.steps.keys().next().value)
    return known
  }
  // pullPair is what a branch brings to another one, as a pull request does: {branch, base, commit, pull, title}. The
  // commit says which state of it is meant. Where this clone has none of it, or only an older state, the answer has
  // away: the remote and the ref that would bring it.
  async pullPair({ branch = '', base = '', commit = '', pull = 0, title = '' }) {
    const refs = await this.refs({ fresh: true })
    // What a remote has of a branch is what others see of it.
    const named = (name) => ['remote', 'branch'].map((kind) => refs.find((ref) => ref.kind === kind && plain(ref) === name)).find(Boolean)
    const trunk = await this.trunk(branch)
    const over = named(base) ?? (trunk && named(plain(trunk)))
    if (!over) throw new Error('No branch here is called dev, main or master, so there is nothing to compare it with.')
    const known = commit && (await this.git.commit(commit))
    const to = known ? (refs.find((ref) => ref.commit === known && plain(ref) === branch)?.name ?? known) : named(branch)?.name
    const pair = {
      title: title || branch || (pull ? `Pull request #${pull}` : commit.slice(0, 7)),
      ...(to && { id: `pull ${to} ${over.name}`, icon: pull ? 'git-pull-request' : 'git-branch', from: over.name, to, called: [plain(over), branch || to.slice(0, 7)], branch, base: plain(over), ...(pull && { pull }) }),
    }
    if (known || (to && !commit)) return pair
    const remotes = [...new Set(refs.filter((ref) => ref.kind === 'remote').map((ref) => ref.name.split('/')[0]))]
    const remote = remotes.includes('origin') ? 'origin' : remotes[0]
    if (!remote && !to) throw new Error(`${pair.title} is not in this clone, and it knows no remote to fetch it from.`)
    return remote ? { ...pair, away: { remote, ref: pull ? `pull/${pull}/head` : branch } } : pair
  }
  // first is the commit of the first of some names that leads to one.
  async first(names) {
    const refs = await this.refs()
    for (const name of names) {
      const commit = name ? (refs.find((ref) => ref.name === name && ref.kind === 'branch')?.commit ?? (await this.git.commit(name))) : null
      if (commit) return commit
    }
    return null
  }
}

// plain is a branch's own name, without that of the remote that has it.
export const plain = ({ kind, name }) => (kind === 'remote' ? name.slice(name.indexOf('/') + 1) : name)

// runsHere are forge's runs of the project at a folder. The folder that a run was started in may be another one: a folder
// inside, a worktree, or on Windows the same one in the system's own spelling.
export const runsHere = (runs, root) => runs.filter((run) => (run.repo_root ?? run.repo) === root && !run.removed)

// titlesOf are the titles of a run's tasks, by their ids, and of the parts of those that were split, by their paths.
export const titlesOf = ({ tasks }, over = '') =>
  new Map((Array.isArray(tasks) ? tasks : []).flatMap(({ id, title, decomposition }) => [[over + id, over && title === id ? over + id : title], ...titlesOf(decomposition ?? {}, `${over}${id}/`)]))

// taskOf is the task, or what else, a merge took in, by the words git or forge gave it; '' for a plain commit.
export function taskOf(about) {
  const [, group, one, branch] = /^forge: merge (?:group \S+ \(([^)]+)\)|(\S+))|^Merge (?:remote-tracking )?(?:branch|pull request) '?([^' ]+)'?/.exec(about) ?? []
  return group ?? one ?? branch?.replace(/^forge\/[^/]+\//, '') ?? ''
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
