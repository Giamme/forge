// @vitest-environment node
// The app's own notices (internal/notify) and the page speak of a run alike: both are held to the same cases, which
// internal/notify/words_test.go reads too.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { runDetail, runSummary, soloRun, splitOver, task } from '@/test/runs'
import { askOf } from './asks'
import type { PlanGroup, RunDetail, RunSplit, RunSummary, Task } from './forge'
import { nextOf } from './next'
import { splitSaid } from './splits'
import { runState } from './status'
import { lastWord, providerOf, stopText } from './stops'
import { waitingNow } from './waiting'

interface Said {
  asks: { name: string; task: Partial<Task>; title: string }[]
  waits: { task: { id: string; status: string; title: string }; title: string; meta: string }[]
  stops: { cause: string; harness: string | null; model: string | null; says: string }[]
  groups: { group: Partial<PlanGroup>; says: string; lamp: string }[]
  reviews: { verdict: string; says: string; lamp: string }[]
  unreviewed: { infra: { cause: string; harness: string; model: string | null; needs_you: boolean }; says: string; lamp: string }[]
  states: { name: string; run: Partial<RunSummary>; state: string }[]
  logs: { said: string; word: string }[]
  splits: { split: Partial<RunSplit>; title: string; why: string }[] // no title: nothing is told of it
  // steps: the exit code of its dwarf and of its reviewer, null of one that was cut off
  solo: { name: string; status: string; steps: (number | null)[]; infra?: { cause: string; harness: string | null; model: string | null; needs_you: boolean }; says: string }[]
}

const said = JSON.parse(readFileSync(fileURLToPath(new URL('../../../internal/notify/testdata/words.json', import.meta.url)), 'utf8')) as Said

describe('the page and the notices say the same', () => {
  it('of what a task asks', () => {
    for (const { name, task: asking, title } of said.asks) expect(askOf(task(asking)).title, name).toBe(title)
  })

  it('of a task that waits, before its own words are read', () => {
    for (const { task: asking, title, meta } of said.waits) {
      const run = runSummary({ goal: 'Import the ledger', repo_root: '/src/ledger', approval: undefined, counts: { [asking.status]: 1 }, task_statuses: [{ ...asking, difficulty: null, accepted: false }] })
      expect(waitingNow({ notes: [], runs: [run], terminals: [], now: Date.now() }).map((note) => [note.title, note.meta])).toEqual([[title, meta]])
    }
  })

  it('of what stopped a run at a provider', () => {
    for (const stop of said.stops) expect(stopText(stop.cause, providerOf(stop))).toBe(stop.says)
  })

  it('of a review of several tasks that cannot end by itself', () => {
    const tasks = ['prices', 'cart'].map((id) => task({ id, title: id, status: 'IMPLEMENTED' }))
    for (const { group, says, lamp } of said.groups) {
      const run = runDetail({ tasks, counts: { IMPLEMENTED: 2 }, groups: [{ id: 'w1', title: null, goal: null, members: ['prices', 'cart'], review: 'group', merged: false, ...group }] })
      const next = nextOf(run, Date.now())
      expect(next).toMatchObject({ lamp })
      expect(next?.text.slice(0, says.length)).toBe(says)
    }
  })

  it('of a final review that did not pass the run', () => {
    for (const { verdict, says, lamp } of said.reviews) {
      const next = nextOf(runDetail({ tasks: [task()], task_count: 1, counts: { MERGED: 1 }, final_review: { verdict, published: true } as RunDetail['final_review'] }), Date.now() / 1000)
      expect(next).toMatchObject({ lamp })
      expect(next?.text.slice(0, says.length)).toBe(says)
    }
  })

  it('of a final review whose reviewer was stopped', () => {
    for (const { infra, says, lamp } of said.unreviewed) {
      const final_review = { verdict: null, published: true, at: Date.now() / 1000, infra: { ...infra, reset_at: null, detail: null, hint: null } } as RunDetail['final_review']
      expect(nextOf(runDetail({ tasks: [task()], task_count: 1, counts: { MERGED: 1 }, final_review }), Date.now() / 1000)).toMatchObject({ text: `${says}.`, why: 'The final review did not take place.', lamp })
    }
  })

  it('of how a run stands', () => {
    const plain = { verification_status: null, final_review: null, final_review_outdated: null, approval: undefined, at_work: undefined, landed: undefined, followed_by: undefined }
    for (const { name, run, state } of said.states) expect(runState(runSummary({ ...plain, task_count: 0, ...run })), name).toBe(state)
  })

  it('of what came of a split', () => {
    for (const { split, title, why } of said.splits) expect(splitSaid(splitOver(split)) ?? { title: '', why: '' }).toEqual({ title, why })
  })

  it('of how a run of one task ended', () => {
    for (const { name, status, steps, infra, says } of said.solo) {
      const run = soloRun(status, {
        steps: steps.map((exit_code) => (exit_code === null ? { state: 'orphaned', exit_code } : { exit_code })),
        task: { infra: infra && { ...infra, reset_at: null, detail: null, hint: null } },
      })
      expect(nextOf(run, Date.now() / 1000, null)?.text.slice(0, says.length), name).toBe(says)
    }
  })

  it('of the last words of a log', () => {
    for (const { said: log, word } of said.logs) expect(lastWord(log) ?? '').toBe(word)
  })
})
