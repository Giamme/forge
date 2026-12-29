// A project as the page and the tools work with it: what a run or one of its tasks changed, what is kept between
// visits, and the marks the app's own lists show of it.
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { Desks } from '../../../internal/extensions/builtin/architecture/ai/desks.js'
import { Desk, taskOf } from '../../../internal/extensions/builtin/architecture/desk.js'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { signsOf } from '../../../internal/extensions/builtin/architecture/signs.js'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge, tinyRepo } from './git-bridge.js'

const FIRST = {
  'go.mod': 'module x.com/shop',
  'web/page.go': 'package web\n\nimport "x.com/shop/core"\n\nfunc Page() { core.Price() }\n',
  'core/price.go': 'package core\n\nfunc Price() int { return rate() }\n',
  'core/rate.go': 'package core\n\nfunc rate() int { return 1 }\n',
}

let repo
let at // names of commits
beforeAll(() => {
  repo = tinyRepo()
  at = { first: repo.commit(FIRST, 'First') }
  // A run of two tasks: one closes a circle, the other only adds a word.
  repo.git('switch', '-q', '-c', 'forge/r1-integration')
  repo.git('switch', '-q', '-c', 'forge/r1/circle')
  repo.commit({ 'core/rate.go': 'package core\n\nimport "x.com/shop/web"\n\nfunc rate() int { web.Page(); return 1 }\n' }, 'Circle')
  repo.git('switch', '-q', 'forge/r1-integration')
  repo.git('merge', '-q', '--no-ff', '-m', 'forge: merge circle', 'forge/r1/circle')
  at.circle = repo.git('rev-parse', 'HEAD')
  at.end = repo.commit({ 'web/text.go': 'package web\n\nconst Text = "Hi"\n' }, 'A word')
  repo.git('branch', 'forge/r1/later', at.first)
  // The second task of another run is split: forge gathers its parts on a branch of their own.
  repo.git('switch', '-q', '-c', 'forge/r5-integration', at.first)
  repo.git('switch', '-q', '-c', 'forge/r5--shop-integration')
  repo.git('switch', '-q', '-c', 'forge/r5--shop/door')
  repo.commit({ 'web/door.go': 'package web\n\nfunc Door() {}\n' }, 'A door')
  repo.git('switch', '-q', 'forge/r5--shop-integration')
  repo.git('merge', '-q', '--no-ff', '-m', 'forge: merge door', 'forge/r5--shop/door')
  at.door = repo.git('rev-parse', 'HEAD')
  repo.git('switch', '-q', '-c', 'forge/r5--shop/window')
  at.window = repo.commit({ 'web/window.go': 'package web\n\nfunc Window() {}\n' }, 'A window')
  repo.git('switch', '-q', '-c', 'forge/r2-integration', at.first)
  at.quiet = repo.commit({ 'web/text.go': 'package web\n\nconst Text = "Hi"\n' }, 'A word')
  repo.git('switch', '-q', 'main')
}, 30_000)
afterAll(() => repo.end())

const RUNS = {
  k1: { key: 'k1', run_id: 'r1', goal: 'Close the circle', base: 'main', integration: { base: '' }, tasks: [{ id: 'circle', title: 'Let the core show itself' }] },
  k2: { key: 'k2', run_id: 'r2', goal: 'Say hi', base: 'main' },
  k3: { key: 'k3', run_id: 'r3', goal: 'Gone', base: 'main', final_review: { tip: 'abcdef1234' } },
  k4: { key: 'k4', run_id: 'r4', goal: 'Early', base: 'main', integration: {} },
  k5: { key: 'k5', run_id: 'r5', goal: 'A shop to walk into', base: 'main', tasks: [{ id: 'prices', title: 'Prices' }, { id: 'shop', title: 'The shop', decomposition: { sub: { key: 'k5/shop', run_id: 'r5--shop' }, tasks: [{ id: 'door', title: 'A door' }, { id: 'window', title: 'window' }] } }] },
}
let project
let bridge
let desk
beforeEach(async () => {
  project = fakeBridge({}, { base64: true })
  bridge = { ...project.bridge, ...gitBridge(repo.folder, manifest), project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) }, runs: { get: async ({ run }) => ({ run: RUNS[run] }) }, signal: new AbortController().signal }
  desk = new Desk(bridge)
  await desk.open()
})

