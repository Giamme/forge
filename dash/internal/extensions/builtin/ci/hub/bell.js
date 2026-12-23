// bell.js: the runs that the bell tells of. The background page looks now and then, more often while something goes on
// that the person wants to hear of. What ended before it looked first is no news. Each note leads to its run.
import { troubleIn } from './gh.js'
import { keep, keptOf } from './kept.js'
import { branchOf, passed, whereOf } from './past.js'
import { nameOf } from './shapes.js'
import { clip, listed, plural } from './words.js'

export const IDLE = 5 * 60_000 // ms until the next look
const LIVELY = 45_000 // the same while one of the person's runs goes on
const PAUSE = 15 * 60_000 // and where GitHub could not be asked
const OLD = 3 * 24 * 3600_000 // ms after which an end is no news, however long the app was closed
const MOST = 5 // told in one go
const [ALL, FOLLOWED] = ['all of mine', 'only those I follow'] // of the setting `tell`
const leads = (context) => ({ panel: 'ci', context }) // what a press on a note opens (goTo in main.js)

export class Bell {
  // notify puts a notice in the bell, once for a key, and changed is told when the runs are others than before.
  constructor({ notify, changed }) {
    Object.assign(this, { notify, changed, sign: null })
  }

  // look tells what there is to tell of the reader's project, and answers in how many ms to look again.
  async look(reader, tell, now = Date.now()) {
    if (!(await reader.calm(PAUSE))) return PAUSE
    const { store } = reader.call
    const [{ runs, total }, me, followed, seen] = await Promise.all([reader.runs({ age: 0 }), tell === FOLLOWED ? null : reader.me(), keptOf(store, 'followed'), keptOf(store, 'seen')])
    this.compare(reader.project.id, runs)

    const watched = await this.watched(reader, runs, followed ?? {})
    const mine = runs.filter((run) => me && run.event !== 'schedule' && (run.by === me || run.again === me))
    const isNews = (run) => !!seen && !run.state.live && now - run.to < OLD && (run.to > seen.at || seen.live.includes(run.id)) && !runs.some((one) => one.flow === run.flow && branchOf(one) === branchOf(run) && one.made > run.made)
    const others = mine.filter((run) => isNews(run) && !watched.done.includes(run))
    const ends = [...watched.done, ...others.filter(({ state }) => state.bad)].map((run) => () => endOf(reader, run))
    const news = [...ends, ...(tell === ALL ? passes(runs, others.filter(({ state }) => !state.bad)) : []).map((one) => () => one)]
    for (const one of await Promise.all(news.slice(0, MOST).map((does) => does()))) await this.notify(one)
    const asked = {} // run and attempt -> {at, gates}: when it had changed last, and the environments that were told of
    for (const run of me ? await this.asks(reader, runs, total) : []) {
      const id = `${run.id} ${run.attempt}`
      const had = seen?.asked?.[id]
      asked[id] = had && had.at === run.touched ? had : await this.askFor(reader, run, had?.gates)
    }

    if (watched.done.length || watched.gone.length) {
      const over = new Set([...watched.done.map(({ id }) => id), ...watched.gone])
      await keep(store, 'followed', Object.fromEntries(Object.entries((await keptOf(store, 'followed')) ?? {}).filter(([id]) => !over.has(id))))
    }
    const going = [...mine, ...watched.going].filter(({ state }) => state.live)
    const next = { at: Math.max(seen?.at ?? 0, ...runs.map(({ to }) => to ?? 0)), live: [...new Set(going.map(({ id }) => id))], asked }
    if (JSON.stringify(next) !== JSON.stringify(seen)) await keep(store, 'seen', next)
    return going.some(({ state }) => state.word !== 'waiting for approval') ? LIVELY : IDLE
  }

  compare(project, runs) {
    const sign = `${project} ${runs.map(({ id, attempt, state }) => `${id}.${attempt}.${state.word}`).join()}`
    if (this.sign !== null && this.sign !== sign) this.changed()
    this.sign = sign
  }

  // watched are the runs that somebody follows: those that have ended, those that go on, and the numbers of those that
  // GitHub does not have any more.
  async watched(reader, runs, followed) {
    const [done, going, gone] = [[], [], []]
    await Promise.all(Object.keys(followed).map(async (id) => {
      try {
        const run = runs.find((one) => one.id === id) ?? (await reader.run(id, { age: 0 }))
        ;(run.state.live ? going : done).push(run)
      } catch (error) {
        if (troubleIn(error).kind === 'gone') gone.push(id)
      }
    }))
    return { done, going, gone }
  }

  // asks are the runs that wait for an approval. One may wait for longer than the newest runs go back.
  async asks(reader, runs, total) {
    const late = total > runs.length ? (await reader.runs({ kind: { status: 'waiting' }, age: 0 })).runs : []
    return [...new Map([...late, ...runs].map((run) => [run.id, run])).values()].filter(({ state }) => state.word === 'waiting for approval')
  }

  // askFor tells of a run that waits for the person: others may say yes to it, but not they, and then it is no news. It
  // may wait for one environment after the other, and of each it is told once (told are those before). Where GitHub does
  // not say for whom it waits, that is asked again with the next look.
  async askFor(reader, run, told = []) {
    const all = await reader.waits(run).catch(() => null)
    if (!all) return { at: null, gates: told }
    const gates = all.filter(({ may }) => may)
    const ids = gates.map(({ id }) => id)
    if (ids.some((id) => !told.includes(id))) await this.notify({ key: `waits ${run.id} ${run.attempt} ${ids.join()}`.slice(0, 250), title: `${nameOf(run)} waits for your approval`, meta: `${clip(run.title, 100)} · goes to ${listed(gates.map(({ name }) => name))}`, ...leads({ run: run.id }) })
    return { at: run.touched, gates: [...new Set([...told, ...ids])] }
  }
}

// endOf is how a run ended, with why where it failed.
async function endOf(reader, run) {
  const why = run.state.bad ? await reader.reason(run).catch(() => '') : ''
  return { key: `run ${run.id} ${run.attempt}`, title: `${run.name} ${run.state.word} on ${whereOf(run)}`, meta: clip(why || `#${run.n} · ${run.title}`, 180), ...leads({ run: run.id }) }
}

// passes tells of a commit once, when all that ran on it has ended and nothing failed. The last to end may be one that was
// cancelled or left out.
function passes(runs, news) {
  const commits = new Map(news.map((run) => [`${branchOf(run)} ${run.sha}`, run]))
  return [...commits].flatMap(([id, run]) => {
    const own = runs.filter((one) => `${branchOf(one)} ${one.sha}` === id)
    if (own.some(({ state }) => state.live || state.bad)) return []
    const names = [...new Set(own.filter(passed).map(({ name }) => name))]
    if (!names.length) return []
    const key = `passed ${id} ${own.reduce((all, { attempt }) => all + attempt, 0)}`.slice(0, 250)
    return [{ key, title: `${names.length > 2 ? plural(names.length, 'workflow') : listed(names)} passed on ${whereOf(run)}`, meta: clip(run.title, 180), ...leads(own.length > 1 ? { branch: branchOf(run) } : { run: run.id }) }]
  })
}
