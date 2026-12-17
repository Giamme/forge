// What the user has picked: a run, and a task in it. Panels that show "the selected run" (the
// registry's needsRun) and the inspector follow it; it is kept in the settings, so a reload comes back
// to the same run. One selection for the whole app: switching layouts keeps the run in view. Beside it,
// the plan New run shows (kept too): one being planned or waiting for approval; none is a new goal.
import type { PrefsStore } from '@/lib/prefs'

export interface Picked {
  run: string | null
  task: string | null
}

const KEY = 'selection'
const PLAN_KEY = 'newrun.plan'

function parse(value: unknown): Picked {
  const v = (value ?? {}) as Partial<Record<keyof Picked, unknown>>
  return { run: typeof v.run === 'string' ? v.run : null, task: typeof v.task === 'string' ? v.task : null }
}

export class Selection {
  private picked: Picked
  private plan: string | null
  private readonly prefs: PrefsStore | null
  private listeners = new Set<() => void>()

  constructor(prefs: PrefsStore | null = null) {
    this.prefs = prefs
    this.picked = parse(prefs?.get(KEY))
    const plan = prefs?.get(PLAN_KEY)
    this.plan = typeof plan === 'string' ? plan : null
  }

  get = (): Picked => this.picked

  // getPlan is the plan New run shows, or null for a new goal.
  getPlan = (): string | null => this.plan

  pickPlan(plan: string | null) {
    if (plan === this.plan) return
    this.plan = plan
    void this.prefs?.set(PLAN_KEY, plan)
    for (const listener of [...this.listeners]) listener()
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
    for (const listener of [...this.listeners]) listener()
  }
}