describe('what a run changed', () => {
  it('goes from where it began to where it stands', async () => {
    expect(await desk.runPair(RUNS.k1)).toEqual({ from: at.first, to: at.end })
    expect(await desk.pairFor({ run: 'k1' })).toEqual({ from: at.first, to: at.end, title: 'Close the circle', called: ['its start', 'the run'] })
  })
  it('and one task of it: the merge that brought it in, or its own branch', async () => {
    expect(await desk.taskPair(RUNS.k1, 'circle')).toEqual({ from: at.first, to: at.circle, direct: true })
    expect(await desk.taskPair(RUNS.k1, 'later')).toEqual({ from: at.end, to: at.first })
    expect(await desk.taskPair(RUNS.k1, 'nope')).toBeNull()
    // It is called by its title, where the run says one.
    expect(await desk.pairFor({ run: 'k1', task: 'circle' })).toMatchObject({ title: 'Let the core show itself', called: ['before it', 'circle'] })
    expect((await desk.pairFor({ run: 'k1', task: 'later' })).title).toBe('later')
  })
  it('and one part of a task that was split, by its path, on the branch of the parts or in the task they went into', async () => {
    expect(await desk.pairFor({ run: 'k5', task: 'shop/door' })).toEqual({ from: at.first, to: at.door, direct: true, title: 'A door', called: ['before it', 'shop/door'] })
    // One that is not in yet; its title says no more than its id.
    expect(await desk.pairFor({ run: 'k5', task: 'shop/window' })).toMatchObject({ from: at.door, to: at.window, title: 'shop/window' })
    expect(await desk.taskPair(RUNS.k5, 'shop/roof')).toBeNull()
    expect(await desk.taskPair(RUNS.k5, 'prices/tag')).toBeNull()
    // The task is in, and forge has put the branches away.
    const branches = ['forge/r5-integration', 'forge/r5--shop-integration', 'forge/r5--shop/door', 'forge/r5--shop/window']
    const held = branches.map((name) => [name, repo.git('rev-parse', name)])
    repo.git('switch', '-q', 'forge/r5-integration')
    repo.git('merge', '-q', '--no-ff', '-m', 'forge: merge shop', 'forge/r5--shop-integration')
    const tip = repo.git('rev-parse', 'HEAD')
    repo.git('switch', '-q', 'main')
    repo.git('branch', '-q', '-D', ...branches)
    try {
      const done = { ...RUNS.k5, final_review: { base: at.first, tip } }
      const later = new Desk(bridge)
      expect(await later.taskPair(done, 'shop')).toEqual({ from: at.first, to: tip, direct: true })
      expect(await later.taskPair(done, 'shop/door')).toEqual({ from: at.first, to: at.door, direct: true })
    } finally {
      for (const [name, commit] of held) repo.git('branch', '-q', name, commit)
    }
  })
  it('is known by the commit its review looked at, once its branch is gone', async () => {
    expect(await desk.runPair({ ...RUNS.k3, final_review: { base: at.first, tip: at.end } })).toEqual({ from: at.first, to: at.end })
    await expect(desk.pairFor({ run: 'k3' })).rejects.toMatchObject({ kind: 'gone' })
    await expect(desk.pairFor({ run: 'k1', task: 'nope' })).rejects.toThrow('The task nope has no commits here')
  })
  it('says when there is nothing yet', async () => {
    repo.git('branch', 'forge/r4-integration', 'main')
    try {
      await expect(desk.pairFor({ run: 'k4' })).rejects.toMatchObject({ kind: 'early', message: 'Nothing is committed for this run yet' })
    } finally {
      repo.git('branch', '-q', '-D', 'forge/r4-integration')
    }
  })
  it('names the task in the words of a merge', () => {
    expect(['forge: merge circle', 'forge: merge group g1 (a, b)', "Merge branch 'forge/r1/login'", "Merge branch 'side/x' into main", 'Add a word'].map(taskOf)).toEqual(['circle', 'a, b', 'login', 'side/x', ''])
  })
})

