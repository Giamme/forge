// system.js: several repositories as one project, for the page and the AI's tools: a desk like that of one project
// (desk.js), whose states are those of its repositories joined (read/join.js). Which ones they are, and what is said of
// them together, stands in docs/architecture/system.json of the one that keeps the system. Each is read where the person
// has it as a project of the app; one that is not there is left out, and said to be.
import { Desk, plain, tell } from './desk.js'
import { Book, FOLDER, SYSTEM, tidy } from './map/book.js'
import { joined } from './read/join.js'
import { hash } from './read/keep.js'

export const SHARED = 'shared' // each repository at the branch its others start from
const HELD = 3 // states of each repository, held at once
const HANDS = 3 // repositories read side by side
const TRUNKS = ['dev', 'develop', 'main', 'master', 'trunk']

const headOf = (path) => path.slice(0, path.indexOf('/'))
const restOf = (path) => path.slice(path.indexOf('/') + 1)

// repoOf is a repository's name by the address it was cloned from, without who cloned it: git@github.com:tea/shop.git and
// https://token@github.com/tea/shop are github.com/tea/shop; '' for one on this computer.
export function repoOf(url) {
  const [, host, path] = /^(?:[a-z][a-z+.-]*:\/\/)?(?:[^@/\s]+@)?([\w.-]+\.[\w-]+)(?::\d+(?=\/))?[:/]\/?(.+?)(?:\.git)?\/*$/i.exec(url.trim()) ?? []
  return host && !/^[./~]|^[a-z]:[\\/]/i.test(url.trim()) ? `${host}/${path}`.toLowerCase() : ''
}

// Which repository each folder is a clone of changes seldom: it is asked for once while the page is open.
const REPOS = new Map()
async function repoAt(forge, project) {
  if (!REPOS.has(project.root)) {
    const asked = forge
      .for(project)
      .act('remotes')
      .then(({ stdout }) => {
        const all = new Map(stdout.split('\n').map((line) => /^remote\.(.+)\.url (.+)$/.exec(line)).filter(Boolean).map(([, name, url]) => [name, repoOf(url)]))
        return all.get('origin') || [...all.values()].find(Boolean) || ''
      })
    asked.catch(() => REPOS.delete(project.root))
    REPOS.set(project.root, asked)
  }
  return (await REPOS.get(project.root).catch(() => '')) || `folder/${baseOf(project.root).toLowerCase()}`
}
const baseOf = (root) => root.split(/[\\/]/).filter(Boolean).pop() ?? root

// inTurn does some work for each of a list, a few side by side: the app answers an extension so many calls at a time.
async function inTurn(list, work, hands = HANDS) {
  const out = []
  const line = list.entries()
  await Promise.all(
    Array.from({ length: hands }, async () => {
      for (const [i, one] of line) out[i] = await work(one, i)
    }),
  )
  return out
}

// clonesOf are the app's projects by the repository they are clones of: Map(repo -> [project]).
export async function clonesOf(forge) {
  const { projects } = await forge.projects.list()
  const there = projects.filter((one) => !one.missing)
  const repos = await inTurn(there, (one) => repoAt(forge, one))
  const out = new Map()
  there.forEach((one, i) => out.get(repos[i])?.push(one) ?? out.set(repos[i], [one]))
  return out
}

// systemsOf are the systems that a project belongs to: [{home, repo, title, members, own}], home being the project that
// keeps it, and own whether that is this one; its own comes first. Of several clones of a repository that keeps one, the
// picked one counts, or the first.
export async function systemsOf(forge, project) {
  const clones = await clonesOf(forge)
  const own = [...clones].find(([, all]) => all.some(({ root }) => root === project.root))?.[0]
  const homes = [...clones].map(([repo, all]) => ({ repo, home: all.find(({ root }) => root === project.root) ?? all[0] }))
  const found = await inTurn(homes, async ({ repo, home }) => {
    const said = await forge
      .for(home)
      .files.read({ folder: FOLDER, path: SYSTEM })
      .then(({ text }) => tidy(JSON.parse(text)), () => null)
    return said?.members.length && (home.root === project.root || said.members.some((one) => one.repo === own)) ? { home, repo, title: said.title || home.name, members: said.members, own: home.root === project.root } : null
  })
  return found.filter(Boolean).sort((a, b) => b.own - a.own || (a.title < b.title ? -1 : 1))
}

// foldersFor names the folders some repositories have on the map: by what they are called, without what most of them begin
// with, tea-tools-pay is pay, and never two alike.
export function foldersFor(repos, taken = []) {
  let names = repos.map((repo) => repo.split('/').pop())
  for (;;) {
    const starts = names.map((name) => /^[^-_.]+[-_.](?=.)/.exec(name)?.[0] ?? '')
    const [most] = [...Map.groupBy(starts.filter(Boolean), (start) => start)].sort((a, b) => b[1].length - a[1].length)
    if (!most || most[1].length < 2 || most[1].length < names.length / 2) break
    names = names.map((name, i) => (starts[i] === most[0] ? name.slice(most[0].length) : name))
  }
  const out = []
  for (const name of names) {
    let id = name
    for (let n = 2; [...taken, ...out].includes(id); n++) id = `${name}-${n}`
    out.push(id)
  }
  return out
}

export class SystemDesk extends Desk {
  // forge: the page's bridge, for all projects; bridge: that of the project which keeps the system, home; from: the project
  // one looks at it from, whose clone counts where there are several
  constructor(forge, { home, from = home, bridge = forge.for(home), aside = null } = {}) {
    super(bridge, { aside })
    Object.assign(this, { forge, home, from, system: true, book: new Book(bridge, { file: SYSTEM }) })
    this.desks = new Map() // a repository to {desk, project}
    this.members = [] // [{id, repo, ref, project, desk}], project and desk being null for one that is not here
    this.git = { alone: false } // each member has its own
    this.last = { branch: '', commit: SHARED, files: [] }
    this.sums = new Map() // what was joined last
  }
  lend(bridge) {
    this.bridge = bridge
    this.keep.bridge = bridge
    this.book.bridge = bridge
  }

  get usual() {
    return SHARED
  }
  get title() {
    return this.book.data.title || this.home.name
  }
  // What is said of a system is written in the project that keeps it, and an extension writes in the picked one alone.
  get locked() {
    return this.home.root === this.from?.root ? '' : `What is said of ${this.title} is kept in ${this.home.name}: pick that project to write it.`
  }
  get sign() {
    const { members, names } = this.book.data
    return JSON.stringify([members, names])
  }
  async reread() {
    const { sign } = this
    const news = await inTurn([this.book, ...this.here.map(({ desk }) => desk)], (one) => (one === this.book ? one.read() : one.reread()))
    if (this.sign !== sign) await this.open()
    return news.some(Boolean)
  }

  // ---- what it is made of

  async open() {
    await this.book.read()
    const clones = await clonesOf(this.forge)
    this.members = this.book.data.members.map((one) => {
      const all = clones.get(one.repo) ?? []
      const project = all.find(({ root }) => root === this.from?.root) ?? all.find(({ root }) => root === this.home.root) ?? all.find(({ root }) => baseOf(root).toLowerCase() === one.repo.split('/').pop()) ?? all[0] ?? null
      if (!project) return { ...one, project, desk: null }
      const known = this.desks.get(project.root)
      const desk = known ?? new Desk(this.forge.for(project), { aside: this.aside, states: HELD })
      this.desks.set(project.root, desk)
      return { ...one, project, desk }
    })
    await inTurn(this.here, async ({ desk }) => {
      await desk.open()
      await desk.refs({ fresh: true })
    })
  }
  // here are the members that are on this computer.
  get here() {
    return this.members.filter(({ desk }) => desk)
  }
  member(id) {
    return this.members.find((one) => one.id === id) ?? null
  }
  // memberOf is the member that a project is a clone of.
  memberOf(project) {
    return this.here.find((one) => one.project.root === project?.root) ?? null
  }
  // sharedOf is where a member stands for all who work on it: {name, commit, time}, of the branch that was chosen for it, or
  // the one its others start from. What a remote has of a branch comes before what this clone made of it.
  async sharedOf({ desk, ref }) {
    const refs = await desk.refs()
    for (const name of ref ? [ref] : TRUNKS) {
      const found = ['remote', 'branch'].map((kind) => refs.find((one) => one.kind === kind && plain(one) === name)).find(Boolean) ?? refs.find((one) => one.name === name)
      if (found) return { name: found.name, commit: found.commit, time: found.time }
    }
    const { commit, branch } = await desk.status()
    return { name: branch || 'HEAD', commit, time: refs.find((one) => one.commit === commit)?.time ?? 0 }
  }

  // ---- the desk of a project, for all of them

  async mapped() {
    return true
  }
  async status() {
    return this.last
  }
  // refs: it has none of its own; with fresh those of its members are asked for again.
  async refs({ fresh = false } = {}) {
    if (fresh) await inTurn(this.here, ({ desk }) => desk.refs({ fresh }))
    return []
  }
  async trunk() {
    return null
  }
  // resolve: a system is shown as its repositories are shared, or as they are on this computer.
  async resolve(ref) {
    if (ref !== SHARED && ref !== 'now') throw new Error(`A system is shown as its repositories are shared, or as they are on this computer: ${ref} is a version of one of them. Compare what that one changes.`)
    return { commit: ref, now: ref === 'now' }
  }

  async state(commit, { work = () => {}, signal } = {}) {
    let done = 0
    const states = await inTurn(this.here, async (one) => {
      if (signal?.aborted) throw signal.reason
      const state = await this.stateOf(one, commit === 'now' ? 'now' : null, { signal })
      work(++done, this.here.length)
      return state
    })
    return this.join(states)
  }
  // stateOf reads one member: at a commit, on the disk, or where it is shared.
  async stateOf(member, at, how = {}) {
    if (at === 'now') {
      const { commit, branch } = await member.desk.status()
      member.stands = { name: branch || 'no branch', now: true }
      return member.desk.state(commit, { ...how, now: true })
    }
    if (!at) member.stands = await this.sharedOf(member)
    const commit = at ?? member.stands.commit
    return commit ? member.desk.state(commit, how) : null // nothing is committed there
  }
  // join makes one state of those of its members, in their order. The same ones make the same.
  join(states) {
    const { here } = this
    const members = here.map(({ id, repo }, i) => ({ name: id, repo, state: states[i] })).filter(({ state }) => state)
    const { names } = this.book.data
    const sign = `${members.map(({ name, state }) => `${name} ${state.sign}`).join('\n')}\n${JSON.stringify(names)}`
    const known = this.sums.get(sign)
    if (known && known.members.every(({ state }, i) => state === members[i].state)) return known
    const out = joined(members, { names })
    this.sums.set(sign, out)
    if (this.sums.size > 4) this.sums.delete(this.sums.keys().next().value)
    return out
  }
  aliased(state) {
    return this.join(this.here.map(({ id }) => state.members.find(({ name }) => name === id)?.state ?? null))
  }

  // between is what differs in one member, of, between two of its versions; or in all of them between what is shared and
  // what is on this computer.
  async between({ of = '', from, to, direct = false, plan = null, work = () => {}, signal }) {
    if (plan) return this.meant({ plan, from, work, signal })
    const { here } = this
    if (of && !here.some(({ id }) => id === of)) throw new Error(`${of} is not one of the repositories here: ${here.map(({ id }) => id).join(', ')}.`)
    let done = 0
    const all = await inTurn(here, async (one) => {
      if (signal?.aborted) throw signal.reason
      const shared = await this.sharedOf(one)
      const asked = of ? of === one.id && { from: from === SHARED ? shared.commit : from, to, direct } : { from: shared.commit, to: 'now' }
      const both = asked && shared.commit ? await one.desk.between({ ...asked, signal }) : await this.stateOf(one, null, { signal }).then((state) => ({ before: state, after: state, moved: new Map(), sizes: new Map(), one: shared.commit, two: shared.commit }))
      work(++done, here.length)
      return both
    })
    const own = of && all[here.findIndex(({ id }) => id === of)]
    const put = (key) => new Map(all.flatMap((both, i) => [...both[key]].map(([path, value]) => [`${here[i].id}/${path}`, key === 'moved' ? `${here[i].id}/${value}` : value])))
    const nameOf = (key) => (own ? own[key] : hash(all.map((both) => both[key]).join()).padStart(40, '0'))
    return { one: nameOf('one'), two: nameOf('two'), now: own ? own.now : true, before: this.join(all.map(({ before }) => before)), after: this.join(all.map(({ after }) => after)), moved: put('moved'), sizes: put('sizes'), ends: all.map(({ one, two, now }, i) => ({ id: here[i].id, one, two: now ? null : two })) }
  }
  // own is the member one looks from. Runs and branches are asked for of that one.
  get own() {
    const own = this.memberOf(this.from)
    if (!own) throw Object.assign(new Error(`${this.from?.name ?? 'This project'} is none of the repositories of ${this.title}.`), { kind: 'gone' })
    return own
  }
  async pairFor(asked) {
    const { own } = this
    return { ...(await own.desk.pairFor(asked)), of: own.id }
  }
  async run(key) {
    return this.own.desk.run(key)
  }
  async pullPair(asked) {
    const { own } = this
    const pair = await own.desk.pullPair(asked)
    return { ...pair, of: own.id, ...(pair.id && { id: `${pair.id} in ${own.id}` }) }
  }
  before({ of, two, plan }, count) {
    return plan ? [] : this.member(of).desk.before({ two }, count)
  }
  // told says in a few words what a comparison does to all of them. It is kept while the page is open.
  async told(pair, { known = false } = {}) {
    const { signal, ...asked } = pair
    const both = known ? null : await this.between({ ...asked, signal })
    return both && tell(this.atlas({ ...both, name: this.title }))
  }

  // words are what is said of all: what each member says of itself on its own map, and what is said here, which counts for
  // more. The layers and rules of a member are its own affair.
  get words() {
    const own = this.book.data
    const parts = {}
    const [links, hidden] = [[], []]
    for (const { id, desk } of this.here) {
      const { about, parts: said, links: drawn, hidden: away } = desk.book.data
      if (about) parts[id] = { about }
      for (const [path, { title, about: words, icon }] of Object.entries(said)) parts[`${id}/${path}`] = { ...(title && { title }), ...(words && { about: words }), ...(icon && { icon }) }
      const at = (path) => (/^(system|package):/.test(path) ? path : `${id}/${path}`)
      links.push(...drawn.map((one) => ({ ...one, from: at(one.from), to: at(one.to) })))
      hidden.push(...away.map((path) => `${id}/${path}`))
    }
    for (const [path, said] of Object.entries(own.parts)) parts[path] = { ...parts[path], ...said }
    return { ...own, parts, links: [...links, ...own.links], hidden: [...hidden, ...own.hidden] }
  }

  // ---- what is asked of the files goes to the member they are in

  async texts(state, paths, next = []) {
    const out = new Map()
    await Promise.all(
      [...Map.groupBy(paths, headOf)].map(async ([id, own]) => {
        const member = state.members.find(({ name }) => name === id)
        if (!member) return
        const said = await this.member(id).desk.texts(member.state, own.map(restOf), next.filter((path) => headOf(path) === id).map(restOf))
        for (const [path, text] of said) out.set(`${id}/${path}`, text)
      }),
    )
    return out
  }
  async more(states, paths, how) {
    let news = false
    for (const state of states.filter(Boolean)) {
      let read = false
      for (const [id, own] of Map.groupBy(paths, headOf)) {
        const member = state.members.find(({ name }) => name === id)
        if (member && (await this.member(id).desk.more([member.state], own.map(restOf), how))) read = true
      }
      if (read) Object.assign(state, joined(state.members, { names: this.book.data.names }), { deep: null, sum: undefined, nearIn: undefined })
      news ||= read
    }
    return news
  }
  within(state, path) {
    const member = state?.members.find(({ name }) => name === headOf(path))
    return !!member && this.member(member.name).desk.within(member.state, restOf(path))
  }
  // specs puts together what each says it is to do: a capability goes by its repository too.
  async specs(state) {
    const all = (await inTurn(state?.members ?? [], async ({ name, state: own }) => [name, await this.member(name).desk.specs(own)])).filter(([, one]) => one)
    if (!all.length) return null
    const at = (id, one) => ({ ...one, id: `${id}/${one.id}`, cap: `${id}/${one.cap}`, path: `${id}/${one.path}` })
    const specs = { caps: [], changes: [], past: [], lists: [] }
    const joined = { all: new Map(), of: new Map(), at: new Map(), others: new Map(), proved: new Map(), state }
    for (const [id, one] of all) {
      specs.caps.push(...one.specs.caps.map((cap) => ({ ...cap, id: `${id}/${cap.id}`, path: `${id}/${cap.path}`, requirements: cap.requirements.map((own) => at(id, own)) })))
      specs.changes.push(...one.specs.changes.map((change) => ({ ...change, id: `${id}/${change.id}`, path: `${id}/${change.path}`, names: change.names.map((path) => `${id}/${path}`), papers: change.papers.map((path) => `${id}/${path}`), tasks: change.tasks.map((task) => ({ ...task, path: `${id}/${task.path}` })), deltas: change.deltas.map((own) => at(id, own)) })))
      specs.past.push(...one.specs.past.map((name) => `${id}/${name}`))
      for (const [key, own] of one.joined.all) joined.all.set(`${id}/${key}`, at(id, own))
      for (const [key, own] of one.joined.of) joined.of.set(`${id}/${key}`, own.map((ref) => ({ ...ref, path: `${id}/${ref.path}`, ref: `${id}/${ref.ref}` })))
      for (const [path, ids] of one.joined.at) joined.at.set(`${id}/${path}`, new Set([...ids].map((key) => `${id}/${key}`)))
      for (const [key, own] of one.joined.others) joined.others.set(`${id}/${key}`, own)
      for (const [code, own] of one.joined.proved) joined.proved.set(code, own.map((place) => ({ ...place, path: `${id}/${place.path}` })))
    }
    return { specs, joined }
  }

  // covered puts together what the reports of each say.
  async covered(state) {
    const all = await inTurn(state?.members ?? [], async ({ name, state: own }) => [name, await this.member(name).desk.covered(own)])
    const out = { files: new Map(), stale: new Set(), reports: [], large: [] }
    for (const [id, one] of all) {
      if (!one) continue
      for (const [path, said] of one.files) out.files.set(`${id}/${path}`, said)
      for (const path of one.stale) out.stale.add(`${id}/${path}`)
      out.reports.push(...one.reports.map((report) => ({ ...report, path: `${id}/${report.path}` })))
      out.large.push(...one.large.map((path) => `${id}/${path}`))
    }
    return out.reports.length ? out : null
  }

  // history is how often each file changed, in the last commits of each.
  async history() {
    const all = await inTurn(this.here, async ({ id, desk }) => [id, await desk.history()])
    const out = { turns: new Map(), pairs: new Map(), commits: 0, since: 0 }
    for (const [id, said] of all) {
      if (!said) continue
      for (const [path, count] of said.turns) out.turns.set(`${id}/${path}`, count)
      for (const [pair, count] of said.pairs) out.pairs.set(pair.split('\n').map((path) => `${id}/${path}`).join('\n'), count)
      out.commits = Math.max(out.commits, said.commits)
      out.since = Math.max(out.since, said.since)
    }
    return out
  }
  async past() {
    throw new Error('How it grew is told of one repository at a time: open the map of that one.')
  }
  async textOf(state, path) {
    const member = state.members.find(({ name }) => name === headOf(path))
    return member ? this.member(member.name).desk.textOf(member.state, restOf(path)) : null
  }
  async diffOf({ ends = [] }, path, then = path) {
    const end = ends.find(({ id }) => id === headOf(path))
    return end ? this.member(end.id).desk.git.diff(end.one, end.two, restOf(path), restOf(then)) : ''
  }
}
