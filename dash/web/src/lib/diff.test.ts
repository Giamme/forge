// The diff's model: rows numbered as git numbers them, each finding after the line it names, and the
// sources an endpoint names.
import { describe, expect, it } from 'vitest'
import { diffDetail } from '@/test/diffs'
import { execution, runDetail, task } from '@/test/runs'
import { defaultDiff, diffModel, diffURL, lastMerged, noDiff, placeOf, reviewsOf, reviewWords, said, whereOf } from './diff'
import { DiffDetail } from './diff'
import { problemsOf } from './shape'
import type { FinalReviewSummary } from './forge'

function review(over: Partial<FinalReviewSummary>): FinalReviewSummary {
  return {
    name: 'final-review-1760602000-4242',
    source: 'review',
    at: 1_760_602_000,
    published: false,
    verdict: 'FAIL',
    state: 'done',
    spec: 'opus',
    threshold: 'P2',
    outdated: false,
    merged_since: [],
    findings: null,
    execution: null,
    started: null,
    ended: null,
    duration_s: null,
    ...over,
  }
}

describe('diffModel', () => {
  it('numbers lines as git does and puts each finding after the line it names', () => {
    const model = diffModel(diffDetail())
    const text = model.rows.map((row) => {
      switch (row.kind) {
        case 'file':
          return `file ${row.file}`
        case 'hunk':
          return row.text
        case 'line':
          return `${row.number ?? ''}${row.sign}`
        case 'finding':
          return `finding ${row.finding.id}`
        default:
          return row.text
      }
    })
    expect(text).toEqual([
      'finding qa-2:2', // on no file of this diff: first
      'file 0',
      'finding qa-2:1', // on the file, outside its changed lines: under its header
      '@@ -38,5 +38,8 @@ def _tasks(reader):',
      '38 ',
      '39 ',
      '40-',
      '40+',
      'finding qa-2:0', // pinned to new line 40
      '41+',
      '42+',
      '43+',
      '44 ',
      '45 ',
      'file 1',
      '@@ -0,0 +1,3 @@',
      '1+',
      '2+',
      'finding qa-2:3',
      '3+',
    ])
    expect(model.fileRow).toEqual([1, 14])
    expect(model.findings.map((f) => f.id)).toEqual(['qa-2:2', 'qa-2:1', 'qa-2:0', 'qa-2:3'])
    expect(model.count).toEqual([2, 1])
    expect(model.worst).toEqual(['P1', 'P3'])
  })

  it('says when a file is binary or cut short', () => {
    const detail = diffDetail({ findings: [] })
    detail.files[0] = { ...detail.files[0], binary: true, hunks: [] }
    detail.files[1] = { ...detail.files[1], truncated: true }
    const notes = diffModel(detail).rows.filter((row) => row.kind === 'note')
    expect(notes.map((row) => row.kind === 'note' && row.text)).toEqual([
      'A binary file: git shows no lines of it.',
      'The rest of this file was cut: forge-ui reads at most 20,000 lines of a diff, 2,000 characters a line.',
    ])
  })

  it('finds the place a pick names: a finding, else a file', () => {
    const detail = diffDetail()
    const model = diffModel(detail)
    expect(placeOf(model, detail.files, { file: null, finding: 'qa-2:3' })).toEqual({ file: 1, finding: 'qa-2:3' })
    expect(placeOf(model, detail.files, { file: 'tests/test_reader.py', finding: null })).toEqual({ file: 1, finding: null })
    expect(placeOf(model, detail.files, { file: 'gone.py', finding: 'nope:0' })).toBeNull()
  })
})

