// What the extensions say of their pieces in the app's own panels (piece.state, Contract 10): whether a mark
// shows, its lamp and its words; whether a key with a state shows and can be pressed. A slot watches the rows
// it draws (usePieceStates); the rows of a project are asked for together, as they come on screen, and again
// every half minute while they stay there, or when the extension says something changed (pieces.changed). A
// row keeps what was said of it until the new answer comes, and nothing waits for one: a slow extension's
// mark comes late. A question that failed is asked again soon, a few times: the page may only be starting. While
// no such row is on screen nothing hears what the extensions say, so the rows that come back are asked for again.
// An answer draws only the slots that it says something new of: a list of nine runs gets thirty of them as it opens.
import { useEffect, useState, useSyncExternalStore } from 'react'
import { LAMP_WORDS, type LampState } from '@/components/forge/states'
import { appHears, askBackground } from '@/workbench/extension-frames'
import type { Piece, SlotContext } from './extension-pieces'

export interface PieceState {
  lamp?: LampState
  text?: string
  title?: string
  hidden?: boolean
  disabled?: boolean
}

const ROWS = 50 // in one question
const FRESH = 30_000 // ms an answer is kept
const SOON = [300, 1000, 3000, 9000] // ms after which a question that failed is asked again, the first times in a row
const TOGETHER = 30 // ms in which the rows that come on screen are asked for together
const TIMEOUT = 25_000
const WORDS = 24 // characters of a mark's text
const TITLE = 200

interface Row {
  piece: Piece
  context: SlotContext
  watched: number // how many places show it
  left: number // when the last of them went
  state: PieceState | null | undefined // undefined until the first answer
  asked: number // when the last question about it went out, or failed; 0 to ask again now
  failed: number // how many questions in a row did
  asking: boolean
}

const rows = new Map<string, Row>()
// latest is the last answer about a thing, whatever its context said then: a run whose status changed keeps
// its mark until the extension says what it is now.
const latest = new Map<string, PieceState | null>()
const listeners = new Set<() => void>()
let timer: ReturnType<typeof setTimeout> | null = null
let rings = 0 // when timer ends
let stop: (() => void) | null = null

const rowKey = (piece: Piece, context: SlotContext) => `${piece.extensionKey}\n${piece.id}\n${JSON.stringify(context)}`
const thing = (piece: Piece, { project, run, task, finding, file }: SlotContext) => `${piece.extensionKey}\n${piece.id}\n${JSON.stringify([project, run, task, finding, finding ? '' : file])}`

