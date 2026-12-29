// openFinding shows a finding where its reviewer saw it: in the diff that review read, which a later attempt
// may have changed since.
import { diffURL } from '@/lib/diff'
import type { Finding } from '@/lib/projects'
import type { WorkbenchStore } from './store'

export function openFinding(store: WorkbenchStore, { run, task, final_review, id }: Finding) {
  if (!run) return
  const url = diffOf(run, task, final_review, id)
  if (!url) return store.openRun(run)
  store.selection.pickTask(task ?? null, run)
  store.selection.pickDiff({ run, url, finding: id })
  store.openPanel('diff')
}

function diffOf(run: string, task: Finding['task'], review: Finding['final_review'], id: Finding['id']): string | null {
  if (review) return diffURL.review(run, review)
  // A reply without an execution of its own is named by its kind alone ("primary:0").
  const execution = /^([^:]*-[^:]*):\d+$/.exec(id ?? '')?.[1]
  if (execution) return diffURL.execution(run, execution)
  return task ? diffURL.task(run, task) : null
}
