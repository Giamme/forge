// What the extensions show in a slot of the app's own panels for one row, run or project (Contract 10), and
// what a press on it does. The parts that draw it are Pieces.tsx (marks, keys, menus), PieceSections.tsx and
// AttachFrom.tsx.
import { useEffect, useState, type MouseEvent, type RefObject } from 'react'
import { toast } from '@/components/ui/toast'
import { useAsk } from '@/lib/ask'
import { piece as named } from '@/lib/extension-hidden'
import { fits, share, type Piece, type SlotContext, type SlotName } from '@/lib/extension-pieces'
import { usePieceStates, type PieceState } from '@/lib/piece-states'
import { useCommands } from './context'
import { pressPiece } from './press-piece'
import { usePieces } from './registry'
import type { WorkbenchStore } from './store'

// Shown is a piece and what its extension says of it now: {} when it says nothing.
export interface Shown {
  piece: Piece
  state: PieceState
}

// Placed is what a slot shows for one thing.
export interface Placed {
  slot: SlotName
  context: SlotContext
  marks: readonly Shown[]
  keys: readonly Shown[] // two of an extension at most
  more: readonly Shown[] // its others, and its menu entries
}

const NONE: readonly Piece[] = []

// usePlaced is what a slot shows for the thing context is about. seen is whether the user sees the row: the
// extensions are not asked about one they do not.
export function usePlaced(slot: SlotName, context: SlotContext | null, seen = true): Placed {
  const all = usePieces(slot)
  const about = context ?? {}
  const pieces = context && all.length ? all.filter((piece) => fits(piece, about)) : NONE
  const states = usePieceStates(pieces, about, seen)
  const shown = pieces.flatMap((piece, i): Shown[] => {
    const state = states[i]
    return state && !state.hidden ? [{ piece, state }] : []
  })
  return { slot, context: about, marks: shown.filter(({ piece, state }) => piece.kind === 'mark' && (state.lamp || state.text)), ...share(shown) }
}

// useSections is the sections that the extensions may add to a panel for the thing context is about.
export function useSections(slot: SlotName, context: SlotContext): Piece[] {
  return usePieces(slot).filter((piece) => piece.kind === 'section' && fits(piece, context))
}

// usePress is what a press on a piece does (press-piece.ts), about the thing context names.
export function usePress(context: SlotContext): (piece: Piece) => void {
  const store = useCommands()
  const ask = useAsk()
  return (piece) => void pressPiece(store, piece, context, ask)
}

export const pressable = (piece: Piece): boolean => !!(piece.act || piece.open)

// titleOf is what a key or an entry says: the extension's words for this row, else its manifest's.
export const titleOf = ({ piece, state }: Shown): string => state.title ?? piece.title

// addressOf is the page that says what an extension adds, with a switch for each piece.
export const addressOf = (extension?: string): string => (extension ? `#/extensions/manage/${extension}` : '#/extensions/manage')

const KIND: Record<Piece['kind'], string> = { key: 'key', menu: 'entry', mark: 'mark', section: 'section', provider: 'key' }

export const kindOf = (piece: Piece): string => KIND[piece.kind]

// hidePiece takes a piece out of the app's panels, everywhere, and says how to have it back.
export function hidePiece(store: WorkbenchStore, piece: Piece) {
  const name = named.piece(piece.piece)
  store.showPiece(piece.extension, name, false)
  toast.add({
    title: `Hid the ${kindOf(piece)} ${piece.title}`,
    description: `It is in what ${piece.extensionName} adds, under Extensions.`,
    actionProps: { children: 'Undo', onClick: () => store.showPiece(piece.extension, name, true) },
  })
}

// Point is where a menu opens: a point of a window, in its own pixels.
export interface Point {
  x: number
  y: number
  at: Element // what was under it, for the window it is in
}

export const pointOf = (event: MouseEvent): Point => ({ x: event.clientX, y: event.clientY, at: event.currentTarget })

// ---- which rows the user sees

let observer: IntersectionObserver | null = null
const seeing = new WeakMap<Element, (seen: boolean) => void>()

function observe(element: Element, tell: (seen: boolean) => void): () => void {
  observer ??= new IntersectionObserver((entries) => {
    for (const entry of entries) seeing.get(entry.target)?.(entry.isIntersecting)
  })
  const mine = observer
  seeing.set(element, tell)
  mine.observe(element)
  return () => {
    seeing.delete(element)
    mine.unobserve(element)
  }
}

// useSeen says whether an element is on screen now: its part of a list or a panel that scrolls.
export function useSeen(element: RefObject<Element | null>, on = true): boolean {
  const able = typeof IntersectionObserver === 'function'
  const [seen, setSeen] = useState(!able)
  useEffect(() => {
    if (!on || !able || !element.current) return
    return observe(element.current, setSeen)
  }, [element, on, able])
  return seen
}

// useRowSlot is what a slot shows for one row of a list, asked for while the row is on screen.
export function useRowSlot(slot: SlotName, context: SlotContext | null, row: RefObject<Element | null>): Placed {
  const any = usePieces(slot).some((piece) => piece.state)
  return usePlaced(slot, context, useSeen(row, any))
}
