import { afterEach, describe, expect, it, vi } from 'vitest'
import { stubFetch } from '@/test/fakes'
import { runSummary } from '@/test/runs'
import { earlierGoals, goalOf, GOALS_KEY, keepGoal, planWords, specWords } from './plans'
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
})
