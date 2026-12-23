// desk.js: what the page has before it: the project's repository, its lists, the pull request or issue that is
// open, and what the person typed and did not send. The view draws from it and calls it; it reads and changes
// GitHub through gh.js, and says when to draw again.
import { Drafts, empty } from './draft.js'
import { arrange, fits, parseQuery, toSearch } from './filter.js'
import { Gh, nowhere, Trouble, troubleIn } from './gh.js'
import { keep, keptOf } from './kept.js'
import { stageOf, STAGES } from './next.js'
import { findIn, readChoices, readCommit, readDiff, readEvents, readIssue, readList, readLone, readMilestone, readMilestones, readMore, readPull, readRepo } from './read.js'
import { runsHere } from './ties.js'

const YOUNG = 20_000 // ms: what was read of one thing is shown as it is, and not read again
const LONG = 5 * 60_000 // the same for labels, people and milestones
const REMEMBERED = 40 // rows of a list that show at once the next time
const ROOM = 30 // things that stay read
const CLOSED = /^(closed|merged|dropped)$/
const LATE = new Error('a newer reading began')
const FORMS = { issue: 'issue', pull: 'pr', milestone: 'milestone' } // the list a form belongs to

const idOf = ({ kind, number }) => (kind === 'milestone' ? `milestone ${number}` : String(number))

class List {
  constructor(kind) {
    Object.assign(this, { kind, state: 'open', text: '', sort: 'updated', group: kind === 'pr' ? 'next' : 'none', open: null, closed: null, found: null, busy: false, trouble: null })
  }
  get query() {
    if (this.parsed?.text !== this.text) this.parsed = { text: this.text, query: parseQuery(this.text) }
    return this.parsed.query
  }
  // page is what was read of the state that shows; found, what GitHub's search answered for what is typed.
  get page() {
    return this.found?.text === this.text && this.found.state === this.state ? this.found : this[this.state]
  }
}

export class Desk {
  constructor(forge, { readOnly = false, draw = () => {}, remember = true } = {}) {
    Object.assign(this, { forge, readOnly, draw, remember, turn: 0 })
    this.drafts = new Drafts(forge.store, { changed: () => this.draw() })
    this.clear(null)
  }

