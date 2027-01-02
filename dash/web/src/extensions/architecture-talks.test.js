// What is presented on the map: a plan as a comparison of what there is with what there would be, the scenes an AI
// makes, and the answers of the person, which wait until it asks for them.
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { Desks } from '../../../internal/extensions/builtin/architecture/ai/desks.js'
import { toolsOf } from '../../../internal/extensions/builtin/architecture/ai/tools.js'
import { Desk } from '../../../internal/extensions/builtin/architecture/desk.js'
import manifest from '../../../internal/extensions/builtin/architecture/forge-extension.json'
import { Atlas } from '../../../internal/extensions/builtin/architecture/map/atlas.js'
import { tidy } from '../../../internal/extensions/builtin/architecture/map/book.js'
import { changesOf, headline, wordsOf } from '../../../internal/extensions/builtin/architecture/map/compare.js'
import { openIn, paperOf, talkOf, TALKS, talksIn, withTalk } from '../../../internal/extensions/builtin/architecture/map/talks.js'
import { planned, planOf } from '../../../internal/extensions/builtin/architecture/read/plan.js'
import { Talks } from '../../../internal/extensions/builtin/architecture/view/talk.js'
import { wishOf } from '../../../internal/extensions/builtin/architecture/view/wish.js'
import { fakeBridge } from './fake-bridge.js'
import { gitBridge, tinyRepo } from './git-bridge.js'
import { linksIn, readProject } from './read-project.js'

vi.stubGlobal('fetch', async () => new Response(readFileSync('../internal/extensions/kit/lucide.json')))

const SHOP = {
  'web/page.js': "import { price } from '../core/price.js'\nexport const page = price\n",
  'web/card.js': 'export const card = 1\n',
  'core/price.js': "import { read } from '../store/read.js'\nexport const price = read\n",
  'store/read.js': "import 'pg'\nexport const read = 1\n",
}

describe('a plan', () => {
  const state = readProject(SHOP)
  const seen = (plan, book = {}) => {
    const { state: after, moved } = planned(state, planOf(plan))
    return new Atlas({ before: state, after, moved, sizes: new Map(), book: tidy(book), name: 'shop' })
  }
  const said = (atlas) => changesOf(atlas).map(({ say }) => wordsOf(atlas, say))
  it('is nothing where nothing in it makes sense', () => {
    expect([planOf(null), planOf({ add: [{}], link: [{ from: 'a' }, { from: 'a', to: 'a' }], remove: [3] })]).toEqual([null, null])
  })
  it('puts a part that is to come on the map, with what it is to use', () => {
    const atlas = seen({ add: [{ path: 'mail', about: 'Sends the receipts' }], link: [{ from: 'core', to: 'mail' }, { from: 'mail', to: 'system:smtp' }] })
    expect(atlas.get('mail').was).toBe('new')
    expect(said(atlas)).toEqual(expect.arrayContaining([expect.stringContaining('New part mail')]))
    expect(atlas.road('core', 'mail').was).toBe('new')
  })
  it('is held against the rules and finds circles before there is a line of it', () => {
    const atlas = seen({ link: [{ from: 'store', to: 'web' }] }, { rules: [{ id: 'r', from: 'store', never: 'web' }] })
    expect(headline(atlas)).toMatch(/1 broken rule, 1 new circle/)
  })
  it('takes parts away and cuts links', () => {
    expect(linksIn(planned(state, planOf({ remove: ['core'] })).state)).toEqual([])
    const { state: cut } = planned(state, planOf({ unlink: [{ from: 'store', to: 'package:npm:pg' }, { from: 'web', to: 'core' }] }))
    expect([linksIn(cut), cut.outside.size, state.outside.size]).toEqual([['core/price.js -> store/read.js'], 0, 1])
  })
  it('moves a folder with all that leads to it, and knows it as the same', () => {
    const { state: after, moved } = planned(state, planOf({ move: [{ from: 'core', to: 'shared/core' }] }))
    expect(linksIn(after)).toEqual(['shared/core/price.js -> store/read.js', 'web/page.js -> shared/core/price.js'])
    expect([...moved]).toEqual([['core/price.js', 'shared/core/price.js']])
    expect(said(seen({ move: [{ from: 'core', to: 'shared/core' }] })).join()).not.toContain('New part')
  })
  it('is the same state when it is made again, and leaves the one it is made of alone', () => {
    const plan = planOf({ add: [{ path: 'mail' }] })
    expect(planned(state, plan).state).toBe(planned(state, plan).state)
    expect(state.files.size).toBe(4)
  })
})

