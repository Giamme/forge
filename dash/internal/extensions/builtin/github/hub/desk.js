// desk.js: what the page has before it: the project's repository, its lists, the pull request or issue that is
// open, and what the person typed and did not send. The view draws from it and calls it; it reads and changes
// GitHub through gh.js, and says when to draw again.
import { Drafts, empty } from './draft.js'
import { arrange, awayOf, begun, fits, parseQuery, toSearch } from './filter.js'
import { Gh, nowhere, Trouble, troubleIn } from './gh.js'
import { keep, keptOf } from './kept.js'
import { NO_WAITS, stageOf, STAGES, unsettled, withWaits } from './next.js'
import { findChoices, findIn, laid, longer, readChoices, readDiff, readEarlier, readFiles, readIssue, readKind, readList, readLone, readMilestone, readMilestones, readParts, readPull, readRepo, readWaits } from './read.js'
import { runsHere } from './ties.js'
import { clip } from './words.js'

const YOUNG = 20_000 // ms: what was read of one thing is shown as it is, and not read again
const PACES = [2000, 3000, 5000, 10_000, 20_000] // ms until GitHub is asked again for what it is still working out
const LONG = 5 * 60_000 // the same for labels, people and milestones
const REMEMBERED = 40 // rows of a list that show at once the next time
const ROOM = 30 // things that stay read
const CLOSED = /^(closed|merged|dropped)$/
const LATE = new Error('a newer reading began')
const FORMS = { issue: 'issue', pull: 'pr', milestone: 'milestone' } // the list a form belongs to

const idOf = ({ kind, number }) => (kind === 'milestone' ? `milestone ${number}` : String(number))

// renewed is one that was read again, with what was there of it: a thread does not go away and come back, and the earlier
// part of a conversation stays. The checks are those of its last commit.
function renewed(had, item) {
  const { threads, events, words, queue, lacks } = had
  const first = Math.min(...[item.comments[0], item.reviews[0]].filter(Boolean).map((one) => Date.parse(one.at)))
  const older = (list, now) => list.filter((one) => Date.parse(one.at) < first && !now.some(({ id }) => id === one.id))
  const deeper = item.before.comments || item.before.reviews ? longer(item, { comments: older(had.comments, item.comments), reviews: older(had.reviews, item.reviews), before: had.before }) : item
  return { ...deeper, threads, events, words, queue, lacks, checks: had.sha === item.sha ? had.checks : null, can: { ...item.can, update: had.can.update } }
}

class List {
  constructor(kind) {
    Object.assign(this, { kind, state: 'open', text: '', sort: 'updated', group: kind === 'pr' ? 'next' : 'none', open: null, closed: null, found: null, busy: false, trouble: null })
  }
  get query() {
    if (this.parsed?.text !== this.text) this.parsed = { text: this.text, query: parseQuery(this.text) }
    return this.parsed.query
  }
  // page is what shows is a part of: what GitHub's search answered for what is typed, or else what was read of the
  // state that is picked.
  get page() {
    return this.isFound ? this.found : this[this.state]
  }
  get isFound() {
    return this.found?.text === this.text && this.found.state === this.state
  }
}

export class Desk {
  constructor(forge, { readOnly = false, draw = () => {}, remember = true } = {}) {
    Object.assign(this, { forge, readOnly, draw, remember, turn: 0, paces: PACES })
    this.drafts = new Drafts(forge.store, { changed: () => this.draw() })
    this.clear(null)
  }

  clear(project) {
    this.turn++ // what is still being read is about another project
    Object.assign(this, { project, gh: new Gh(this.forge), repo: null, me: null, counts: {}, trouble: null, busy: false, at: 0, tried: 0, tries: 0, choices: null, offered: null, runs: [], lone: [], waits: NO_WAITS })
    this.lists = { pr: new List('pr'), issue: new List('issue'), milestone: new List('milestone') }
    this.section = 'pr'
    this.whole = new Map() // id -> what was read of it, with the time
    this.known = new Map() // id -> its last row, for one that left the lists since
    this.shown = null // what is open: {kind, number}, or {form}
    this.trail = [] // what was open before, for the way back: null is the overview
    this.tab = 'talk'
    this.drafts.clear()
  }

