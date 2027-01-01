import { act, renderHook } from '@testing-library/react'
import { createElement } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fakeSocket, Providers, stubFetch } from '@/test/fakes'
import { partTask, runSummary, splitTask } from '@/test/runs'
import {
  afterOf,
  DEFAULT_DRAFT,
  draftNow,
  draftProblem,
  dwarvesOf,
  earlierGoals,
  gateOf,
  goalOf,
  GOALS_KEY,
  keepGoal,
  ofPlan,
  placesOf,
  placesText,
  plannerLines,
  planRequest,
  planWords,
  readDraft,
  specWords,
  stageRequest,
  useDraft,
  writeGoal,
  type Draft,
  type Plan,
} from './plans'
import { PrefsStore } from './prefs'

afterEach(() => vi.unstubAllGlobals())

function prefs(values: Record<string, unknown> = {}): PrefsStore {
  stubFetch()
  const store = new PrefsStore()
  store.replace(values)
  return store
}

// writing is a draft as the panels write it.
function writing() {
  const store = prefs()
  const socket = fakeSocket()
  const { result } = renderHook(() => useDraft(), { wrapper: ({ children }) => createElement(Providers, { socket, prefs: store, children }) })
  return { change: (next: Partial<Draft>) => act(() => result.current[1](next)), now: () => draftNow(store) }
}

it('reads a model as its plate does', () => {
  expect(['opus', 'sol:high:codex', 'sol:high,opus,luna:low'].map(specWords)).toEqual(['opus', 'sol high', 'sol high +2'])
})

it('tells a planner’s plan in a line, and leaves its other words', () => {
  const block = (body: string) => `Here is the plan.\n\n\`\`\`forge-plan\n${body}\n\`\`\`\n\nTwo things to know.`
  expect(planWords(block('{"tasks": [{"id": "a"}, {"id": "b"}]}'))).toBe('Here is the plan.\n\nWrote a plan of 2 tasks: a, b.\n\nTwo things to know.')
  expect(planWords(block('{"tasks": []}'))).toContain('Wrote a plan with no tasks.')
  expect(planWords(block('{"tasks": [{"id"'))).toContain('Wrote a plan.')
  expect(planWords('```forge-plan\n{"tasks": [{"id": "a"}]}')).toBe('Wrote a plan of 1 task: a.') // never closed
  expect(planWords('No plan, only `code`.')).toBe('No plan, only `code`.')
})

it('says how many dwarves start at once: those of the parts of a task that is split, no more than the run may have', () => {
  const planned = (id: string, wave: number) => ({ id, title: id, difficulty: null, deps: [], files: [], dwarf: null, qa: null, wave })
  const tasks = [planned('cart', 1), planned('prices', 1), planned('docs', 2)]
  const inner = splitTask([partTask('lines'), partTask('rules')], { id: 'cart-code' })
  const run = { tasks: [splitTask([inner, partTask('cart-rules'), partTask('cart-tests', { deps: ['cart-code'] })])] }
  expect(dwarvesOf(tasks, 3)).toBe(2)
  expect([8, 3].map((most) => dwarvesOf(tasks, most, run))).toEqual([4, 3])
  expect(dwarvesOf([], 3, run)).toBe(0)
})

describe('the goals kept with their plans', () => {
  it('keeps a goal by its plan, the newest first, and the newest twelve of them', () => {
    const p = prefs()
    for (let i = 1; i <= 14; i++) keepGoal(p, `p${i}`, `Goal ${i}`)
    keepGoal(p, 'p13', 'Goal 13, written again')
    const kept = p.get(GOALS_KEY) as { plan: string; goal: string }[]
    expect(kept.map((k) => k.plan)).toEqual(['p13', 'p14', 'p12', 'p11', 'p10', 'p9', 'p8', 'p7', 'p6', 'p5', 'p4', 'p3'])
    expect(kept[0].goal).toBe('Goal 13, written again')
  })

  it('drops the oldest when they grow long, and never the one just written', () => {
    const p = prefs()
    keepGoal(p, 'short', 'A sentence')
    keepGoal(p, 'long', 'x'.repeat(99_995))
    keepGoal(p, 'spec', 'y'.repeat(200_000))
    expect((p.get(GOALS_KEY) as { plan: string }[]).map((k) => k.plan)).toEqual(['spec', 'long'])
  })

  it('says a plan’s whole goal: as forge’s list has it, else as it was written, else its first line', () => {
    const p = prefs({ [GOALS_KEY]: [{ plan: 'p1', goal: 'Paginate the search\n\nCursor, not offset.' }, 'not a goal'] })
    expect(goalOf(p, { key: 'p1', goal: 'Paginate the search' }, 'The request\n')).toBe('The request')
    expect(goalOf(p, { key: 'p1', goal: 'Paginate the search', request: 'As forge kept it' })).toBe('As forge kept it')
    expect(goalOf(p, { key: 'p1', goal: 'Paginate the search' })).toBe('Paginate the search\n\nCursor, not offset.')
    expect(goalOf(p, { key: 'p2', goal: ' Made in a terminal ' }, null)).toBe('Made in a terminal')
    expect(goalOf(p, { key: 'p3', goal: null })).toBe('')
  })
})

