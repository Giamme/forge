// How a panel asks for a change: useAsk()(…) opens the confirm dialog (components/command-dialog.tsx),
// which shows the exact forge command and runs it only once the user confirmed.
import { createContext, useContext, type ReactNode } from 'react'
import type { CommandRequest, CommandState } from './commands'

export interface Ask {
  title: string // the question: "Block reviews from P1 instead of P2?"
  text?: ReactNode // what will happen, in a sentence
  action: string // the key that runs it: "Apply", "Stop now", "Delete"
  request: CommandRequest
  // dryRun: the request runs as a dry run first (dry_run: true), and its action only after that dry run
  // ended well and the user confirmed again.
  dryRun?: boolean
  destructive?: boolean // the action key is the red one
  // wait: an update of a harness. While a session or a forge agent uses the harness it waits, and runs
  // once nothing does (no update starts under a running session); the dialog says what it waits for.
  wait?: boolean
  // onDone is told once the command ended with exit 0.
  onDone?: (state: CommandState) => void
  // closeOnDone: the dialog closes once the command ended with exit 0, for a change whose outcome the
  // panel shows itself (New run shows the plan forge made); a failure stays, with its output.
  closeOnDone?: boolean
  // summary says in words what an ended command printed (a dry run's "3 worktrees would be removed"),
  // above its raw output, which then folds away.
  summary?: (state: CommandState) => ReactNode
}

export type AskFunction = (ask: Ask) => void

export const AskContext = createContext<AskFunction | null>(null)

// useAsk is how a panel asks for a change.
export function useAsk(): AskFunction {
  const ask = useContext(AskContext)
  if (!ask) throw new Error('useAsk outside a CommandDialogProvider')
  return ask
}
