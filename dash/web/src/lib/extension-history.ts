// What an extension did, from the three places the app keeps it: the command log (each command it ran, asked
// for by you, by an AI or by a trigger), the live tools an AI called, and what its triggers did. One list,
// newest first; a trigger that ran a command is one entry, not two.
import type { LampState } from '@/components/forge/lamp'
import type { CommandEntry } from './commands'
import type { Extension, FiredRecord } from './extensions'

// A ToolCall is one call of a live tool (GET /app/extensions/activity).
export interface ToolCall {
  at: number // epoch ms
  tool: string
  title: string
  by?: string
  changes?: boolean
  millis: number
  problem?: string
}

export type DidKind = 'command' | 'tool' | 'trigger'

export interface Did {
  key: string
  at: number
  kind: DidKind
  title?: string // the action's or the tool's name, when it is known
  line?: string // the command line
  by: string // who asked: you, your AI (by its name when it gave one), or the run event of a trigger
  lamp: LampState
  word: string
  millis?: number
  detail?: string // why it failed, or did not run
}

// What a firing did, in words.
const OUTCOMES: Record<FiredRecord['outcome'], { lamp: LampState; word: string }> = {
  ran: { lamp: 'green', word: 'ran' },
  offered: { lamp: 'hollow-amber', word: 'offered in the bell' },
  missed: { lamp: 'off', word: 'missed' },
  limited: { lamp: 'hollow-amber', word: 'held back' },
  'read-only': { lamp: 'off', word: 'not run: read-only' },
  refused: { lamp: 'red', word: 'refused' },
  failed: { lamp: 'red', word: 'failed' },
}

function resultOf(entry: CommandEntry): { lamp: LampState; word: string } {
  switch (entry.state) {
    case 'done':
      return { lamp: 'green', word: 'done' }
    case 'running':
      return { lamp: 'amber', word: 'running' }
    case 'stopped':
      return { lamp: 'off', word: 'stopped' }
    case 'timeout':
      return { lamp: 'red', word: 'took too long' }
    default:
      return { lamp: 'red', word: entry.exit ? `failed, exit ${entry.exit}` : 'failed' }
  }
}

const eventOf = (f: FiredRecord) => `${f.event} #${f.seq}`

export function historyOf(e: Extension, commands: readonly CommandEntry[], calls: readonly ToolCall[]): Did[] {
  const fired = e.fired ?? []
  const mine = commands.filter((entry) => entry.extension === e.id)
  const ran = new Set(mine.flatMap((entry) => (entry.trigger ? [entry.trigger] : [])))
  const all: Did[] = [
    ...mine.map((entry): Did => {
      const by = entry.trigger ?? (entry.tool ? 'your AI' : 'you')
      return {
        key: `command:${entry.id}`,
        at: entry.at,
        kind: entry.trigger ? 'trigger' : entry.tool ? 'tool' : 'command',
        title: fired.find((f) => eventOf(f) === entry.trigger)?.title,
        line: entry.line,
        by,
        ...resultOf(entry),
        millis: entry.ms,
      }
    }),
    ...calls.map((call, index): Did => ({
      key: `tool:${call.at}:${index}`,
      at: call.at,
      kind: 'tool',
      title: call.title,
      by: call.by || 'your AI',
      lamp: call.problem ? 'red' : 'green',
      word: call.problem ? 'failed' : 'done',
      millis: call.millis,
      detail: call.problem,
    })),
    ...fired
      .filter((f) => !(f.outcome === 'ran' && ran.has(eventOf(f))))
      .map((f): Did => ({
        key: `fired:${f.at}:${f.seq}:${f.trigger}`,
        at: f.at,
        kind: 'trigger',
        title: f.title,
        line: f.line,
        by: eventOf(f),
        ...(OUTCOMES[f.outcome] ?? { lamp: 'off', word: f.outcome }),
        detail: f.detail,
      })),
  ]
  return all.sort((a, b) => b.at - a.at)
}