  // section is the list that shows: the one that was picked, unless the repository has none of these. Most forks have no
  // issues.
  get section() {
    return this.picked === 'issue' && this.repo?.issues === false ? 'pr' : this.picked
  }
  set section(kind) {
    this.picked = kind
  }

  // on runs work for the project of this moment: when another one is picked meanwhile, what it brings is dropped.
  async on(work) {
    const { turn } = this
    try {
      const answer = await work()
      if (turn === this.turn) return answer
    } catch (error) {
      if (turn === this.turn) throw error
    }
    return new Promise(() => {})
  }

  // fill runs work that reads something into a holder: the desk itself, one of its lists, or the entry of a thing. work
  // gets an on of its own. When the same is read again meanwhile, what the earlier reading still brings is dropped: it
  // was asked before something was changed, or before gh was signed in. It ends when the newest one does.
  fill(holder, work) {
    const round = (holder.round ?? 0) + 1
    Object.assign(holder, { round, busy: true })
    const on = async (ask) => {
      const [answer, wrong] = await this.on(ask).then((got) => [got, null], (error) => [null, error])
      if (holder.round !== round) throw LATE
      if (wrong) throw wrong
      return answer
    }
    holder.work = work(on).then(
      () => (holder.busy = false),
      (error) => {
        if (error === LATE) return holder.work
        return Object.assign(holder, { busy: false, trouble: troubleIn(error) })
      },
    ).then(() => this.draw())
    this.draw()
    return holder.work
  }

  // learn keeps the rows of a page: one that is merged or closed leaves its list, and is still named elsewhere.
  learn(page) {
    for (const item of page.items) this.known.set(idOf(item), item)
    return page
  }

  // ---- the repository and its lists

  // locked says why nothing at all can be written, where that is so.
  get locked() {
    if (this.repo?.archived) return 'The repository is archived: nothing can be written in it any more.'
    return this.readOnly ? 'The app was started to look only: nothing can be written.' : null
  }

  // begin takes up a project. ready is called once what was kept of it is there, before GitHub is asked.
  async begin(project, ready = () => {}) {
    this.clear(project ?? null)
    this.trouble = nowhere(project)
    this.draw()
    if (this.trouble) return
    await this.on(() => Promise.all([this.recall(), this.drafts.load()]))
    ready()
    this.draw()
    await this.look()
  }

  // recall shows what the page had last time, while GitHub is asked.
  async recall() {
    if (!this.remember) return
    const last = await this.on(() => keptOf(this.forge.store, 'last'))
    if (!last?.repo) return
    Object.assign(this, { repo: last.repo, me: last.me, counts: last.counts ?? {}, at: last.at })
    for (const kind of ['pr', 'issue', 'milestone']) if (last[kind] && !this.lists[kind].open) this.lists[kind].open = this.learn({ ...last[kind], at: last.at })
  }

  keep() {
    if (!this.remember) return
    const light = ({ open }) => open && { items: open.items.slice(0, REMEMBERED), total: open.total, next: open.next ?? (open.items.length > REMEMBERED ? 'more' : null) }
    const { repo, me, counts, at, lists } = this
    keep(this.forge.store, 'last', { repo, me, counts, at, pr: light(lists.pr), issue: light(lists.issue), milestone: light(lists.milestone) })
  }

  // look reads the repository and its open lists. What an earlier look had stays until the answers are there.
  look() {
    if (nowhere(this.project)) return undefined
    this.tried = Date.now()
    return this.fill(this, async (on) => {
      const before = this.repo
      const early = before && this.readLists(before, on).catch((error) => error)
      const repo = await on(() => readRepo(this.gh))
      this.repo = repo
      const other = !before || before.slug !== repo.slug || before.host !== repo.host
      if (before && other) {
        this.whole.clear()
        if (this.shown?.kind) this.load(this.shown)
      }
      const failed = other ? null : await early
      if (other) await this.readLists(repo, on)
      else if (failed instanceof Error) throw failed
      await this.followRuns(on)
      if (this.trouble) this.afresh()
      Object.assign(this, { trouble: null, at: Date.now() })
      this.keep()
    })
  }