// Somebody else's clone: what was pushed since it was last fetched is only on the remote.
describe('a pull request', () => {
  let far
  let near
  let ours
  let was
  beforeAll(() => {
    far = tinyRepo()
    far.commit(FIRST, 'First')
    far.git('switch', '-q', '-c', 'feat/words')
    was = far.commit({ 'web/text.go': 'package web\n\nconst Text = "Hi"\n' }, 'A word')
    near = tinyRepo()
    near.git('remote', 'add', 'origin', far.folder)
    near.git('fetch', '-q', 'origin')
    near.git('reset', '-q', '--hard', 'origin/main')
  })
  afterAll(() => [far, near].forEach((one) => one.end()))
  beforeEach(async () => {
    ours = new Desk({ ...project.bridge, ...gitBridge(near.folder, manifest) })
    await ours.open()
  })

  it('is what its branch brings to another, by the names people know', async () => {
    expect(await ours.pullPair({ branch: 'feat/words', base: 'main', pull: 7, title: 'Say hi' })).toEqual({
      id: 'pull origin/feat/words origin/main',
      title: 'Say hi',
      icon: 'git-pull-request',
      from: 'origin/main',
      to: 'origin/feat/words',
      called: ['main', 'feat/words'],
      branch: 'feat/words',
      base: 'main',
      pull: 7,
    })
    // Without a base it is the branch the others start from, and its commit is as good as its name.
    expect(await ours.pullPair({ commit: was, branch: 'feat/words' })).toMatchObject({ from: 'origin/main', to: 'origin/feat/words', title: 'feat/words', icon: 'git-branch' })
    expect(await ours.pullPair({ commit: was })).toMatchObject({ from: 'origin/main', to: was, called: ['main', was.slice(0, 7)] })
    // A branch only the remote has goes by its own name everywhere.
    expect(await ours.resolve('feat/words')).toEqual({ commit: was, now: false })
    await expect(ours.resolve('feat/other')).rejects.toThrow('This project has no branch, tag or commit feat/other. One that only a remote has must be fetched first.')
  })
  it('that this clone has not, or not all of, says what would bring it', async () => {
    const now = far.commit({ 'web/more.go': 'package web\n' }, 'More')
    far.git('update-ref', 'refs/pull/7/head', now)
    // An older state of the branch is here, which one can look at meanwhile.
    expect(await ours.pullPair({ branch: 'feat/words', base: 'main', commit: now, pull: 7 })).toMatchObject({ to: 'origin/feat/words', away: { remote: 'origin', ref: 'pull/7/head' } })
    const other = await ours.pullPair({ branch: 'patch-1', commit: now })
    expect(other).toEqual({ title: 'patch-1', away: { remote: 'origin', ref: 'patch-1' } })
    expect(await ours.pullPair({ commit: now, pull: 7 })).toEqual({ title: 'Pull request #7', away: { remote: 'origin', ref: 'pull/7/head' } })
    // Fetched, it is found by the commit.
    expect(await ours.git.fetch('origin', 'pull/7/head')).toBe(now)
    expect(await ours.pullPair({ branch: 'patch-1', commit: now, pull: 7 })).toMatchObject({ to: now, called: ['main', 'patch-1'] })
  })
  it('is not fetched when the person says no, and git says why when it can’t', async () => {
    await expect(ours.git.fetch('origin', 'nope')).rejects.toThrow(/couldn't find remote ref nope/)
    ours.git.forge = { act: async () => Promise.reject(Object.assign(new Error('no'), { kind: 'cancelled' })) }
    expect(await ours.git.fetch('origin', 'feat/words')).toBeNull()
  })
  it('of a repository without a remote or a branch to start from says so', async () => {
    await expect(desk.pullPair({ branch: 'nope' })).rejects.toThrow('nope is not in this clone, and it knows no remote to fetch it from.')
    expect(await desk.pairFor({ run: 'k1' })).not.toHaveProperty('branch')
    RUNS.k1.repo_branch = 'main'
    expect(await desk.pairFor({ run: 'k1' })).toMatchObject({ branch: 'forge/r1-integration', base: 'main', called: ['main', 'the run'] })
    delete RUNS.k1.repo_branch
  })
})

describe('what is read', () => {
  it('is the same state for the same commit, and only so many are held', async () => {
    const one = await desk.state(at.first)
    expect(await desk.state(at.first)).toBe(one)
    expect((await desk.resolve('main')).commit).toBe(at.first)
    await expect(desk.resolve('nope')).rejects.toThrow('This project has no branch, tag or commit nope.')
  })
  it('is the branch others start from', async () => {
    expect((await desk.trunk()).name).toBe('main')
    expect(await desk.trunk('main')).toBeNull()
  })
  it('of files beside each other comes when their folder is opened, and is kept', async () => {
    const state = await desk.state(at.first)
    expect(desk.wantsNear(state, 'core')).toBe(true)
    expect(await desk.near(state, 'core')).toBe(true)
    expect(state.near).toEqual([{ from: 'core/price.go', to: 'core/rate.go', at: [[3, 'near', ['rate']]] }])
    expect([desk.wantsNear(state, 'core'), desk.wantsNear(state, 'web'), await desk.near(state, 'core')]).toEqual([false, false, false])
    await desk.keep.saving
    const { act } = bridge
    const later = new Desk({ ...bridge, act: async (name, fields) => (name === 'blobs' ? Promise.reject(new Error('read again')) : act(name, fields)) })
    await later.open()
    const again = await later.state(at.first)
    expect(await later.near(again, 'core')).toBe(true)
    expect(again.near).toEqual(state.near)
  })
})

describe('a comparison in a few words', () => {
  it('is kept, until the words on the map change', async () => {
    const said = await desk.told({ from: at.first, to: at.end })
    expect(said).toMatchObject({ words: '1 new circle, 1 new link', first: expect.stringContaining('now need each other'), bad: 1, count: 2, one: at.first, two: at.end })
    const other = new Desk(bridge)
    await other.open()
    expect(await other.told({ from: at.first, to: at.end }, { known: true })).toEqual(said)
    await other.book.change({ title: 'Name it', edits: [[['parts', 'web', 'title'], 'Pages']] })
    expect(await other.told({ from: at.first, to: at.end }, { known: true })).toBeNull()
    expect((await other.told({ from: at.first, to: at.end })).first).toContain('Pages')
  })
})

describe('the marks in the app', () => {
  const rows = [{ project: 'p1', run: 'k1', status: 'done', branch: 'forge/r1-integration' }, { project: 'p1', run: 'k2', status: 'done', branch: 'forge/r2-integration' }, { project: 'p1', run: 'k3', status: 'done', branch: '' }]
  const signs = signsOf(new Desks())
  const ask = (piece, all = rows) => signs[piece](all, bridge)
  it('say nothing of a project nobody has looked at on the map', async () => {
    expect(await ask('run-mark')).toEqual([null, null, null])
    expect(await ask('run-part')).toEqual([{}, {}, null])
    expect(await ask('runs-entry')).toEqual([{}, {}, null])
  })
  it('say what a run does, in red when it wants a look', async () => {
    await desk.state(at.first)
    await desk.keep.saving
    const [first, second, gone] = await ask('run-mark')
    expect(first).toEqual({ lamp: 'red', text: '1 new circle', title: 'Architecture: 1 new circle, 1 new link' })
    expect([second, gone]).toEqual([null, null])
    expect(await ask('runs-mark')).toEqual([first, null, null])
    // Where the mark stands, the menu of the row needs no entry.
    expect(await ask('runs-entry')).toEqual([null, {}, null])
    expect(await ask('run-part')).toEqual([{ lamp: 'red' }, {}, null])
  })
  it('count what there is where its words are too long for a mark', async () => {
    const mark = async (said) => (await signsOf({ at: (_call, ask) => ask({ pairOf: async () => ({ from: 'a', to: 'b' }), told: async () => said }) })['run-mark']([rows[0]], bridge))[0]
    const words = 'The same parts and links; other addresses, data or packages'
    expect(await mark({ words, bad: 0, count: 1 })).toEqual({ text: '1 change', title: `Architecture: ${words}` })
    expect((await mark({ words, bad: 0, count: 2 })).text).toBe('2 changes')
    expect(await mark({ words: '1 rule holds again, 1 link gone', bad: 0, count: 2 })).toEqual({ text: '1 rule holds again', title: 'Architecture: 1 rule holds again, 1 link gone' })
  })
  it('lead from a task, a finding and a project to the map', async () => {
    expect(await ask('task-entry', [{ run: 'k1', task: 'circle' }, { run: 'k1', task: 'nope' }])).toEqual([{}, null])
    expect(await ask('finding-entry', [{ file: 'a.go:3' }, { file: '' }])).toEqual([{}, null])
    expect(await ask('project-part', [{ project: 'p1' }])).toEqual([{}])
  })
  it('stay away when a run cannot be read', async () => {
    bridge.runs.get = async () => Promise.reject(new Error('gone'))
    expect(await signsOf(new Desks())['run-mark'](rows, bridge)).toEqual([null, null, null])
  })
})

describe('the files it reads', () => {
  it('come with those that may be asked for next where git is asked anyway, and are asked for once', async () => {
    const state = await desk.state(at.first)
    const asked = []
    const { git } = desk
    const blobs = git.blobs.bind(git)
    git.blobs = (wanted, ...rest) => asked.push(wanted.map(({ path }) => path).sort()) && blobs(wanted, ...rest)
    desk.recent.clear()
    expect([...(await desk.texts(state, ['web/page.go'], ['core/price.go', 'core/none.go'])).keys()]).toEqual(['web/page.go'])
    expect(asked).toEqual([['core/price.go', 'web/page.go']])
    expect((await desk.texts(state, ['core/price.go'], ['core/rate.go'])).get('core/price.go')).toBe(FIRST['core/price.go'])
    expect(asked).toHaveLength(1)
  })
  it('come as far as the answer has room for them', async () => {
    const files = [['a', 1_500_000], ['b', 800_000], ['c', 300_000], ['d', 90_000]].map(([path, size]) => ({ path, blob: path, size }))
    const state = { all: new Map(files.map((file) => [file.path, file])) }
    const asked = []
    desk.git = { blobs: async (wanted, give) => (asked.push(wanted.map(({ path }) => path)), wanted.forEach(({ blob }) => give(blob, blob))) }
    // Of 2.4 million bytes in one answer the first takes most; what does not fit is left out, and what does comes.
    await desk.texts(state, ['a'], ['b', 'c', 'd'])
    expect(asked).toEqual([['a', 'b', 'd']])
  })
})
