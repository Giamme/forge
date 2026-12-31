// A dwarf's or a reviewer's conversation as the Conversation panel shows it (board 10, bottom; E9):
// one row per thing it said or did, read from its agent CLI's log, as forge-ui's conversation view
// (convo.js) draws it. Which kinds each filter keeps, what counts as an error, the text a search looks
// in, where a long output folds, and the paths an edit names as the diff names them.
import type { Transcript, TranscriptEvent } from './forge'

export type Show = 'all' | 'said' | 'ran' | 'changed'

// SHOW is each "Keep only" choice and the kinds it keeps (forge-ui's SHOW); All keeps every kind.
export const SHOW: { value: Show; label: string; kinds: readonly string[] | null }[] = [
  { value: 'all', label: 'All', kinds: null },
  { value: 'said', label: 'Said', kinds: ['prompt', 'steer', 'message', 'reasoning', 'result', 'error'] },
  { value: 'ran', label: 'Ran', kinds: ['command', 'tool', 'error'] },
  { value: 'changed', label: 'Changed', kinds: ['edit'] },
]

const KINDS = new Set(['prompt', 'steer', 'message', 'reasoning', 'command', 'edit', 'tool', 'result', 'error', 'text', 'gap'])

// kindOf is an event's kind as the panel draws it: a kind it does not know is a line of the log.
export function kindOf(event: TranscriptEvent): string {
  return KINDS.has(event.kind) ? event.kind : 'text'
}

// isError: a call that failed, or an error the agent's CLI reported.
export function isError(event: TranscriptEvent): boolean {
  return event.error === true || event.kind === 'error'
}

export const FOLD_LINES = 14 // lines of an output shown before it folds (forge-ui's FOLD)
const FOLD_CHARS = 1600

export function lineCount(text: string): number {
  return text.split('\n').length
}

// folds: an output this long is folded, and opens on click.
export function folds(text: string): boolean {
  return lineCount(text) > FOLD_LINES || text.length >= FOLD_CHARS
}

// firstLine is the first line of text that holds something, for a folded event's peek.
export function firstLine(text: string | undefined): string {
  return (text ?? '').split('\n').find((line) => line.trim() !== '') ?? ''
}

