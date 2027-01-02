// How a panel asks for a change: useAsk()(…) opens the confirm dialog (components/command-dialog.tsx),
// which shows the exact forge command and runs it only once the user confirmed.
import { createContext, useContext, type ReactNode } from 'react'
import type { CommandRequest, CommandState } from './commands'

// AskChoice is a choice the dialog offers before anything runs: a box that changes the request, such as
// whether removing worktrees also deletes their merged branches. Once the first command ran it is fixed,
// so the change runs with the choice its dry run had.
export interface AskChoice {
  label: string
  hint?: string
  checked?: boolean // ticked to begin with
  apply: (request: CommandRequest, on: boolean) => CommandRequest
}

// AskPick is one of a few the user picks before anything runs, such as the model that reviews a run.
export interface AskPick {
  label: string
  options: { value: string; text: string }[]
  value: string // the one picked to begin with
  apply: (request: CommandRequest, value: string) => CommandRequest
}

export interface Ask {
  // unasked: it comes from an AI or an extension, not from a key the person pressed here. It waits for its turn and
  // until they stop typing, and takes no key or press that was meant for something else (lib/unasked.ts).
  unasked?: boolean
  // pressed: the person pressed something in that extension's page just before, so it need not wait until they stop typing.
  pressed?: boolean
  // until: the question is taken back when this ends, unless the user confirmed it: another window has its answer.
  until?: AbortSignal
  title: string // the question: "Block reviews from P1 instead of P2?"
  // text is what will happen, in a sentence or two. A function is asked again once the command is there, for what only the
  // app's look at things tells.
  text?: ReactNode | ((state: CommandState | undefined) => ReactNode)
  action: string // the key that runs it: "Apply", "Stop now", "Delete"
  request: CommandRequest
  choice?: AskChoice
  pick?: AskPick
  // dryRun: the request runs as a dry run first (dry_run: true), and its action only after that dry run
  // ended well and the user confirmed again. 'now': the key that led here asked for the dry run, so it starts by itself.
  dryRun?: boolean | 'now'
  // nothing: that dry run found nothing to do, so the action is not offered after it. The summary says so.
  nothing?: (dry: CommandState) => boolean
  destructive?: boolean // the action key is the red one
  // wait: an update of a harness. While a session or a forge agent uses the harness it waits, and runs
  // once nothing does (no update starts under a running session); the dialog says what it waits for.
  wait?: boolean
  // run starts the change the user confirmed, for one that does not start by the app's own route.
  run?: (id: string) => Promise<unknown>
  // onDone is told once the command ended with exit 0.
  onDone?: (state: CommandState) => void
  // goOn is where the change leads, once it ended with exit 0: the plan just made, the run just started. The app goes
  // there while the dialog is open. After it was closed the person may be anywhere: its notice has a key that goes.
  goOn?: (state: CommandState) => void
  // onEnd is told once how it ended, well or not: the change's last state, or undefined when the dialog
  // closed and it never ran (cancelled, refused, or read-only).
  onEnd?: (state: CommandState | undefined) => void
  // closeOnDone: the dialog closes once the command ended with exit 0, for a change whose outcome the
  // panel shows itself (its page shows the plan forge made); a failure stays, with its output.
  closeOnDone?: boolean
  // answered: what such a panel shows itself of a command that ended with another exit code, as why no page opened. The
  // dialog closes then too.
  answered?: (state: CommandState) => boolean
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
