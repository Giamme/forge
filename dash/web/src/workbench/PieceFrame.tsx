// The page of a piece in one of the app's own panels (Contract 10): a section's, or the panel's a composer
// opened to pick something in. The same sandboxed frame as a panel's, through the same bridge
// (frame-bridge.ts), in the place where it shows. It is about what its slot is about, and works in that
// project, which need not be the picked one; it hears when the slot is about something else. It shows once it has
// something to show: when the page said how high it is, or was there for a moment without a word of that. A page that says
// that there is nothing in it yet has its time.
import { useEffect, useMemo, useRef, useState } from 'react'
import { useAsk } from '@/lib/ask'
import { allowOf, sandboxOf } from '@/lib/bridge'
import { useThemeWords } from '@/lib/bridge-theme'
import type { ContextItem } from '@/lib/chat-desk'
import type { Piece, SlotContext } from '@/lib/extension-pieces'
import { useExtensions } from '@/lib/extensions'
import { usePageAddress } from '@/lib/frame-names'
import { cn } from '@/lib/utils'
import type { FramePiece } from './extension-methods'
import { UNDRESSED, useFrameBridge } from './frame-bridge'
import { frameThatFills } from './frame-size'
import { NotStarted } from './NotStarted'

// About is what a piece's slot is about, for the frame's methods: they are made once, and read it as it is.
class About {
  private listeners = new Set<() => void>()
  private now: SlotContext
  constructor(context: SlotContext) {
    this.now = context
  }
  get = () => this.now
  set(context: SlotContext) {
    this.now = context
    for (const listener of [...this.listeners]) listener()
  }
  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }
}

const DRAWN = 600 // ms after a page has loaded
const STOPPED = 104 // px

export interface PieceFrameProps {
  piece: Piece
  context: SlotContext
  face: string // what the page's title, badge and keys are kept under (lib/panel-face.ts)
  onHeight?: (height: number, busy?: boolean) => void // a section with no height of its own; busy while it waits for what it shows
  onPick?: (items: ContextItem[]) => void // a composer's
}

// It fills the box it is in, which has a height, stands where it is (relative) and cuts off what sticks out.
export function PieceFrame({ piece, context, face, onHeight, onPick }: PieceFrameProps) {
  const extension = useExtensions()?.extensions?.find((e) => e.key === piece.extensionKey)
  const [about] = useState(() => new About(context))
  const told = useRef({ onHeight, onPick })
  useEffect(() => {
    told.current = { onHeight, onPick }
  }, [onHeight, onPick])
  const { piece: id, slot, open } = piece
  const fit = !!onHeight
  const picks = !!onPick
  const [drawn, setDrawn] = useState(false)
  const [waits, setWaits] = useState(false)
  const [loaded, setLoaded] = useState(false)
  useEffect(() => {
    if (!loaded || waits) return
    const timer = setTimeout(() => setDrawn(true), fit ? DRAWN : 0)
    return () => clearTimeout(timer)
  }, [loaded, waits, fit])
  const mine = useMemo<FramePiece>(
    () => ({
      id,
      slot,
      kind: picks ? 'provider' : 'section',
      panel: open,
      fit,
      context: about.get,
      onContext: about.subscribe,
      resize: fit
        ? (height, busy) => {
            const empty = !height && !!busy
            setWaits(empty)
            if (!empty) setDrawn(true)
            told.current.onHeight?.(height, busy)
          }
        : undefined,
      pick: picks ? (items) => told.current.onPick?.(items) : undefined,
    }),
    [id, slot, open, fit, picks, about],
  )
  const src = usePageAddress(piece.host, piece.src ?? '')
  const { frame, connection, listen, stopped, again } = useFrameBridge({
    extension,
    key: piece.extensionKey,
    id: piece.extension,
    panel: `piece:${id}`,
    src,
    piece: mine,
    face,
    ask: useAsk(),
    project: context.project || undefined,
  })

  // A section that says no height of its own has room for the words that say it did not start.
  useEffect(() => {
    if (stopped) told.current.onHeight?.(STOPPED)
  }, [stopped])

  const text = JSON.stringify(context)
  useEffect(() => {
    if (text === JSON.stringify(about.get())) return
    about.set(JSON.parse(text) as SlotContext)
    connection.current?.host.emit('context.changed', { context: about.get() })
  }, [text, about, connection])

  return (
    <>
      {!drawn && !stopped && (
        <p aria-busy="true" className="absolute inset-x-3 top-1 m-0 text-body text-muted-foreground">
          Loading.
        </p>
      )}
      <iframe
        ref={frame}
        data-slot="piece-frame"
        data-piece={piece.id}
        title={`${piece.title}, ${piece.extensionName}`}
        name={useThemeWords()}
        src={src}
        sandbox={sandboxOf(piece.capabilities)}
        allow={allowOf(piece.capabilities)}
        referrerPolicy="no-referrer"
        onLoad={() => {
          listen()
          setLoaded(true)
        }}
        className={cn('block border-0 bg-transparent transition-opacity duration-150', frameThatFills(), UNDRESSED, !drawn && 'opacity-0', stopped && 'invisible')}
      />
      {stopped && <NotStarted compact extension={piece.extensionKey} name={piece.title} stopped={stopped} again={again} />}
    </>
  )
}
