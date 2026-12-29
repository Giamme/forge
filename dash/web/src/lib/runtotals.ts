// What a run adds up to: its tasks, the tries they took, what its reviewers confirmed by severity, and how long forge
// has worked on it.
import { working, type RunDetail } from './forge'
import { triesOn } from './parts'
import { foundIn } from './results'
import { tookOf } from './runview'

export interface Totals {
  tasks: number
  merged: number
  attempts: number
  findings: [number, number, number, number] // P0 to P3
  unrated: number // those that their reviewer gave no severity
  found: number // all of them
  started: number | null // epoch seconds
  took: number | null // seconds, so far for a run at work
  atWork: boolean
  running: string[] // the tasks at work
  split: number // the tasks planned as a plan of their own
}

// workOf is how long forge has worked on a run, in seconds; now is in epoch seconds. Of a run in a terminal, which keeps
// no times of its commands, it is the time from its first step to its last.
export function workOf(run: RunDetail, now: number): number | null {
  if (run.at_work || typeof run.worked === 'number') return tookOf(run, now)
  const started = run.timeline.started ?? run.created
  const ended = working(run) ? now : (run.timeline.ended ?? run.updated)
  return started !== null && ended !== null ? Math.max(0, ended - started) : null
}

// totalsOf adds up run at now (epoch seconds).
export function totalsOf(run: RunDetail, now: number): Totals {
  const findings: Totals['findings'] = [0, 0, 0, 0]
  let confirmed = 0
  // What stands: the last review of each task, and the final one unless work was merged after it.
  const final = run.final_review?.published && !run.final_review_outdated ? run.final_review.findings : null
  for (const found of [...run.tasks.map(foundIn), final]) {
    if (!found) continue
    findings[0] += found.P0
    findings[1] += found.P1
    findings[2] += found.P2
    findings[3] += found.P3
    confirmed += found.confirmed
  }
  return {
    tasks: run.tasks.length,
    merged: run.tasks.filter((t) => t.status === 'MERGED').length,
    attempts: run.tasks.reduce((sum, task) => sum + triesOn(task), 0),
    findings,
    unrated: confirmed - findings.reduce((a, b) => a + b, 0),
    found: confirmed,
    started: run.timeline.started ?? run.created ?? null,
    took: workOf(run, now),
    atWork: working(run),
    running: run.tasks.filter((t) => t.status === 'RUNNING').map((t) => t.id),
    split: run.tasks.filter((t) => t.decomposition?.decision === 'split').length,
  }
}
