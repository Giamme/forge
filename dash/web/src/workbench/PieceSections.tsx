// The sections extensions add below a panel's own (Contract 10): a title that folds it, the page's own badge
// and keys beside it, and the page in its frame, as high as the page is, up to 320 pixels. A section's page
// loads when the section first comes on screen, and stays when the panel turns to another run or project: the
// page is told. One with a state shows once the extension's background page said that there is something to
// show, with the lamp and the words it gave; until it answers for another run, it stays as it showed last.
import { useEffect, useId, useRef, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { fits, type SlotContext, type SlotName } from '@/lib/extension-pieces'
import { usePieceStates } from '@/lib/piece-states'
import { usePref } from '@/lib/prefs'
import { HeaderKeys, PanelMarks } from './HeaderKeys'
import { PieceFrame } from './PieceFrame'
import { OwnEntries } from './PieceMenu'
import { usePieces } from './registry'
import { Renewed } from './Renewed'
import { keepLast, lastOf } from './section-last'
import { titleOf, useSeen, type Shown } from './use-pieces'

const FOLDED_KEY = 'pieces.folded'
const isFolded = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === 'string')

export function PieceSections({ slot, context, className }: { slot: SlotName; context: SlotContext; className?: string }) {
  const sections = usePieces(slot).filter((piece) => piece.kind === 'section' && fits(piece, context))
  const states = usePieceStates(sections, context)
  const [folded, setFolded] = usePref<string[]>(FOLDED_KEY, [], isFolded)
  const shown = sections.flatMap((piece, i): Shown[] => {
    const state = states[i]
    if (state === undefined) return lastOf(piece.id).shown ? [{ piece, state: NOT_SAID }] : []
    return state && !state.hidden ? [{ piece, state }] : []
  })
  const empty = JSON.stringify(sections.flatMap(({ id }, i) => (states[i] === null || states[i]?.hidden ? [id] : [])))
  useEffect(() => {
    for (const id of JSON.parse(empty) as string[]) keepLast(id, { shown: false })
  }, [empty])
  if (!shown.length) return null
  return (
    <div data-slot="piece-sections" className={className}>
      {shown.map((one) => {
        const { id } = one.piece
        const open = !folded.includes(id)
        return <Section key={id} shown={one} context={context} open={open} onOpen={(now) => setFolded(now ? folded.filter((other) => other !== id) : [...folded, id])} />
      })}
    </div>
  )
}

const NOT_SAID = {}
const LEAST = 24
const MOST = 320
const LOADING = 72 // px, for a page that never said how high it is
const SETTLED = 300 // ms a page stays lower before its section takes less room

function Section({ shown, context, open, onOpen }: { shown: Shown; context: SlotContext; open: boolean; onOpen: (open: boolean) => void }) {
  const { piece, state } = shown
  const title = titleOf(shown)
  const id = useId()
  const face = `${piece.id}:${id}`
  const place = useRef<HTMLElement>(null)
  const seen = useSeen(place)
  const [came, setCame] = useState(false)
  if (seen && open && !came) setCame(true)
  const [height, setHeight] = useState(() => piece.height ?? lastOf(piece.id).height ?? LOADING)
  useEffect(() => keepLast(piece.id, { shown: true }), [piece.id])
  // More room at once, less only when the page stays lower: one that turns to another run is almost empty before it
  // draws that one.
  const lower = useRef<ReturnType<typeof setTimeout>>(undefined)
  useEffect(() => () => clearTimeout(lower.current), [])
  const fitted = (now: number) => {
    const next = Math.round(Math.min(MOST, Math.max(LEAST, now)))
    const take = () => {
      keepLast(piece.id, { height: next })
      setHeight(next)
    }
    clearTimeout(lower.current)
    if (next >= height) take()
    else lower.current = setTimeout(take, SETTLED)
  }
  return (
    <section ref={place} data-slot="piece-section" data-piece={piece.id} aria-label={title} className="group/section border-t border-rule">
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
            <span className="truncate">{title}</span>
            {state.lamp && <Lamp state={state.lamp} decorative className="size-[7px]" />}
            {state.text && <span className="flex-none mono-meta text-[11px] text-ink-2">{state.text}</span>}
            <PanelMarks panel={face} />
          </button>
        </h3>
        <DropdownMenu>
          <DropdownMenuTrigger
            render={
              <Button
                variant="ghost"
                size="icon-sm"
                aria-label={`More for ${title}`}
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
        <div id={id} style={{ height }} className="relative overflow-hidden">
          {came && (
            <Renewed>
              <PieceFrame piece={piece} context={context} face={face} onHeight={piece.height ? undefined : fitted} className="h-full" />
            </Renewed>
          )}
        </div>
      )}
    </section>
  )
}
