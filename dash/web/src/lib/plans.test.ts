import { afterEach, describe, expect, it, vi } from 'vitest'
import { stubFetch } from '@/test/fakes'
import { partTask, runSummary, splitTask } from '@/test/runs'
import { afterOf, DEFAULT_DRAFT, draftNow, dwarvesOf, earlierGoals, goalOf, GOALS_KEY, keepGoal, ofPlan, planRequest, planWords, readDraft, specWords, stageRequest, writeGoal } from './plans'
import { PrefsStore } from './prefs'

afterEach(() => vi.unstubAllGlobals())

function prefs(values: Record<string, unknown> = {}): PrefsStore {
  stubFetch()
  const store = new PrefsStore()
  store.replace(values)
  return store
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