  // afresh has what could not be read asked for again. tries tells whoever keeps such an answer that it is from before.
  afresh() {
    this.tries++
    for (const diff of this.diffs?.values() ?? []) if (diff.trouble) diff.old = true
    if (this.stateOf().trouble) this.load(this.shown, { again: true })
  }

  async readLists(repo, on) {
    const reads = ['pr', 'issue'].filter((kind) => kind === 'pr' || repo.issues).map(async (kind) => {
      const list = this.lists[kind]
      const page = await on(() => readList(this.gh, repo, kind, { soon: kind === this.section }))
      if (page.me) this.me = page.me
      this.counts = { ...this.counts, ...Object.fromEntries(Object.entries({ [kind]: page.total, ...page.counts }).filter(([, n]) => n !== undefined)) }
      // Pages that were read before the first one was read again stay behind it.
      const first = new Set(page.items.map(({ number }) => number))
      const more = page.next && list.open?.deep ? list.open.items.filter(({ number, state }) => !first.has(number) && !CLOSED.test(state)) : []
      list.open = this.learn({ ...page, items: [...page.items, ...more], next: more.length ? list.open.next : page.next, deep: more.length > 0, at: Date.now() })
      list.trouble = null
      this.draw()
    })
    reads.push(this.readWaits(repo, on))
    if (this.section === 'milestone' || !this.shown || this.lists.milestone.open) reads.push(this.readMilestones(repo, on))
    await Promise.all(reads)
  }

  // readWaits has what waits for this person looked for in all of the repository. Where that fails, the lists still show
  // what they hold.
  async readWaits(repo, on) {
    try {
      const me = this.me ?? (repo.host === 'github.com' ? '@me' : (await on(() => readList(this.gh, repo, 'pr'))).me)
      this.waits = await on(() => readWaits(this.gh, repo, me))
    } catch (error) {
      if (error === LATE) throw error
      this.waits = { ...this.waits, wrong: troubleIn(error) }
    }
    for (const items of [this.waits.asked, this.waits.own, this.waits.todo]) this.learn({ items })
    this.draw()
  }

  // openOf are the open ones that are known: those read of the list, and those that wait for this person further down.
  openOf(kind) {
    return withWaits(this.lists[kind].open?.items ?? [], kind, this.waits)
  }

  async readMilestones(repo, on) {
    const list = this.lists.milestone
    try {
      const all = await on(() => readMilestones(this.gh, repo))
      for (const state of ['open', 'closed']) {
        const items = all.filter((one) => one.state === state)
        list[state] = this.learn({ items, total: items.length, next: null, at: Date.now() })
      }
      list.trouble = null
      this.counts = { ...this.counts, milestone: list.open.total }
    } catch (error) {
      if (error === LATE) throw error
      list.trouble = troubleIn(error)
      if (list.trouble.whole) throw error
    }
    this.draw()
  }

  // followRuns reads forge's runs of the project, and which of them finished without a pull request.
  async followRuns(on = (ask) => this.on(ask)) {
    this.runs = await on(() => this.forge.runs.list().then(({ runs }) => runsHere(runs, this.project?.root), () => []))
    const { pr } = this.lists
    if (!this.repo || !pr.open) return
    try {
      const { runs, closed } = await on(() => readLone(this.gh, this.repo, this.runs, pr, { age: YOUNG }))
      this.lone = runs
      if (closed) pr.closed ??= this.learn({ ...closed, at: Date.now() })
    } catch (error) {
      if (error === LATE) throw error
      this.lone = [] // the lists say what is wrong
    }
    this.draw()
  }

  // need reads what the list that shows still lacks, or reads it again.
  async need(kind = this.section, { again = false } = {}) {
    const list = this.lists[kind]
    const { state } = list
    if (!this.repo || (!again && (list.busy || list.page))) return
    list.trouble = null
    await this.fill(list, async (on) => {
      if (kind === 'milestone') await this.readMilestones(this.repo, on)
      else list[state] = this.learn({ ...(await on(() => readList(this.gh, this.repo, kind, { state, soon: true }))), at: Date.now() })
    })
  }