describe('a goal that goes on from a run', () => {
  const after = { key: 'k1', title: 'The tests fail at the end' }

  it('names it in the request, and is kept with it', () => {
    const draft = { ...DEFAULT_DRAFT, goal: 'Fix it', repo: '/src/shop', after, planner: 'opus:high', profile: 'lite', gate: 'always', parallel: 2 } as const
    expect(planRequest(draft)).toEqual({ kind: 'run.plan', repo: '/src/shop', goal: 'Fix it', after: 'k1', planner: 'opus:high', profile: 'lite', gate: 'always', max_parallel: 2 })
    expect(readDraft(JSON.parse(JSON.stringify(draft)))).toEqual(draft)
    for (const odd of [undefined, 'k1', {}, { key: 'k1' }, { key: 1, title: 'x' }]) expect(readDraft({ goal: 'x', after: odd }).after).toBeNull()
    // Where the work and the user's branch are together already.
    const there = { ...draft, after: { ...after, at: '3c3c' } }
    expect(planRequest(there)).toMatchObject({ after: 'k1', at: '3c3c' })
    expect(readDraft(JSON.parse(JSON.stringify(there)))).toEqual(there)
  })

  it('goes on from nothing once it is for another repository, or another goal takes its place', () => {
    const p = prefs()
    writeGoal(p, 'Fix it', '/src/shop', { after })
    expect(draftNow(p)).toMatchObject({ goal: 'Fix it', repo: '/src/shop', after })
    writeGoal(p, 'Something else')
    expect(draftNow(p)).toMatchObject({ goal: 'Something else', repo: '/src/shop', after: null })
  })

  it('keeps the branch and the commit that it needs, and no half of them', () => {
    const p = prefs()
    const newest = { branch: 'main', commit: '89e6b28a840e6067bc444b4b6ec160d4f24592c8' }
    writeGoal(p, 'Fix it', '/src/shop', { branch: 'main', newest })
    expect(draftNow(p)).toMatchObject({ branch: 'main', newest })
    expect(readDraft(JSON.parse(JSON.stringify(draftNow(p))))).toEqual(draftNow(p))
    for (const odd of [undefined, 'c0ffee', {}, { branch: 'main' }, { branch: 1, commit: 'c0ffee' }]) expect(readDraft({ goal: 'x', newest: odd }).newest).toBeNull()
    writeGoal(p, 'Something else')
    expect(draftNow(p)).toMatchObject({ branch: '', newest: null })
  })

  it('is planned when somebody picked how finely to split it, which forge would else take for one task', () => {
    const draft = { ...DEFAULT_DRAFT, goal: 'Fix it', repo: '/src/shop', level: 'medium' } as const
    expect(planRequest(draft)).toEqual({ kind: 'run.plan', repo: '/src/shop', goal: 'Fix it', gate: 'always', decompose_level: 'medium' })
    expect(planRequest({ ...draft, gate: 'never' })).toMatchObject({ gate: 'never' })
    expect(planRequest({ ...draft, level: '' })).toEqual({ kind: 'run.plan', repo: '/src/shop', goal: 'Fix it' })
  })

  it('is asked for as a stage, with the settings that differ and none of the models', () => {
    expect(stageRequest('k1')).toEqual({ kind: 'run.next', plan: 'k1' })
    expect(stageRequest('k1', { ...DEFAULT_DRAFT, profile: 'lite', gate: 'always', level: 'low', planner: 'sol', timeout: 600 })).toEqual({ kind: 'run.next', plan: 'k1', planner: 'sol', decompose_level: 'low', timeout: 600 })
  })

  it('is the run its plan follows', () => {
    expect(afterOf({ follows: null })).toBeNull()
    expect(afterOf({})).toBeNull()
    expect(afterOf({ follows: { key: 'k1', plan_dir: '/plans/a', goal: 'Carts', stage: 2 } })).toEqual({ key: 'k1', title: 'Carts' })
    expect(afterOf({ follows: { key: 'k1', plan_dir: '/plans/a', goal: null, stage: null, at: '3c3c' } })).toEqual({ key: 'k1', title: 'an earlier run', at: '3c3c' })
  })
})

