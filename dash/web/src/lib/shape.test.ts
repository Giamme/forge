// @vitest-environment node
import { describe, expect, it } from 'vitest'
import { controlsAnswer, executionDetail, runDetail, runSummary, task, taskChecks, taskDetail } from '@/test/runs'
import { Controls, ExecutionDetail, FindingsSummary, RunDetail, RunList, RunSummary, Task, TaskChecks, TaskDetail, repoName, repoOf, waitingOnYou, working } from './forge'
import { arr, int, literal, nullable, num, obj, optional, problemsOf, rec, str, union } from './shape'

describe('shapes', () => {
  const Point = obj('Point', { x: num, y: num, label: nullable(str), tags: optional(arr(str)) })

  it('accept an answer that fits, with keys the shape does not name', () => {
    expect(problemsOf(Point, { x: 1, y: 2.5, label: null, extra: true })).toEqual([])
    expect(problemsOf(Point, { x: 1, y: 2, label: 'a', tags: ['b'] })).toEqual([])
  })

  it('say where an answer does not fit', () => {
    expect(problemsOf(Point, { x: '1', label: 3, tags: [1] })).toEqual([
      'x: expected a number, got string',
      'y: missing',
      'label: expected a string or null, got number',
      'tags[0]: expected a string, got number',
    ])
    expect(problemsOf(arr(Point), [{ x: 1, y: 2, label: null }, null])).toEqual(['[1]: expected Point, got null'])
    expect(problemsOf(Point, [])).toEqual(['the answer: expected Point, got a list'])
  })

  it('check words, integers, maps and either of two shapes', () => {
    const State = literal('up', 'down')
    expect(problemsOf(State, 'up')).toEqual([])
    expect(problemsOf(State, 'sideways')).toEqual(['the answer: expected "up" | "down", got string'])
    expect(problemsOf(int, 1.5)).toEqual(['the answer: expected an integer, got number'])
    expect(problemsOf(num, Number.NaN)).toHaveLength(1)
    expect(problemsOf(rec(int), { a: 1, b: 'two' })).toEqual(['.b: expected an integer, got string'])
    expect(problemsOf(union(str, int), 3)).toEqual([])
    expect(problemsOf(union(str, int), true)).toEqual(['the answer: expected a string or an integer, got boolean'])
  })

  it('stop listing after fifty problems', () => {
    expect(problemsOf(arr(str), Array.from({ length: 80 }, () => 0))).toHaveLength(50)
  })

  it("catch a field forge renamed in a run list", () => {
    const summary = { P0: 0, P1: 1, P2: 0, P3: 0, unlabelled: 0, plausible: 0, confirmed: 1, worst: 'P1' }
    expect(problemsOf(FindingsSummary, summary)).toEqual([])
    expect(problemsOf(FindingsSummary, { ...summary, decision: 1 })).toEqual([]) // left for the person who asked
    const { worst: _worst, ...renamed } = summary
    expect(problemsOf(FindingsSummary, { ...renamed, worst_severity: 'P1' })).toEqual(['worst: missing'])
    expect(problemsOf(RunList, { runs: [{ key: 'k' }] }).length).toBeGreaterThan(5)
  })
})

describe('run helpers', () => {
  it('say whether a run works, how many tasks wait on you, and its repository', () => {
    expect(working({ counts: { RUNNING: 1 }, verification_status: null })).toBe(true)
    expect(working({ counts: { MERGED: 3 }, verification_status: 'RUNNING' })).toBe(true)
    expect(working({ counts: { MERGED: 3 }, verification_status: 'PASS' })).toBe(false)
    expect(waitingOnYou({ counts: { NEEDS_INPUT: 1, NEEDS_DECISION: 2, RUNNING: 1 } })).toBe(3)
    expect(repoOf({ repo_root: '/src/app', repo: '/src/app-wt' })).toBe('/src/app')
    expect(repoOf({ repo: '/src/app' })).toBe('/src/app')
    expect(repoName('/home/me/dev/payments-api/')).toBe('payments-api')
    expect(repoName('C:\\dev\\deploy-cli')).toBe('deploy-cli')
    expect(repoName(null)).toBe('no repository')
  })
})

describe('the test fixtures', () => {
  it('are answers forge could give', () => {
    expect(problemsOf(RunSummary, runSummary())).toEqual([])
    expect(problemsOf(RunList, { runs: [runSummary(), runSummary({ key: 'k2', kind: 'solo' })] })).toEqual([])
    expect(problemsOf(Task, task())).toEqual([])
    expect(problemsOf(RunDetail, runDetail())).toEqual([])
    expect(problemsOf(TaskDetail, taskDetail())).toEqual([])
    expect(problemsOf(TaskChecks, taskChecks())).toEqual([])
    expect(problemsOf(ExecutionDetail, executionDetail())).toEqual([])
    expect(problemsOf(Controls, controlsAnswer())).toEqual([])
  })
})