function changed() {
  for (const listener of [...listeners]) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// askIn asks for what is due after a moment, once: a timer that ends later gives way, or a row that the extension
// said something new about while it was asked would wait for the other rows' next turn.
function askIn(ms: number) {
  const at = Date.now() + ms
  if (timer !== null && ms > TOGETHER && rings <= at) return
  if (timer !== null) clearTimeout(timer)
  rings = at
  timer = setTimeout(() => {
    timer = null
    askDue()
  }, ms)
}

// askDue asks for every row on screen whose answer is missing or old. Nothing is asked for a window nobody
// sees; it asks once it shows again.
function askDue() {
  const now = Date.now()
  let next = Infinity
  const due = new Map<string, Row[]>()
  for (const [key, row] of rows) {
    if (!row.watched) {
      if (row.asking || now - row.left <= FRESH) continue
      rows.delete(key)
      latest.delete(thing(row.piece, row.context))
      continue
    }
    if (row.asking) continue
    const left = row.asked ? row.asked + (SOON[row.failed - 1] ?? FRESH) - now : 0
    if (left > 0) {
      next = Math.min(next, left)
      continue
    }
    const of = `${row.piece.extensionKey}\n${row.piece.id}\n${row.context.project ?? ''}`
    due.set(of, [...(due.get(of) ?? []), row])
  }
  if (typeof document !== 'undefined' && document.hidden) return
  for (const list of due.values()) for (let i = 0; i < list.length; i += ROWS) void ask(list.slice(i, i + ROWS))
  if (Number.isFinite(next)) askIn(Math.max(TOGETHER + 1, next))
}

async function ask(list: Row[]) {
  const { piece, context } = list[0]
  const at = Date.now()
  for (const row of list) {
    row.asking = true
    row.asked = at
  }
  let states: unknown[] | undefined
  try {
    const answer = (await askBackground(piece.extensionKey, 'piece.state', { piece: piece.piece, rows: list.map((row) => row.context) }, { project: context.project ?? '', timeout: TIMEOUT })) as { states?: unknown } | null
    states = Array.isArray(answer?.states) ? answer.states : []
  } catch {
    // The page is not there, or said no: its own error is in the extension's Problems.
  }
  for (const [i, row] of list.entries()) {
    row.asking = false
    row.failed = states ? 0 : row.failed + 1
    if (!states && row.asked) row.asked = Date.now()
    if (!states && row.failed <= SOON.length) continue // what it said last stays until it had its tries, or that it said nothing yet
    const was = stateNow(row.piece, row.context)
    const is = stateOf(states?.[i])
    row.state = was !== undefined && isSame(was, is) ? was : is
    latest.set(thing(row.piece, row.context), row.state)
  }
  changed()
  askIn(TOGETHER + 1)
}

const words = (value: unknown, most: number): string | undefined => {
  const text = typeof value === 'string' || typeof value === 'number' ? String(value).replace(/\s+/g, ' ').trim() : ''
  return text ? text.slice(0, most) : undefined
}

function stateOf(value: unknown): PieceState | null {
  if (!value || typeof value !== 'object') return null
  const { lamp, text, title, hidden, disabled } = value as Record<string, unknown>
  return {
    lamp: typeof lamp === 'string' && Object.hasOwn(LAMP_WORDS, lamp) ? (lamp as LampState) : undefined,
    text: words(text, WORDS),
    title: words(title, TITLE),
    hidden: hidden === true,
    disabled: disabled === true,
  }
}

// askAgain asks again now for an extension's rows on screen: all of them, or one piece's.
function askAgain(extensionKey: string, piece?: string) {
  let any = false
  for (const row of rows.values()) {
    if (row.piece.extensionKey !== extensionKey || (piece && row.piece.piece !== piece)) continue
    row.asked = 0
    any = true
  }
  if (any) askIn(TOGETHER)
}

function start() {
  for (const row of rows.values()) row.asked = 0
  const hears = appHears((key, event, params) => {
    if (event !== 'pieces.changed') return
    const { piece } = (params ?? {}) as { piece?: unknown }
    askAgain(key, typeof piece === 'string' ? piece : undefined)
  })
  const shown = () => !document.hidden && askIn(TOGETHER)
  document.addEventListener('visibilitychange', shown)
  stop = () => {
    hears()
    document.removeEventListener('visibilitychange', shown)
    if (timer !== null) clearTimeout(timer)
    timer = null
    stop = null
  }
}

let watching = 0

// watch keeps a row's state current until the function it answers is called.
function watch(key: string, piece: Piece, context: SlotContext): () => void {
  if (watching++ === 0) start()
  const row = rows.get(key) ?? { piece, context, watched: 0, left: 0, state: undefined, asked: 0, failed: 0, asking: false }
  row.piece = piece
  row.watched++
  rows.set(key, row)
  askIn(TOGETHER)
  return () => {
    row.watched--
    row.left = Date.now()
    if (--watching === 0) stop?.()
  }
}

// usePieceStates is what the extensions say of a slot's pieces for one row, in the pieces' order: undefined
// until one answered, null for nothing to show. A piece that has no state shows as its manifest says.
// onScreen is whether the user sees the row: one they do not see is not asked about.
export function usePieceStates(pieces: readonly Piece[], context: SlotContext, onScreen = true): readonly (PieceState | null | undefined)[] {
  const asked = onScreen ? pieces.filter((piece) => piece.state) : []
  const keys = asked.map((piece) => rowKey(piece, context)).join('\n\n')
  useEffect(() => {
    const stops = asked.map((piece) => watch(rowKey(piece, context), piece, context))
    return () => stops.forEach((end) => end())
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the keys name the pieces and the row
  }, [keys])
  const [steady] = useState(listOfStates)
  return useSyncExternalStore(subscribe, () => steady(pieces.map((piece) => (piece.state ? stateNow(piece, context) : AS_WRITTEN))))
}

type Said = PieceState | null | undefined

const AS_WRITTEN: PieceState = {}

function stateNow(piece: Piece, context: SlotContext): Said {
  const row = rows.get(rowKey(piece, context))
  return row && row.state !== undefined ? row.state : latest.get(thing(piece, context))
}

const isSame = (a: Said, b: Said) => a === b || (!!a && !!b && a.lamp === b.lamp && a.text === b.text && a.title === b.title && a.hidden === b.hidden && a.disabled === b.disabled)

// listOfStates keeps a list for as long as the same is in it.
function listOfStates(): (next: readonly Said[]) => readonly Said[] {
  let last: readonly Said[] = []
  return (next) => {
    if (next.length !== last.length || next.some((state, i) => state !== last[i])) last = next
    return last
  }
}
