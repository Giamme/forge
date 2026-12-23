// @vitest-environment node
// The app's own notices (internal/notify) and the page speak of a run alike: both are held to the same cases, which
// internal/notify/words_test.go reads too.
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { runSummary, task } from '@/test/runs'
import { askOf } from './asks'
import type { RunSummary, Task } from './forge'
import { runState } from './status'
import { lastWord, providerOf, stopText } from './stops'
import { waitingNow } from './waiting'

interface Said {
  asks: { name: string; task: Partial<Task>; title: string }[]
  waits: { task: { id: string; status: string; title: string }; title: string; meta: string }[]
  stops: { cause: string; harness: string | null; model: string | null; says: string }[]
  states: { name: string; run: Partial<RunSummary>; state: string }[]
  logs: { said: string; word: string }[]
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

  it('of how a run stands', () => {
    const plain = { verification_status: null, final_review: null, final_review_outdated: null, approval: undefined, at_work: undefined, landed: undefined, followed_by: undefined }
    for (const { name, run, state } of said.states) expect(runState(runSummary({ ...plain, task_count: 0, ...run })), name).toBe(state)
  })

  it('of the last words of a log', () => {
    for (const { said: log, word } of said.logs) expect(lastWord(log) ?? '').toBe(word)
  })
})
