// What the user has picked: a run, and a task in it. Panels that show "the selected run" (the
// registry's needsRun) and the inspector follow it; it is kept in the settings, so a reload comes back
// to the same run. One selection for the whole app: switching layouts keeps the run in view. Beside it,
// the plan New run shows (kept too): one being planned or waiting for approval; none is a new goal; and
// the diff the Diff panel shows (kept too), with the place in it another panel asked for.
import type { PrefsStore } from '@/lib/prefs'

export interface Picked {
  run: string | null
  task: string | null
}

// DiffPick is the diff the Diff panel shows: one of forge-ui's DiffDetail endpoints for a run's diffs,
// and where to go in it when another panel opened it there (a file's path, a finding's id). seq grows
// with each pick, so a place picked twice is gone to twice; the Diff panel forgets the place once there.
export interface DiffPick {
  run: string
  url: string
  file: string | null
  finding: string | null
  seq: number
}

const KEY = 'selection'
const PLAN_KEY = 'newrun.plan'
const DIFF_KEY = 'diff'

function parseDiff(value: unknown): DiffPick | null {
  const v = (value ?? {}) as Partial<Record<keyof DiffPick, unknown>>
  if (typeof v.run !== 'string' || typeof v.url !== 'string') return null
  return { run: v.run, url: v.url, file: null, finding: null, seq: 0 }
}

function parse(value: unknown): Picked {
  const v = (value ?? {}) as Partial<Record<keyof Picked, unknown>>
  return { run: typeof v.run === 'string' ? v.run : null, task: typeof v.task === 'string' ? v.task : null }
}

export class Selection {
  private picked: Picked
  private plan: string | null
  private diff: DiffPick | null
  private readonly prefs: PrefsStore | null
  private listeners = new Set<() => void>()

  constructor(prefs: PrefsStore | null = null) {
    this.prefs = prefs
    this.picked = parse(prefs?.get(KEY))
    const plan = prefs?.get(PLAN_KEY)
    this.plan = typeof plan === 'string' ? plan : null
    this.diff = parseDiff(prefs?.get(DIFF_KEY))
  }

  get = (): Picked => this.picked

  // getPlan is the plan New run shows, or null for a new goal.
  getPlan = (): string | null => this.plan

  pickPlan(plan: string | null) {
    if (plan === this.plan) return
    this.plan = plan
    void this.prefs?.set(PLAN_KEY, plan)
    this.notify()
  }

  // getDiff is the diff the Diff panel shows, or null: its default for the picked run.
  getDiff = (): DiffPick | null => this.diff

  // pickDiff shows url (a DiffDetail endpoint of run) in the Diff panel, at a file or a finding if given.
  pickDiff(pick: { run: string; url: string; file?: string | null; finding?: string | null }) {
    this.diff = { run: pick.run, url: pick.url, file: pick.file ?? null, finding: pick.finding ?? null, seq: (this.diff?.seq ?? 0) + 1 }
    void this.prefs?.set(DIFF_KEY, { run: pick.run, url: pick.url })
    this.notify()
  }

  // reachedDiff says the Diff panel went to the place of pick seq: it is not gone to again.
  reachedDiff(seq: number) {
    if (!this.diff || this.diff.seq !== seq || (this.diff.file === null && this.diff.finding === null)) return
    this.diff = { ...this.diff, file: null, finding: null }
    this.notify()
  }

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  // pickRun picks a run; its task is forgotten unless the run stays the same.
  pickRun(run: string | null) {
    if (run === this.picked.run) return
    this.set({ run, task: null })
  }

  // pickTask picks a task in run (the selected run when run is left out).
  pickTask(task: string | null, run: string | null = this.picked.run) {
    if (run === this.picked.run && task === this.picked.task) return
    this.set({ run, task })
  }

  private set(picked: Picked) {
    this.picked = picked
    void this.prefs?.set(KEY, picked)
    this.notify()
  }

  private notify() {
    for (const listener of [...this.listeners]) listener()
  }
}