describe('diff sources', () => {
  it('reads which source an endpoint names', () => {
    const run = runDetail()
    expect(whereOf(diffURL.task('k1', 'token-model'), run)).toEqual({ kind: 'task', review: null, task: 'token-model' })
    expect(whereOf(diffURL.task('k1', 'token-model', 'prev'), run)).toEqual({ kind: 'task', review: null, task: 'token-model' })
    expect(whereOf(diffURL.execution('k1', 'token-model-dwarf-1'), run)).toEqual({ kind: 'task', review: null, task: 'token-model' })
    expect(whereOf(diffURL.review('k1', 'final-review-1-2'), run)).toEqual({ kind: 'final', review: 'final-review-1-2', task: null })
    expect(whereOf(diffURL.review('k1', 'integrate-1-2'), run)).toEqual({ kind: 'integration', review: 'integrate-1-2', task: null })
    expect(whereOf('/api/runs/k1/adoptions/adopt-1-2/diff', run)).toBeNull()
  })

  it('opens on the final result, else the integration branch, else a task', () => {
    const integrate = review({ name: 'integrate-1760601800-4300', source: 'integrate' })
    const published = review({ name: 'final-review-1760602000-4242', published: true })
    const newest = review({ name: 'final-review-1760603000-4343', state: 'running', verdict: null })
    expect(reviewsOf(runDetail({ final_reviews: [newest, published, integrate] }), 'integration')).toEqual([integrate])
    expect(defaultDiff(runDetail({ final_reviews: [newest, published, integrate] }), null)).toBe('/api/runs/k1/final-reviews/final-review-1760602000-4242/diff')
    expect(defaultDiff(runDetail({ final_reviews: [integrate] }), null)).toBe('/api/runs/k1/final-reviews/integrate-1760601800-4300/diff')
    expect(defaultDiff(runDetail(), 'tests')).toBe('/api/runs/k1/tasks/tests/diff')
    expect(defaultDiff(runDetail(), null)).toBe('/api/runs/k1/tasks/token-model/diff')
    expect(defaultDiff(runDetail({ tasks: [] }), null)).toBeNull()
  })

  it('says in words why a diff is not there', () => {
    const why = (reason: string | null, of = task(), kind = 'task', warnings: string[] = []) =>
      Object.values(noDiff({ reason, warnings, source: { kind, id: of.id, which: 'current', execution: null, attempt: 1, file: null } }, of)).join('. ')
    const none = 'no changes.diff'
    expect(why(none, task({ id: 'docs', status: 'RUNNING' }))).toBe('No changes yet. docs is at work. Its changes show here once they go to review.')
    expect(why(none, task({ id: 'cleanup', status: 'PENDING', executions: [] }))).toBe('No changes yet. cleanup has not started. Its changes show here once they go to review.')
    expect(why(none, task({ id: 'rate-limit', status: 'FAIL', executions: [execution()] }))).toBe('No changes kept. rate-limit stopped before its changes went to review.')
    expect(why('not inlined (larger than 400 KB)', task(), 'final_review')).toContain('forge keeps no copy of a diff over 400 KB')
    expect(why('unreadable (see warnings)', task(), 'task', ['tasks/docs/changes.diff: not a file'])).toBe('forge could not read this diff. tasks/docs/changes.diff: not a file')
    expect(why('no review of this attempt', task(), 'execution')).toContain('Nobody reviewed this attempt')
    expect(why('no diff in the review prompt', task(), 'execution')).toContain('This review kept no diff')
    expect(why('something new', task(), 'execution')).toBe('No diff to show. forge-ui says: something new.')
    expect(why(null, task(), 'execution')).toBe('No diff to show. forge-ui found none.')
  })

  it('knows the task that merged last, for a task that has no diff', () => {
    const run = { tasks: [task({ id: 'a', merged_at: 10 }), task({ id: 'b', merged_at: 30 }), task({ id: 'c', merged_at: 20 }), task({ id: 'd', merged_at: null })] }
    expect(lastMerged(run, 'd')).toBe('b')
    expect(lastMerged(run, 'b')).toBe('c')
    expect(lastMerged({ tasks: [task({ id: 'd', merged_at: null })] }, null)).toBeNull()
  })

  it('words a finding without its head, and its review', () => {
    expect(said({ summary: '- [P1][CONFIRMED] ui/reader.py:42 — a missing file raises.', text: '' })).toBe('a missing file raises.')
    expect(said({ summary: 'Plain words.', text: '' })).toBe('Plain words.')
    expect(reviewWords({ kind: 'primary', attempt: 2, spec: 'opus:xhigh' })).toBe('review, attempt 2 · opus:xhigh')
    expect(reviewWords({ kind: 'final', attempt: null, spec: null })).toBe('final review')
  })

  it('has a shape the test answers meet', () => {
    expect(problemsOf(DiffDetail, diffDetail())).toEqual([])
  })
})
