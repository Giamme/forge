// takeGoal writes a goal in New run's composer, which takes the keys: an earlier run's, or the words typed in the
// command palette. What was being written there comes back with Undo.
import { toast } from '@/components/ui/toast'
import { changeDesk, deskAt, NEW_RUN } from '@/lib/chat-desk'
import { draftNow, writeGoal } from '@/lib/plans'
import type { PrefsStore } from '@/lib/prefs'

function write(prefs: PrefsStore, goal: string, repo?: string | null) {
  writeGoal(prefs, goal, repo || undefined)
  changeDesk(NEW_RUN, { problem: null, focus: deskAt(NEW_RUN).focus + 1 })
}

export function takeGoal(prefs: PrefsStore, goal: string, repo?: string | null) {
  const before = draftNow(prefs)
  write(prefs, goal, repo)
  if (!before.goal.trim() || before.goal.trim() === goal.trim()) return
  toast.add({ title: 'This goal took the place of the one you were writing', actionProps: { children: 'Undo', onClick: () => write(prefs, before.goal, before.repo) } })
}

// giveBack keeps the goal of a plan that was thrown away. shown: the composer is what shows next, and has the goal when
// it is empty; else a notice's key writes it there.
export function giveBack(prefs: PrefsStore, goal: string, repo: string | null | undefined, shown: boolean) {
  const now = draftNow(prefs).goal.trim()
  if (!goal.trim() || now === goal.trim()) return
  if (shown && !now) return write(prefs, goal, repo)
  toast.add({ title: 'The plan is thrown away', actionProps: { children: 'Write its goal again', onClick: () => takeGoal(prefs, goal, repo) } })
}
