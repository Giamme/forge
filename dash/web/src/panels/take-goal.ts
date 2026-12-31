// takeGoal writes a goal in New run's composer, which takes the keys: an earlier run's, the words typed in the command
// palette, or one that goes on from a finished run, to be written yet when it is empty. What was being written there
// comes back with Undo.
import { toast } from '@/components/ui/toast'
import { changeDesk, deskAt, NEW_RUN } from '@/lib/chat-desk'
import { draftNow, writeGoal, type After, type Newest, type Of } from '@/lib/plans'
import type { PrefsStore } from '@/lib/prefs'

export interface Goal {
  goal: string
  repo?: string | null
  also?: string[] // further repositories it is for, beside that one
  after?: After | null // the run whose work it goes on from
  chat?: Of | null // the planning chat that it comes from
  branch?: string // the branch that has what it is about
  newest?: Newest | null // the commit that has it
}

function write(prefs: PrefsStore, { goal, repo, ...about }: Goal) {
  writeGoal(prefs, goal, repo || undefined, about)
  changeDesk(NEW_RUN, { problem: null, focus: deskAt(NEW_RUN).focus + 1 })
}

export function takeGoal(prefs: PrefsStore, next: Goal) {
  const before = draftNow(prefs)
  write(prefs, next)
  if (!before.goal.trim() || before.goal.trim() === next.goal.trim()) return
  toast.add({ title: next.goal ? 'This goal took the place of the one you were writing' : 'The goal you were writing is put aside', actionProps: { children: 'Undo', onClick: () => write(prefs, before) } })
}

// giveBack keeps the goal of a plan that was thrown away. shown: the composer is what shows next, and has the goal when
// it is empty; else a notice's key writes it there.
export function giveBack(prefs: PrefsStore, goal: Goal, shown: boolean) {
  const now = draftNow(prefs).goal.trim()
  if (!goal.goal.trim() || now === goal.goal.trim()) return
  if (shown && !now) return write(prefs, goal)
  toast.add({ title: 'The plan is thrown away', actionProps: { children: 'Write its goal again', onClick: () => takeGoal(prefs, goal) } })
}
