// A theme being edited, and the steps its editor can take back.
import type { ThemeDef } from './palettes'
import type { Quick } from './quick'

interface Step {
  theme: ThemeDef
  quick: Quick
}

// Draft is a theme being edited: as it was opened, as it is, what was picked in Quick, and the steps Undo goes back by.
export interface Draft extends Step {
  from: ThemeDef
  past: Step[]
  last?: { what: string; at: number } // the last change: one that goes on (a slider, a name typed) is one step
}

export function draftOf(theme: ThemeDef): Draft {
  return { from: theme, theme, quick: {}, past: [] }
}

const ONE_STEP_MS = 1200
const STEPS = 100

// changed is a draft one step on. what names the thing that changed.
export function changed(draft: Draft, next: Partial<Step>, what: string, now = Date.now()): Draft {
  const goesOn = draft.last?.what === what && now - draft.last.at < ONE_STEP_MS
  return { ...draft, ...next, past: goesOn ? draft.past : [...draft.past, { theme: draft.theme, quick: draft.quick }].slice(-STEPS), last: { what, at: now } }
}

// undone is a draft one step back.
export function undone(draft: Draft): Draft {
  const back = draft.past.at(-1)
  return back ? { ...draft, ...back, past: draft.past.slice(0, -1), last: undefined } : draft
}