  // page is a list's first page of a state, read if it was not yet.
  async page(kind, state = 'open') {
    const list = this.lists[kind]
    list[state] ??= this.learn({ ...(await this.on(() => readList(this.gh, this.repo, kind, { state, soon: true }))), at: Date.now() })
    return list[state]
  }

  // more reads the next page of the list that shows.
  async more(kind = this.section) {
    const list = this.lists[kind]
    const { page } = list
    if (!page?.next || list.busy) return
    list.trouble = null
    await this.fill(list, async (on) => {
      // A list from last time does not know where it ended.
      const after = page.next === 'more' ? null : page.next
      const next = await on(() => (page.text === undefined ? readList(this.gh, this.repo, kind, { state: list.state, after, soon: true }) : findIn(this.gh, this.repo, page.words, { after, soon: true })))
      this.learn(next)
      const had = new Set(page.items.map(({ number }) => number))
      Object.assign(page, { items: [...page.items, ...next.items.filter(({ number }) => !had.has(number))], next: next.next, total: next.total, deep: true })
    })
  }

  // find asks GitHub for what is typed: in every one of that state, and in the texts too.
  async find(kind = this.section) {
    const list = this.lists[kind]
    if (!this.repo || kind === 'milestone' || !list.text.trim()) return
    const apps = new Set([...this.known.values()].filter(({ app }) => app).map(({ author }) => author.toLowerCase()))
    const words = toSearch(list.query, { slug: this.repo.slug, kind, state: list.state, apps })
    const { text, state } = list
    list.trouble = null
    await this.fill(list, async (on) => {
      const page = await on(() => findIn(this.gh, this.repo, words, { soon: true }))
      list.found = this.learn({ ...page, text, state, words, at: Date.now() })
    })
  }

  // away is the repository that a pasted address is about, when that is not the one that shows.
  away = (kind = this.section) => awayOf(this.lists[kind].query, this.repo?.slug)

  // rows is the list that shows: {groups, count}. What GitHub's search found is not looked through again: it may have
  // found the words in a text. What fits among those that were read stays beside it: the search knows whole words only.
  rows(kind = this.section) {
    const list = this.lists[kind]
    const items = list.state === 'open' ? this.openOf(kind) : (list[list.state]?.items ?? [])
    if (kind === 'milestone') {
      const named = items.filter(({ title }) => title.toLowerCase().includes(list.text.trim().toLowerCase()))
      return { groups: named.length ? [{ id: 'all', title: '', items: named }] : [], count: named.length }
    }
    // A name in the middle of being typed is nobody's yet: those it is the beginning of show then.
    const fitting = (query) => (query && !this.away(kind) ? items.filter((item) => fits(item, query, this.me)) : [])
    const exact = fitting(list.query)
    const fit = exact.length ? exact : fitting(begun(list.query))
    const had = new Set(fit.map(({ number }) => number))
    const shown = list.isFound ? [...fit, ...list.found.items.filter(({ number }) => !had.has(number))] : fit
    const group = list.state === 'closed' && list.group === 'next' ? 'none' : list.group
    return { groups: arrange(shown, { sort: list.sort, group, stages: STAGES, stage: (pull) => stageOf(pull, this.me) }), count: shown.length }
  }

  // ---- one of them

  // open shows a pull request, an issue or a milestone, a form ({form: 'issue' | 'pull' | 'milestone'}), or with null
  // the overview. The way back leads to what showed until now, unless back is false.
  async open(asked, { tab = 'talk', back = true, list = true } = {}) {
    // GitHub counts pull requests and issues together, and whoever leads here may take one for the other.
    const known = /^(pr|issue)$/.test(asked?.kind) && (this.whole.get(idOf(asked))?.item ?? this.known.get(idOf(asked)))
    const one = known ? { kind: known.kind, number: known.number } : asked
    if (back && !this.isShown(one)) this.trail = [...this.trail, this.shown && { ...this.shown, tab: this.tab }].slice(-20)
    this.shown = one
    this.tab = tab
    if (one?.kind && list) this.section = one.kind
    if (one?.form) this.section = FORMS[one.form]
    this.draw()
    if (one?.kind) await this.load(one)
  }