describe('a presentation', () => {
  const talk = (more) => talkOf({ id: 't1', title: 'Mail', by: 'Claude Code', when: 1_790_000_000_000, scenes: [{ title: 'Now', text: 'As it is.', where: { parts: ['core'] } }, { where: {}, ask: { question: 'Where?', options: ['Here', { title: 'There', about: 'Slower' }] } }], ...more })
  it('keeps what makes sense, and an answer only where something is asked', () => {
    expect(talkOf({ id: 't', title: 'x', scenes: [] })).toBe(null)
    const { answers, scenes } = talk({ answers: { 0: { chosen: ['x'] }, 1: { chosen: ['Here'], text: ' ok ' }, 9: {} } })
    expect([Object.keys(answers), answers[1].text, scenes[1].ask.options]).toEqual([['1'], 'ok', [{ title: 'Here' }, { title: 'There', about: 'Slower' }]])
  })
  it('is one of the last few that are kept, the newest first', () => {
    let value
    for (let i = 0; i < 15; i++) value = withTalk(value, talk({ id: `t${i}` }))
    expect([value.list.length, value.list[0].id]).toEqual([12, 't14'])
    expect(withTalk(value, talk({ id: 't9' })).list.map(({ id }) => id).slice(0, 2)).toEqual(['t9', 't14'])
  })
  it('is a paper with what was decided', () => {
    const paper = paperOf(talk({ answers: { 1: { chosen: ['There'], text: 'Later' } } }))
    for (const words of ['# Mail', 'Presented by Claude Code on 2026-', '## 1. Now', '**Where?**', '- [ ] Here', '- [x] There: Slower', '> Later']) expect(paper).toContain(words)
    expect(paperOf(talk())).toContain('Not answered.')
    expect([openIn(talk()), openIn(talk({ done: true }))]).toEqual([1, 0])
  })
  it('opens by its id, and a plan goes along to the page as it is', () => {
    expect(wishOf({ talk: 't1', scene: 2, lens: 'tests', layers: true })).toMatchObject({ talk: 't1', scene: 2, lens: 'tests', layers: true })
    expect(wishOf({ lens: 'rot', compare: { from: 'now', to: 'the plan', plan: { add: [{ path: 'mail' }], junk: 1 } } })).toMatchObject({ lens: undefined, compare: { plan: { add: [{ path: 'mail' }] } } })
  })
})

describe('on the page', () => {
  let store
  let studio
  let talks
  let went
  beforeEach(async () => {
    store = fakeBridge().bridge.store
    went = []
    await store.set({ ...TALKS, value: withTalk(null, talkOf({ id: 't1', title: 'Mail', by: 'Claude', when: 1, scenes: [{ where: { parts: ['core'] } }, { where: { compare: { from: 'now', to: 'x' } }, ask: { question: 'Where?', options: ['Here', 'There'] } }, { text: 'The end' }] })) })
    studio = { project: { id: 'p1' }, forge: { for: () => ({ store }) }, view: { lens: 'busy', layers: false, solid: false }, picked: [], film: { on: false }, map: { fit() {} }, draw() {}, attempt: (work) => work(), whole: vi.fn(), set: vi.fn((more) => Object.assign(studio.view, more)), letGo: () => Object.assign(studio, { picked: [], road: null, change: null }), leaveCompare: vi.fn(() => (studio.compare = null)), talk: vi.fn() }
    talks = studio.talks = new Talks(studio, { go: async (where) => { went.push(where); studio.picked = where.parts ?? []; studio.compare = where.compare ?? null } })
    await talks.open('t1')
  })
  it('goes from scene to scene, and leaves the map as one had it', async () => {
    expect([went[0], studio.view.lens]).toEqual([{ parts: ['core'] }, ''])
    await talks.step(1)
    await talks.step(1)
    expect([talks.at, studio.leaveCompare.mock.calls.length, studio.whole.mock.calls.length]).toEqual([2, 1, 1])
    await talks.step(1)
    expect(talks.at).toBe(2)
    talks.leave()
    expect([talks.on, studio.view.lens]).toEqual([false, 'busy'])
  })
  it('lets one look around, and knows the way back', async () => {
    expect(talks.strayed).toBe(false)
    studio.picked = ['web']
    expect(talks.strayed).toBe(true)
    await talks.to(talks.at)
    expect([talks.strayed, studio.picked]).toEqual([false, ['core']])
  })
  it('keeps an answer for whoever asked, and goes on', async () => {
    await talks.to(1)
    talks.typed.set(1, { chosen: ['Here'], text: ' As before ' })
    await talks.answer()
    expect(talks.at).toBe(2)
    expect(talksIn((await store.get(TALKS)).value)[0].answers[1]).toMatchObject({ chosen: ['Here'], text: 'As before' })
    talks.tell()
    expect(studio.talk.mock.calls[0][0]).toContain('- Where? Here, and wrote: As before')
    await talks.done()
    expect((await store.get(TALKS)).value.list[0].done).toBe(true)
  })
})