  clear(project) {
    this.turn++ // what is still being read is about another project
    Object.assign(this, { project, gh: new Gh(this.forge), repo: null, me: null, counts: {}, trouble: null, busy: false, at: 0, choices: null, runs: [], lone: [] })
    this.lists = { pr: new List('pr'), issue: new List('issue'), milestone: new List('milestone') }
    this.section = 'pr'
    this.whole = new Map() // id -> what was read of it, with the time
    this.known = new Map() // id -> its last row, for one that left the lists since
    this.shown = null // what is open: {kind, number}, or {form}
    this.trail = [] // what was open before, for the way back
    this.tab = 'talk'
    this.drafts.clear()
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

  async begin(project) {
    this.clear(project ?? null)
    this.trouble = nowhere(project)
    this.draw()
    if (this.trouble) return
    await this.on(() => Promise.all([this.recall(), this.drafts.load()]))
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
    return this.fill(this, async (on) => {
      const before = this.repo
      const early = before && this.readLists(before, on).catch((error) => error)
      const repo = await on(() => readRepo(this.gh))
      this.repo = repo
      const other = !before || before.slug !== repo.slug || before.host !== repo.host
      if (before && other) this.whole.clear()
      const failed = other ? null : await early
      if (other) await this.readLists(repo, on)
      else if (failed instanceof Error) throw failed
      await this.followRuns(on)
      Object.assign(this, { trouble: null, at: Date.now() })
      this.keep()
    })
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
    if (this.section === 'milestone' || !this.shown || this.lists.milestone.open) reads.push(this.readMilestones(repo, on))
    await Promise.all(reads)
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
      const next = await on(() => (page.text === undefined ? readList(this.gh, this.repo, kind, { state: list.state, after, soon: true }) : findIn(this.gh, this.repo, kind, page.words, { after, soon: true })))
      this.learn(next)
      const had = new Set(page.items.map(({ number }) => number))
      Object.assign(page, { items: [...page.items, ...next.items.filter(({ number }) => !had.has(number))], next: next.next, total: next.total, deep: true })
    })
  }

  // find asks GitHub for what is typed: in every one of that state, and in the texts too.
  async find(kind = this.section) {
    const list = this.lists[kind]
    if (!this.repo || kind === 'milestone' || !list.text.trim()) return
    const words = toSearch(list.query, { slug: this.repo.slug, kind, state: list.state })
    const { text, state } = list
    list.trouble = null
    await this.fill(list, async (on) => {
      const page = await on(() => findIn(this.gh, this.repo, kind, words, { soon: true }))
      list.found = this.learn({ ...page, text, state, words, at: Date.now() })
    })
  }

  // rows is the list that shows: {groups, count, all}. What GitHub's search found is not looked through again:
  // it may have found the words in a text.
  rows(kind = this.section) {
    const list = this.lists[kind]
    const items = list.page?.items ?? []
    const shown = list.page && list.page === list.found ? items : items.filter((item) => (kind === 'milestone' ? item.title.toLowerCase().includes(list.text.trim().toLowerCase()) : fits(item, list.query, this.me)))
    if (kind === 'milestone') return { groups: shown.length ? [{ id: 'all', title: '', items: shown }] : [], count: shown.length }
    const group = list.state === 'closed' && list.group === 'next' ? 'none' : list.group
    return { groups: arrange(shown, { sort: list.sort, group, stages: STAGES, stage: (pull) => stageOf(pull, this.me) }), count: shown.length }
  }

  // ---- one of them

  // open shows a pull request, an issue or a milestone, or a form ({form: 'issue' | 'pull' | 'milestone'}).
  async open(one, { tab = 'talk', back = true, list = true } = {}) {
    if (back && this.shown && !this.isShown(one)) this.trail = [...this.trail, { ...this.shown, tab: this.tab }].slice(-20)
    this.shown = one
    this.tab = tab
    if (one?.kind && list) this.section = one.kind
    if (one?.form) this.section = FORMS[one.form]
    this.draw()
    if (one?.kind) await this.load(one)
  }

  isShown(one) {
    return !!one && !!this.shown && one.kind === this.shown.kind && one.number === this.shown.number && one.form === this.shown.form
  }

  back() {
    const last = this.trail.pop()
    if (last) this.open(last, { tab: last.tab ?? 'talk', back: false })
    else {
      this.shown = null
      this.draw()
    }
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
    return { busy: !!read?.busy, trouble: read?.trouble ?? null, whole: !!read?.item }
  }

  async load(one, { again = false } = {}) {
    if (!this.repo) return
    const id = idOf(one)
    const entry = this.whole.get(id) ?? { item: null, at: 0, busy: false, trouble: null }
    this.whole.delete(id) // the last one read stays longest
    this.whole.set(id, entry)
    if (this.whole.size > ROOM) this.whole.delete(this.whole.keys().next().value)
    if (!again && (entry.busy || (entry.item && Date.now() - entry.at < YOUNG))) return entry.work
    entry.trouble = null
    return this.fill(entry, async (on) => {
      await (one.kind === 'milestone' ? this.loadMilestone(one, entry, on) : this.loadItem(one, entry, on))
      entry.at = Date.now()
    })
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

  // loadItem reads the thing itself first and shows it, then what gh says of it elsewhere.
  async loadItem({ kind, number }, entry, on) {
    const { gh, repo } = this
    const more = kind === 'pr' ? readMore(gh, repo, number, { soon: true }) : Promise.resolve({})
    const events = readEvents(gh, repo, kind, number, { soon: true })
    const rest = Promise.allSettled([more, events])
    const item = await on(() => (kind === 'pr' ? readPull(gh, number, this.me, { soon: true }) : readIssue(gh, number, this.me, { soon: true })))
    // What was there before stays until the new answer: a thread does not go away and come back.
    entry.item = { ...item, ...(entry.item && { threads: entry.item.threads, events: entry.item.events, can: entry.item.can, words: entry.item.words, queue: entry.item.queue }) }
    this.draw()
    for (const { status, value } of await on(() => rest)) if (status === 'fulfilled') entry.item = { ...entry.item, ...value, can: { ...entry.item.can, ...value.can } }
    entry.item = { ...entry.item, threads: entry.item.threads ?? [], events: entry.item.events ?? [] }
  }

  // changes is the diff of a pull request, or of one of its commits: {files, cut, busy, trouble}. It is read once
  // for a commit, and again after a refresh, while the one from before stays.
  changes(pull, sha = null) {
    this.diffs ??= new Map()
    const key = `${this.turn} ${pull.number} ${sha ?? pull.sha}`
    const diff = this.diffs.get(key) ?? { files: null, cut: false, old: true, trouble: null }
    if (!diff.old) return diff
    Object.assign(diff, { old: false, busy: true })
    this.diffs.set(key, diff)
    if (this.diffs.size > 12) this.diffs.delete(this.diffs.keys().next().value)
    this.on(() => (sha ? readCommit(this.gh, this.repo, sha, { soon: true }) : readDiff(this.gh, this.repo, pull.number, { soon: true })))
      .then((read) => Object.assign(diff, read), (error) => {
        if (diff.files) return
        diff.trouble = troubleIn(error)
        this.diffs.delete(key) // the next look asks again
      })
      .finally(() => {
        diff.busy = false
        this.draw()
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

  // ---- changing

  // act runs an action that changes something, which the app shows and asks about. say is what is told when it
  // is done, read what is read again. The answer is what gh wrote, or null when it did not happen.
  async act(action, fields, { say, read = this.shown } = {}) {
    this.acting = action
    try {
      const wrote = await this.gh.change(action, fields)
      if (wrote === null) return null
      if (say) this.forge.ui.toast({ title: say, lamp: 'green' }).catch(() => {})
      this.choices = action.startsWith('label') || action.startsWith('milestone') ? null : this.choices
      if (read?.kind) this.load(read, { again: true })
      this.look()
      return wrote
    } catch (error) {
      this.fail(error)
      return null
    } finally {
      this.acting = null
    }
  }

  fail(error, title = 'It did not work') {
    const trouble = troubleIn(error)
    this.forge.ui.toast({ title: trouble.whole ? trouble.message : title, description: trouble.whole ? trouble.help : trouble.detail, lamp: 'red' }).catch(() => {})
  }

  // refresh reads all that shows again. For a project whose folder is gone it has the app look for that again.
  async refresh() {
    if (nowhere(this.project)) return void (await this.forge.project.get())
    this.gh.forget()
    for (const diff of this.diffs?.values() ?? []) diff.old = true
    this.choices = null
    const { shown } = this
    const list = this.lists[this.section]
    if (list.page === list.found && list.found) this.find()
    else if (list.state === 'closed') this.need(this.section, { again: true })
    await Promise.all([this.look(), shown?.kind && this.load(shown, { again: true })])
  }

  // draftOf is what is typed and not sent about what is open.
  draftOf(one = this.shown) {
    return this.drafts.get(one.form ?? idOf(one))
  }
  hasDraft = (one) => !empty(this.drafts.get(idOf(one)))
}