describe('a goal that comes from a planning chat', () => {
  const chat = { key: 'c1', goal: 3 }

  it('names the chat in the request, and is kept with it', () => {
    const draft = { ...DEFAULT_DRAFT, goal: 'Paginate the search', repo: '/src/shop', chat }
    expect(planRequest(draft)).toEqual({ kind: 'run.plan', repo: '/src/shop', goal: 'Paginate the search', chat: 'c1', chat_goal: 3 })
    expect(planRequest({ ...draft, chat: { key: 'c1' } })).toEqual({ kind: 'run.plan', repo: '/src/shop', goal: 'Paginate the search', chat: 'c1' })
    expect(readDraft(JSON.parse(JSON.stringify(draft)))).toEqual(draft)
    for (const odd of [undefined, 'c1', {}, { goal: 3 }, { key: 1 }]) expect(readDraft({ goal: 'x', chat: odd }).chat).toBeNull()
  })

  it('still does when it is planned in another repository, but not once another goal takes its place', () => {
    const p = prefs()
    const goal = 'Paginate the search\n\nCursor, not offset.'
    writeGoal(p, goal, '/src/shop', { chat })
    writeGoal(p, `${goal} Keep the API stable.`, '/src/api', { chat })
    expect(draftNow(p)).toMatchObject({ repo: '/src/api', chat })
    writeGoal(p, 'Something else')
    expect(draftNow(p).chat).toBeNull()
  })

  it('is the one that its plan was made from', () => {
    expect(ofPlan({ origin: { kind: 'chat', key: 'c1', title: 'Search', message: 3 } })).toEqual(chat)
    expect(ofPlan({ origin: { kind: 'chat', key: 'c1' } })).toEqual({ key: 'c1' })
    for (const origin of [undefined, null, { kind: 'hand' } as const, { kind: 'session', harness: 'claude' } as const]) expect(ofPlan({ origin })).toBeNull()
  })
})

