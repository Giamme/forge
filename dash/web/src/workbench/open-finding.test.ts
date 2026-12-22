// A finding opens in the diff its reviewer read: that of the execution it names, of its final review, or, when
// it names neither, the diff of its task.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { diffURL } from '@/lib/diff'
import type { Finding } from '@/lib/projects'
import { PrefsStore } from '@/lib/prefs'
import { openFinding } from './open-finding'
import { WorkbenchStore } from './store'

afterEach(() => {
  vi.restoreAllMocks()
})

const finding = (over: Partial<Finding>): Finding => ({ fp: 'aaaaaaaaaaaa', status: 'open', severity: 'P2', summary: 'A retry can run twice', run: 'k1', task: 'pay', ...over })

function open(over: Partial<Finding>) {
  const store = new WorkbenchStore(new PrefsStore(async () => {}))
  const panel = vi.spyOn(store, 'openPanel').mockImplementation(() => {})
  const run = vi.spyOn(store, 'openRun').mockImplementation(() => {})
  const diff = vi.spyOn(store.selection, 'pickDiff')
  openFinding(store, finding(over))
  return { panel, run, diff: diff.mock.calls[0]?.[0], picked: store.selection.get() }
}

describe('openFinding', () => {
  it('goes to the finding in the diff its reviewer read', () => {
    const { panel, diff, picked } = open({ id: 'qa-1f:2' })
    expect(diff).toEqual({ run: 'k1', url: diffURL.execution('k1', 'qa-1f'), finding: 'qa-1f:2' })
    expect(picked).toEqual({ run: 'k1', task: 'pay' })
    expect(panel).toHaveBeenCalledWith('diff')
  })

  it('goes to the whole change when a final review found it', () => {
    const { diff, picked } = open({ id: 'final:0', task: null, final_review: '20261222-101010' })
    expect(diff?.url).toBe(diffURL.review('k1', '20261222-101010'))
    expect(picked).toEqual({ run: 'k1', task: null })
  })

  it('goes to its task when it names no execution, to its run when it has no task either, and nowhere without a run', () => {
    expect(open({ id: 'primary:0' }).diff?.url).toBe(diffURL.task('k1', 'pay'))
    const alone = open({ id: 'primary:0', task: null })
    expect(alone.diff).toBeUndefined()
    expect(alone.run).toHaveBeenCalledWith('k1')
    const gone = open({ run: null })
    expect(gone.panel).not.toHaveBeenCalled()
    expect(gone.run).not.toHaveBeenCalled()
  })
})
