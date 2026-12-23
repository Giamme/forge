// What a run adds up to: its tasks, the attempts they took, their confirmed findings by severity, and how
// long it has run.
import { working, type RunDetail } from './forge'
import { foundIn } from './results'

export interface Totals {
  tasks: number
  merged: number
  attempts: number
  findings: [number, number, number, number] // P0 to P3
  found: number // all of them
  started: number | null // epoch seconds
  took: number | null // seconds, so far for a run at work
  running: string[] // the tasks at work
  split: number // the tasks planned as a plan of their own
}

// totalsOf adds up run at now (epoch seconds).
export function totalsOf(run: RunDetail, now: number): Totals {
  const findings: Totals['findings'] = [0, 0, 0, 0]
  let attempts = 0
  for (const task of run.tasks) {
    attempts += task.attempts_total
    const found = foundIn(task)
    if (!found) continue
    findings[0] += found.P0
    findings[1] += found.P1
    findings[2] += found.P2
    findings[3] += found.P3
  }
  const started = run.timeline.started ?? run.created ?? null
  const ended = working(run) ? now : (run.timeline.ended ?? run.updated ?? null)
  return {
    tasks: run.tasks.length,
    merged: run.tasks.filter((t) => t.status === 'MERGED').length,
    attempts,
    findings,
    found: findings.reduce((a, b) => a + b, 0),
    started,
    took: started !== null && ended !== null ? Math.max(0, ended - started) : null,
    running: run.tasks.filter((t) => t.status === 'RUNNING').map((t) => t.id),
    split: run.tasks.filter((t) => t.decomposition?.decision === 'split').length,
  }
}