  isShown(one) {
    if (!one || !this.shown) return !one && !this.shown
    return one.kind === this.shown.kind && one.number === this.shown.number && one.form === this.shown.form
  }

  // item is what is known of one: all that was read of it, or its row in a list.
  item(one = this.shown) {
    if (!one?.kind) return null
    const read = this.whole.get(idOf(one))?.item
    return read ?? this.row(one)
  }

  row({ kind, number }) {
    const { open, closed, found } = this.lists[kind]
    return [open, closed, found].flatMap((page) => page?.items ?? []).find((item) => item.number === number) ?? this.last(kind, number)
  }
  last(kind, number) {
    const item = this.known.get(idOf({ kind, number }))
    return item?.kind === kind ? item : null
  }

  // stateOf says how the reading of what is open goes: {busy, trouble, whole}.
  stateOf(one = this.shown) {
    const read = one?.kind && this.whole.get(idOf(one))
    return { busy: !!read?.busy, trouble: read?.trouble ?? null, whole: !!read?.item, further: !!read?.further }
  }

  async load(one, { again = false } = {}) {
    if (!this.repo) return
    const id = idOf(one)
    const entry = this.whole.get(id) ?? { item: null, at: 0, busy: false, trouble: null }
    this.whole.delete(id) // the last one read stays longest
    this.whole.set(id, entry)
    if (this.whole.size > ROOM) this.whole.delete(this.whole.keys().next().value)
    // The list may have learned of something later than what was read of it, and GitHub knows what it was working on.
    const young = entry.item && !unsettled(entry.item) && !entry.item.moving && Date.now() - entry.at < YOUNG && !(this.row(one)?.at > entry.item.at)
    if (!again && !entry.old && (entry.busy || young)) return entry.work
    Object.assign(entry, { old: false, trouble: null })
    return this.fill(entry, async (on) => {
      await (one.kind === 'milestone' ? this.loadMilestone(one, entry, on) : this.loadItem(one, entry, on))
      entry.at = Date.now()
      if (entry.item.kind === 'pr') this.settle(one, entry)
    })
  }

  // aged has all that was read by now be read again once it is opened: something was changed on GitHub.
  aged() {
    for (const entry of this.whole.values()) entry.old = true
  }

  // all is a thing with its text and what was said about it, which the row of a list does not hold.
  async all(one) {
    if (!this.stateOf(one).whole) await this.load(one)
    const { whole, trouble } = this.stateOf(one)
    if (!whole) throw trouble ?? new Trouble('other', 'It could not be read')
    return this.item(one)
  }

  async loadMilestone({ number }, entry, on) {
    entry.item = await on(() => readMilestone(this.gh, this.repo, number, { soon: true }))
  }

  // loadItem reads the thing itself first and shows it, then what belongs to it, each part as it comes. What is not
  // there as an issue may be there as a pull request, or the other way round.
  async loadItem({ kind, number }, entry, on) {
    const { gh, repo } = this
    const itself = (kind === 'pr' ? readPull : readIssue)(gh, repo, number, { soon: 2 })
    const parts = readParts(gh, repo, kind, number, { soon: true })
    const [item, wrong] = await on(() => itself.then((got) => [got, null], (error) => [null, error]))
    if (wrong) {
      const is = wrong.kind === 'gone' ? await on(() => readKind(gh, repo, number, { soon: 2 })) : kind
      if (is === kind) throw wrong
      if (this.isShown({ kind, number })) Object.assign(this, { shown: { kind: is, number }, section: this.section === kind ? is : this.section })
      return this.loadItem({ kind: is, number }, entry, on)
    }
    entry.item = { ...(entry.item ? renewed(entry.item, item) : item), wanted: !!this.row({ kind, number })?.wanted, moving: item.sha === entry.leaves }
    this.draw()
    await Promise.all(Object.entries(parts).map(async ([name, part]) => {
      const [got, wrong] = await on(() => part.then((answer) => [answer, null], (error) => [null, troubleIn(error)]))
      entry.item = laid(entry.item, name, got, wrong)
      this.draw()
    }))
  }