describe('a goal for several repositories', () => {
  const two: Draft = { ...DEFAULT_DRAFT, goal: 'Send gift cards', repo: '/src/web', also: ['/src/api'] }

  it('names the others in the request, and is always planned: a task changes one of them', () => {
    expect(planRequest(two)).toEqual({ kind: 'run.plan', repo: '/src/web', also: ['/src/api'], goal: 'Send gift cards', gate: 'always' })
    expect((['auto', 'never', 'always'] as const).map((gate) => gateOf({ ...two, gate }))).toEqual(['always', 'always', 'always'])
    expect(gateOf({ ...two, also: [], gate: 'never' })).toBe('never')
    expect(readDraft(JSON.parse(JSON.stringify(two)))).toEqual(two)
    for (const odd of [undefined, '/src/api', { 0: '/src/api' }]) expect(readDraft({ goal: 'x', also: odd }).also).toEqual([])
    expect(readDraft({ goal: 'x', also: ['/src/api', 3] }).also).toEqual(['/src/api'])
  })

  it('has to say where each of them is', () => {
    expect(draftProblem(two)).toBeNull()
    expect(draftProblem({ ...two, also: ['api'] })).toMatch(/absolute path/)
  })

  it('has each of them once, however its folder is written, and no longer as another once it is the first', () => {
    const { change, now } = writing()
    change({ goal: 'Send gift cards', repo: 'C:\\src\\web', also: ['C:\\src\\api', 'C:/src/api', 'c:/src/web'] })
    expect(now().also).toEqual(['C:\\src\\api'])
    change({ repo: 'C:\\src\\api' })
    expect(now()).toMatchObject({ repo: 'C:\\src\\api', also: [] })
  })

  it('starts from what an earlier try has only in those that it still changes', () => {
    const after = { key: 'k1', title: 'Gift cards', at: ['web=1a', 'api=2b', 'docs=3c'] }
    const { change, now } = writing()
    change({ goal: 'Mend the checks', repo: '/src/web', also: ['/src/api', '/src/docs'], after })
    expect(planRequest(now())).toMatchObject({ after: 'k1', at: ['web=1a', 'api=2b', 'docs=3c'] })
    change({ also: ['/src/docs'] })
    expect(now().after).toEqual({ ...after, at: ['web=1a', 'docs=3c'] })
    // The first is another one: what it went on from was the work of the one before.
    change({ repo: '/src/shop' })
    expect(now().after).toBeNull()
  })

  it('goes on from the same run where all the commits it was to start from are of others', () => {
    const { change, now } = writing()
    change({ goal: 'Mend the checks', repo: '/src/web', also: ['/src/api'], after: { key: 'k1', title: 'Gift cards', at: ['api=2b'] } })
    change({ also: [] })
    expect(now().after).toEqual({ key: 'k1', title: 'Gift cards' })
  })

  it('is written anew without those of the goal before', () => {
    const p = prefs()
    writeGoal(p, 'Send gift cards', '/src/web', { also: ['/src/api'] })
    expect(draftNow(p)).toMatchObject({ repo: '/src/web', also: ['/src/api'] })
    writeGoal(p, 'Something else', '/src/web')
    expect(draftNow(p).also).toEqual([])
  })

  it('is one that its plan names, and gives back', () => {
    const repos = [
      { name: 'web', path: '/src/web' },
      { name: 'api', path: '/src/api' },
    ]
    expect(placesText({ repo: '/src/web', repos })).toBe('web + api')
    expect(placesText({ repo: '/src/web' })).toBe('web')
    expect(placesText({ repo: null })).toBe('')
    expect(placesOf({ repo: '/src/web', repos })).toEqual({ repo: '/src/web', also: ['/src/api'] })
    expect(placesOf({ repo: null })).toEqual({ repo: '', also: [] })
  })

  it('has a planner that reads each of them, or what an earlier run made of it', () => {
    const read = (path: string) => ({ kind: 'tool', tool: 'Read', target: path })
    const plan = {
      key: 'p1',
      plan_dir: '/plans/p1',
      state: 'planning',
      repo: '/src/web',
      repos: [
        { name: 'web', path: '/src/web' },
        { name: 'api', path: '/src/api' },
      ],
      follows: { key: 'k1', plan_dir: '/plans/a', goal: null, stage: null },
      planner_events: [read('/plans/p1/planner.tree.web/src/app.ts'), read('/src/api/codes.py'), read('/etc/hosts')],
    } as unknown as Plan
    const said = plannerLines(plan).map(({ text }) => text)
    expect(said).toEqual(['Read web/src/app.ts', 'Read api/codes.py', 'Read /etc/hosts'])
  })
})

describe('earlier goals', () => {
  const run = (key: string, goal: string, repo: string, updated: number, over = {}) => runSummary({ key, goal, repo_root: repo, repo, updated, task_count: 2, ...over })
  const runs = [
    run('old', 'Paginate the search', '/src/shop', 10),
    run('new', 'paginate the search ', '/src/shop', 30),
    run('blog', 'Dark mode', '/src/blog', 20),
    run('waits', 'A plan that waits', '/src/shop', 40, { approval: 'waiting' }),
    run('none', 'It never got a task', '/src/shop', 50, { task_count: 0 }),
    run('nameless', '', '/src/shop', 60),
  ]
  const keys = (repo: string, most = 8) => earlierGoals(runs, repo, most).map((r) => r.key)

  it('are the goals of runs, each once, the newest first', () => {
    expect(keys('')).toEqual(['new', 'blog'])
    expect(keys('', 1)).toEqual(['new'])
  })

  it('are of the picked repository when it has any', () => {
    expect(keys('/src/blog')).toEqual(['blog'])
    expect(keys('/src/other')).toEqual(['new', 'blog'])
  })

  it('are of the picked repository on Windows, whichever way a run writes its folder', () => {
    const there = [run('one', 'Sort the list', 'C:/code/shop', 10), run('two', 'Add a cart', 'C:\\code\\shop', 20), run('blog', 'Dark mode', 'C:/code/blog', 30)]
    expect(earlierGoals(there, 'C:/code/shop', 8).map((r) => r.key)).toEqual(['two', 'one'])
  })
})