// unmarked is a line of Markdown without its marks, for a peek at what is set as Markdown when it is opened.
export function unmarked(line: string): string {
  return line.replace(/^\s*(#{1,6}\s+|>\s?|[-*+]\s+)/, '').replace(/(\*\*|`)([^*`]+)\1/g, '$2')
}

// patchCounts are the lines an edit's patch adds and removes.
export function patchCounts(patch: string): { add: number; del: number } {
  let add = 0
  let del = 0
  for (const line of patch.split('\n')) {
    if (line.startsWith('+')) add++
    else if (line.startsWith('-')) del++
  }
  return { add, del }
}

// Root is a folder that paths are named from, with the name to put in its place where there are several.
export type Root = string | null | undefined | readonly [folder: string, name: string]

// relPath is a path in the worktree the agent ran in (or the run's repo) as the diff names it.
export function relPath(path: string, ...roots: Root[]): string {
  for (const root of roots) {
    const [folder, name] = Array.isArray(root) ? (root as readonly [string, string]) : [root as string | null | undefined, '']
    const base = (folder ?? '').replace(/\/+$/, '')
    if (base && path.startsWith(`${base}/`)) return `${name && `${name}/`}${path.slice(base.length + 1)}`
  }
  return path
}

// clock is a time since the conversation's first event: +m:ss, or +h:mm:ss past an hour.
export function clock(seconds: number): string {
  const s = Math.max(0, Math.round(seconds))
  const h = Math.floor(s / 3600)
  const m = Math.floor(s / 60) % 60
  const rest = String(s % 60).padStart(2, '0')
  return h ? `+${h}:${String(m).padStart(2, '0')}:${rest}` : `+${m}:${rest}`
}

const listed = (value: unknown): string[] => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [])

// findText is what a search looks in: every text the event holds, lowercased.
export function findText(event: TranscriptEvent): string {
  return [event.text, event.command, event.output, event.input, event.patch, event.tool, event.target, listed(event.files).join(' ')]
    .filter(Boolean)
    .join('\n')
    .toLowerCase()
}

export interface ConvoModel {
  events: TranscriptEvent[]
  kinds: string[] // kindOf each event
  finds: string[] // findText of each event
  errors: number[] // the events that failed, in order
  final: number | null // the message a final answer repeats: marked "final answer"
  t0: number | null // the first event's time, for each event's +m:ss
  total: number // events, the gaps left out
}

// convoModel is what the panel needs of a transcript, worked out once per answer.
export function convoModel(transcript: Transcript): ConvoModel {
  const events = transcript.events
  const kinds = events.map(kindOf)
  const errors: number[] = []
  events.forEach((event, i) => {
    if (isError(event)) errors.push(i)
  })
  // A final answer that repeats the agent's last message marks that message instead of printing again.
  let final: number | null = null
  const result = events.findIndex((event) => event.kind === 'result' && event.same)
  for (let i = result - 1; result > 0 && i >= 0; i--) {
    if (events[i].kind === 'message') {
      final = i
      break
    }
  }
  const t0 = events.map((event) => event.t).find((t): t is number => typeof t === 'number' && Number.isFinite(t)) ?? null
  return { events, kinds, finds: events.map(findText), errors, final, t0, total: kinds.filter((k) => k !== 'gap').length }
}

// shownOf is which events a filter and a search keep, and how many of them (the gaps left out).
export function shownOf(model: ConvoModel, show: Show, query: string): { shown: boolean[]; count: number } {
  const kinds = SHOW.find((s) => s.value === show)?.kinds ?? null
  const q = query.trim().toLowerCase()
  let count = 0
  const shown = model.kinds.map((kind, i) => {
    const on = (!kinds || kinds.includes(kind)) && (!q || model.finds[i].includes(q))
    if (on && kind !== 'gap') count++
    return on
  })
  return { shown, count }
}

// sameEvent: two answers' events print the same, so a row drawn for one stands for the other.
export function sameEvent(a: TranscriptEvent, b: TranscriptEvent): boolean {
  if (a === b) return true
  const keys = Object.keys(a) as (keyof TranscriptEvent)[]
  if (keys.length !== Object.keys(b).length) return false
  return keys.every((key) => {
    const x = a[key]
    const y = b[key]
    if (Array.isArray(x) || Array.isArray(y) || (typeof x === 'object' && x !== null)) return JSON.stringify(x) === JSON.stringify(y)
    return x === y
  })
}

// SOURCE is where forge read the conversation from.
export const SOURCE: Record<string, string> = { log: 'read from its log', session: "read from claude's session file", none: 'no log' }

// tokenWords are a conversation's tokens: "138,000 in · 110,400 cached · 22,000 out".
export function tokenWords(tokens: { input?: number | null; cached?: number | null; output?: number | null } | null | undefined): string | null {
  if (!tokens) return null
  const words = [
    typeof tokens.input === 'number' && `${tokens.input.toLocaleString('en-US')} in`,
    typeof tokens.cached === 'number' && tokens.cached > 0 && `${tokens.cached.toLocaleString('en-US')} cached`,
    typeof tokens.output === 'number' && `${tokens.output.toLocaleString('en-US')} out`,
  ].filter(Boolean)
  return words.length ? words.join(' · ') : null
}

// costWords is what a conversation cost, when its CLI said: $0.123 under a dollar, $1.23 over.
export function costWords(cost: number | null | undefined): string | null {
  return typeof cost === 'number' && Number.isFinite(cost) ? `$${cost.toFixed(cost < 1 ? 3 : 2)}` : null
}