  // settle asks again, at first soon and then less often, for what GitHub says a moment later: whether a pull request
  // conflicts, and whether its branch is up to date by now.
  settle(one, entry, tries = 0) {
    clearTimeout(entry.timer)
    if (!unsettled(entry.item) && !entry.item.moving) return
    if (tries >= this.paces.length) {
      entry.leaves = null
      entry.item = { ...entry.item, moving: false }
      return this.draw()
    }
    const { turn, gh, repo } = this
    const here = () => turn === this.turn && !!this.shown?.kind && idOf(this.shown) === idOf(one)
    entry.timer = setTimeout(async () => {
      const item = here() && !entry.busy && (await readPull(gh, repo, one.number, { soon: 2 }).catch(() => null))
      if (!here() || entry.busy) return
      if (item && item.sha !== entry.item.sha) return this.load(one, { again: true })
      if (item) entry.item = { ...entry.item, ...renewed(entry.item, item) }
      this.draw()
      this.settle(one, entry, tries + 1)
    }, this.paces[tries])
  }

  // earlier reads the part of a conversation before the one that shows.
  async earlier(one = this.shown) {
    const entry = this.whole.get(idOf(one))
    if (!entry?.item || entry.further) return
    const { gh, repo } = this
    entry.further = true
    this.draw()
    try {
      const { before } = entry.item
      const part = await this.on(() => readEarlier(gh, repo, entry.item, { soon: true }))
      // It was read again meanwhile, and says something else of where it begins.
      if (entry.item.before.comments === before.comments && entry.item.before.reviews === before.reviews) entry.item = longer(entry.item, part)
    } catch (error) {
      this.fail(error, 'The earlier comments could not be read')
    } finally {
      entry.further = false
      this.draw()
    }
  }

  // changes is the diff of a pull request, or of one of its commits: {files, cut, busy, trouble}. It is read once for
  // a commit, and again after a refresh or a push, while the one from before stays: somebody may be writing on a line of
  // it. One that could not be read says so until it is asked for again. A large one comes in parts, and what is there
  // shows while the rest is read.
  changes(pull, sha = null, { again = false } = {}) {
    this.diffs ??= new Map()
    const of = `${this.turn} ${pull.number}${sha ? ` commit ${sha}` : ''}`
    const key = sha ? of : `${of} ${pull.sha}`
    const before = [...this.diffs.values()].findLast((one) => one.of === of)
    const diff = this.diffs.get(key) ?? { of, files: before?.files ?? null, cut: !!before?.cut, old: true, trouble: null }
    if (!diff.old && !again) return diff
    Object.assign(diff, { old: false, trouble: null })
    this.diffs.delete(key) // the last one looked at stays longest
    this.diffs.set(key, diff)
    if (this.diffs.size > 12) this.diffs.delete(this.diffs.keys().next().value)
    this.fill(diff, async (on) => {
      const { gh, repo } = this
      let part = await on(() => readDiff(gh, repo, { number: pull.number, sha }, { soon: true }))
      const read = { files: part.files, cut: part.cut }
      const had = diff.files?.length ?? 0
      while (part.next) {
        if (read.files.length > had) Object.assign(diff, read)
        this.draw()
        part = await on(() => readFiles(gh, repo, part.next, { soon: true }))
        Object.assign(read, { files: [...read.files, ...part.files], cut: read.cut || part.cut })
      }
      Object.assign(diff, read)
    })
    return diff
  }

  // choose reads what the menus offer: labels, people, milestones, templates.
  async choose() {
    if (this.choices || !this.repo) return this.choices
    this.choices = await this.on(() => readChoices(this.gh, this.repo, { age: LONG, soon: true }))
    this.draw()
    return this.choices
  }

