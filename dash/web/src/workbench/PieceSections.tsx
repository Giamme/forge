// The sections extensions add below a panel's own (Contract 10): a title that folds it, the page's own badge
// and keys beside it, and the page in its frame, as high as the page is, up to 320 pixels. A section's page
// loads when the section first comes on screen.
import { useId, useRef, useState } from 'react'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { fits, type Piece, type SlotContext, type SlotName } from '@/lib/extension-pieces'
import { usePref } from '@/lib/prefs'
import { cn } from '@/lib/utils'
import { HeaderKeys, PanelMarks } from './HeaderKeys'
import { PieceFrame } from './PieceFrame'
import { OwnEntries } from './PieceMenu'
import { usePieces } from './registry'
import { useSeen } from './use-pieces'

const FOLDED_KEY = 'pieces.folded'
const isFolded = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === 'string')

export function PieceSections({ slot, context, className }: { slot: SlotName; context: SlotContext; className?: string }) {
  const sections = usePieces(slot).filter((piece) => piece.kind === 'section' && fits(piece, context))
  const [folded, setFolded] = usePref<string[]>(FOLDED_KEY, [], isFolded)
  if (!sections.length) return null
  return (
    <div data-slot="piece-sections" className={className}>
      {sections.map((piece) => {
        const open = !folded.includes(piece.id)
        return <Section key={piece.id} piece={piece} context={context} open={open} onOpen={(now) => setFolded(now ? folded.filter((id) => id !== piece.id) : [...folded, piece.id])} />
      })}
    </div>
  )
}

const LEAST = 24
const MOST = 320
const LOADING = 72 // px, until a page said how high it is
// The heights pages said last, so a section that shows again does not move what is below it.
const heights = new Map<string, number>()

function Section({ piece, context, open, onOpen }: { piece: Piece; context: SlotContext; open: boolean; onOpen: (open: boolean) => void }) {
  const id = useId()
  const face = `${piece.id}:${id}`
  const place = useRef<HTMLElement>(null)
  const seen = useSeen(place)
  const [came, setCame] = useState(false)
  if (seen && open && !came) setCame(true)
  const [height, setHeight] = useState(() => piece.height ?? heights.get(piece.id) ?? LOADING)
  const fitted = (now: number) => {
    const next = Math.round(Math.min(MOST, Math.max(LEAST, now)))
    heights.set(piece.id, next)
    setHeight(next)
  }
  return (
    <section ref={place} data-slot="piece-section" data-piece={piece.id} aria-label={piece.title} className="group/section border-t border-rule">
      <div className="flex min-h-9 items-center gap-1 pr-2">
        <h3 className="m-0 flex min-w-0 flex-1">
          <button
            type="button"
            aria-expanded={open}
            aria-controls={open ? id : undefined}
            onClick={() => onOpen(!open)}
            className="flex min-w-0 items-center gap-1.5 rounded-small px-3 py-2 text-left label-small text-muted-foreground outline-offset-[-2px] hover:text-ink"
          >
            <Icon name={open ? 'chev-d' : 'chev-r'} size={11} className="flex-none" />
            {piece.icon && <Icon name={piece.icon} size={13} className="flex-none" />}
            <span className="truncate">{piece.title}</span>
            <PanelMarks panel={face} />
          </button>
        </h3>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`More for ${piece.title}`}
                className="opacity-0 group-hover/section:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100"
              />
            }
          >
            <Icon name="more" size={14} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="max-w-80 min-w-52">
            <OwnEntries piece={piece} />
          </DropdownMenuContent>
        </DropdownMenu>
        {open && <HeaderKeys panel={face} quiet />}
      </div>
      {open && (
        <div id={id} style={{ height }} className={cn('overflow-hidden', !came && 'animate-pulse')}>
          {came && <PieceFrame piece={piece} context={context} face={face} onHeight={piece.height ? undefined : fitted} className="h-full" />}
        </div>
      )}
    </section>
  )
}