describe('the tools', () => {
  let repo
  let call
  let tools
  let sent
  let open
  beforeAll(() => {
    repo = tinyRepo()
    repo.commit(SHOP, 'First')
  }, 30_000)
  afterAll(() => repo.end())
  beforeEach(() => {
    open = true
    sent = []
    const { bridge, opened } = fakeBridge({ 'map.json': JSON.stringify({ forge_architecture: 1, rules: [{ id: 'low', from: 'store', never: 'web' }] }) }, { base64: true })
    call = { ...bridge, ...gitBridge(repo.folder, manifest), project: { get: async () => ({ id: 'p1', name: 'shop', root: '/shop' }) }, by: 'Claude Code', signal: new AbortController().signal, bus: { send: async () => {} }, opened }
    tools = toolsOf(new Desks(), { picture: null, shown: async (_call, data) => (sent.push(data), open) })
  })
  const kept = async () => talksIn((await call.store.get(TALKS)).value)

  it('judge a plan before it is built', async () => {
    const said = await tools.changes({ plan: { add: [{ path: 'mail' }], link: [{ from: 'store', to: 'web' }] } }, call)
    expect(said).toMatch(/1 broken rule/)
    expect(said).toContain('New part mail')
    await expect(tools.changes({ plan: { remove: ['nowhere'] } }, call)).rejects.toThrow('The plan speaks of what is not there: nowhere')
    await expect(tools.changes({ plan: {} }, call)).rejects.toThrow('The plan is empty')
  })
  it('present scenes that lead to what they name', async () => {
    const said = await tools.present({ title: 'Mail', about: 'Where it goes.', scenes: [{ title: 'Now', parts: ['core'], pins: [{ at: 'store', text: 'All reads go here' }] }, { title: 'The plan', plan: { add: [{ path: 'mail', about: 'Sends' }] }, ask: { question: 'So?', options: [{ title: 'Yes' }, { title: 'No' }] } }] }, call)
    const [talk] = await kept()
    expect(talk).toMatchObject({ title: 'Mail', by: 'Claude Code', scenes: [{ where: { parts: ['core'] }, pins: [{ at: 'store' }] }, { where: { compare: { from: 'now', to: 'the plan', plan: { add: [{ path: 'mail' }] } } } }] })
    expect(sent.at(-1).where).toEqual({ talk: talk.id })
    expect(said).toContain('It asks 1 question')
  })
  it('say which scene names what is not there', async () => {
    await expect(tools.present({ title: 'x', scenes: [{ parts: ['core'] }, { title: 'Two', parts: ['nowhere'] }] }, call)).rejects.toThrow('Scene 2, "Two": The map has no part nowhere')
    expect(await kept()).toEqual([])
  })
  it('wait for the answers, and tell them', async () => {
    await expect(tools.answers({}, call)).rejects.toThrow('Nothing was presented')
    await tools.present({ title: 'Mail', scenes: [{ ask: { question: 'Where?', options: [{ title: 'Here' }] } }] }, call)
    expect(await tools.answers({}, call)).toContain('Where? No answer yet.')
    const waits = tools.answers({ wait: 5 }, call)
    await call.store.update(TALKS, (value) => ({ list: value.list.map((one) => ({ ...one, answers: { 0: { chosen: ['Here'], text: 'Sure', when: 1 } } })) }))
    expect(await waits).toContain('Where? Answer: Here, and wrote: Sure')
  })
})

describe('a desk', () => {
  it('compares a plan with the project as it is, and shows no text of what is not written', async () => {
    const state = readProject(SHOP)
    const desk = new Desk(fakeBridge().bridge)
    desk.resolve = async () => ({ commit: 'c1', now: true })
    desk.state = async () => state
    const both = await desk.between({ plan: planOf({ add: [{ path: 'mail', about: 'Sends' }] }), from: 'now' })
    expect([both.before, both.after.files.has('mail/to be written'), desk.diffOf(both, 'mail'), await desk.before(both, 3)]).toEqual([state, true, '', []])
    expect(desk.atlas({ ...both, name: 'shop' }).said('mail').about).toBe('Sends')
  })
})