  // offer has that read for a form, however often the form is drawn. Where it cannot be read that is said once, and it is
  // asked for again after a refresh.
  offer() {
    if (this.choices || this.offered === this.tries) return
    this.offered = this.tries
    this.choose().then(() => (this.offered = null), (error) => this.fail(error, 'What the form offers could not be read'))
  }

  // findChoices looks for more of them by a part of their name, where the repository has more than were read, and keeps
  // what it finds among them.
  async findChoices(words) {
    const found = await this.on(() => findChoices(this.gh, this.repo, words, { age: LONG, soon: true }))
    const ids = { labels: 'name', people: 'login', milestones: 'title' }
    for (const [sort, id] of Object.entries(ids)) {
      const had = new Set(this.choices?.[sort].map((one) => one[id]))
      this.choices?.[sort].push(...found[sort].filter((one) => !had.has(one[id])))
    }
    return found
  }

  // ---- changing

  // act runs an action that changes something, which the app shows and asks about. say is what is told when it
  // is done, read what is read again. The answer is what gh wrote, or null when it did not happen. Where nothing can be
  // written it says why, for a form that something else opened can be sent by its key.
  async act(action, fields, { say, read = this.shown } = {}) {
    if (this.locked) {
      this.tell('Nothing was changed', { description: this.locked, lamp: 'hollow-amber' })
      return null
    }
    this.acting = action
    let wrote = null
    try {
      wrote = await this.gh.change(action, fields)
      if (wrote === null) return null
      if (say) this.tell(say, { lamp: 'green' })
      this.choices = action.startsWith('label') || action.startsWith('milestone') ? null : this.choices
    } catch (error) {
      this.fail(error)
    } finally {
      this.acting = null
    }
    // What GitHub refused is mostly not as the page shows it any more: that is read again too.
    this.aged()
    if (read?.kind) this.load(read)
    this.look()
    return wrote
  }

  // update brings a pull request's branch up to date. GitHub says yes to it at once, and does it a moment later.
  async update(pull) {
    const { host, slug: repo } = this.repo
    const entry = this.whole.get(idOf(pull))
    if (entry) entry.leaves = pull.sha
    const wrote = await this.act('pr-update', { host, repo, number: String(pull.number), sha: pull.sha }, { say: `GitHub brings #${pull.number} up to date` })
    if (wrote === null && entry) entry.leaves = null
  }

  // fail tells what went wrong. The calls of a page that somebody leaves end with it, as when a run is started from it:
  // nothing went wrong there.
  fail(error, title = 'It did not work') {
    if (error?.kind === 'cancelled') return
    const { title: what, description } = troubleIn(error).told(title)
    this.tell(what, { description, lamp: 'red' })
  }

  // tell puts a notice before the person. The app refuses one that is longer than it takes, and nobody would see it.
  tell(title, { description, lamp } = {}) {
    this.forge.ui.toast({ title: clip(title, 200), ...(description && { description: clip(description, 400) }), ...(lamp && { lamp }) }).catch(() => {})
  }

  // refresh reads all that shows again. For a project whose folder is gone it has the app look for that again.
  async refresh() {
    if (nowhere(this.project)) return void (await this.forge.project.get())
    this.gh.forget()
    this.tries++
    this.aged()
    for (const diff of this.diffs?.values() ?? []) diff.old = true
    this.choices = null
    const { shown } = this
    const list = this.lists[this.section]
    if (list.page === list.found && list.found) this.find()
    else if (list.state === 'closed') this.need(this.section, { again: true })
    await Promise.all([this.look(), shown?.kind && this.load(shown)])
  }

  // draftOf is what is typed and not sent about what is open. Of what is merged by now nothing is left to approve, and
  // there is no commit to write for.
  draftOf(one = this.shown) {
    const draft = this.drafts.get(one.form ?? idOf(one))
    const { review, words } = draft
    if ((!review && !words) || this.item(one)?.state !== 'merged') return draft
    return { ...draft, words: null, review: review && { ...review, verdict: 'COMMENT' } }
  }
  hasDraft = (one) => !empty(this.draftOf(one))
}
