// The sections extensions add below a panel's own (Contract 10): a title that folds it, the page's own badge
// and keys beside it, and the page in its frame, as high as the page is, up to 320 pixels. A section's page
// loads when the section first comes on screen, and stays when the panel turns to another run or project: the
// page is told. One with a state shows once the extension's background page said that there is something to
// show, with the lamp and the words it gave; until it answers for another run, it stays as it showed last.
// What shows stays where it is, or the press that is on its way to it goes to something else: sections come in together,
// one that comes later goes below them, and each has the room it had the last time (section-last.ts).
import { useEffect, useId, useRef, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import type { SlotContext, SlotName } from '@/lib/extension-pieces'
import { usePieceStates } from '@/lib/piece-states'
import { usePref } from '@/lib/prefs'
import { HeaderKeys, PanelMarks } from './HeaderKeys'
import { PieceFrame } from './PieceFrame'
import { OwnEntries } from './PieceMenu'
import { Renewed } from './Renewed'
import { keepLast, lastOf } from './section-last'
import { titleOf, useSections, useSeen, type Shown } from './use-pieces'

const FOLDED_KEY = 'pieces.folded'
const isFolded = (value: unknown): value is string[] => Array.isArray(value) && value.every((v) => typeof v === 'string')

export function PieceSections({ slot, context, className }: { slot: SlotName; context: SlotContext; className?: string }) {
  const sections = useSections(slot, context)
  const states = usePieceStates(sections, context)
  const [folded, setFolded] = usePref<string[]>(FOLDED_KEY, [], isFolded)
  const about = context.run || context.project || ''
  const [waited, setWaited] = useState<string | null>(null) // about what the extensions had their time to answer
  useEffect(() => {
    const timer = setTimeout(setWaited, TOGETHER, about)
    return () => clearTimeout(timer)
  }, [about])
  const wait = waited !== about && states.some((state) => state === undefined)
  // The order they came in, for as long as the panel is open: the next time each has its own place from the start. One that
  // goes, as another run has nothing for it, gives its place up: it comes back below those that stayed.
  const [order, setOrder] = useState<readonly string[]>([])
  const shown = sections.flatMap((piece, i): Shown[] => {
    const state = states[i]
    const had = lastOf(piece.id, about).shown
    if (state === undefined) return had ? [{ piece, state: NOT_SAID }] : []
    if (!state || state.hidden || (wait && !had && !order.includes(piece.id))) return []
    return [{ piece, state }]
  })
  const late = shown.flatMap(({ piece }) => (order.includes(piece.id) ? [] : [piece.id]))
  const stayed = order.filter((id) => shown.some(({ piece }) => piece.id === id))
  if (late.length || stayed.length < order.length) setOrder([...stayed, ...late])
  shown.sort((a, b) => placeIn(order, a) - placeIn(order, b))
  const empty = JSON.stringify(sections.flatMap(({ id }, i) => (states[i] === null || states[i]?.hidden ? [id] : [])))
  useEffect(() => {
    for (const id of JSON.parse(empty) as string[]) keepLast(id, about, { shown: false })
  }, [empty, about])
  if (!shown.length) return null
  return (
    <div data-slot="piece-sections" className={className}>
      {shown.map((one) => {
        const { id } = one.piece
        const open = !folded.includes(id)
        return <Section key={id} shown={one} about={about} context={context} open={open} onOpen={(now) => setFolded(now ? folded.filter((other) => other !== id) : [...folded, id])} />
      })}
    </div>
  )
}

// placeIn is where a section stands in that order: at its end while it is not in it.
const placeIn = (order: readonly string[], { piece }: Shown) => (order.includes(piece.id) ? order.indexOf(piece.id) : order.length)

// onceStill does something once the pointer has not moved for a moment over the page that an element stands in, and answers
// what calls it off: one that moves may be on its way to a press.
function onceStill(element: HTMLElement | null, then: () => void) {
  const page = element?.ownerDocument ?? document
  let timer: ReturnType<typeof setTimeout> | undefined
  const callOff = () => {
    clearTimeout(timer)
    page.removeEventListener('pointermove', wait, true)
  }
  const wait = () => {
    clearTimeout(timer)
    timer = setTimeout(() => {
      callOff()
      then()
    }, SETTLED)
  }
  page.addEventListener('pointermove', wait, true)
  wait()
  return callOff
}

// onceLeft does something once the pointer is not on an element, and answers what calls it off.
function onceLeft(element: HTMLElement | null | undefined, then: () => void) {
  if (!element?.matches(':hover')) return void then()
  element.addEventListener('pointerleave', then, { once: true })
  return () => element.removeEventListener('pointerleave', then)
}

const NOT_SAID = {}
const TOGETHER = 1000 // ms for the extensions to answer in, before those that did come in without the others
const LEAST = 24
const MOST = 320
const LOADING = 72 // px, for a page that never said how high it is
const SETTLED = 300 // ms a page stays lower, and the pointer where it is, before its section takes less room
const LONG = 4000 // ms a page is busy before its section takes more room for that

function Section({ shown, about, context, open, onOpen }: { shown: Shown; about: string; context: SlotContext; open: boolean; onOpen: (open: boolean) => void }) {
  const { piece, state } = shown
  const title = titleOf(shown)
  const Heading = piece.slot === 'project.sections' ? 'h2' : 'h3' // there right below the project's name, else in a run's part
  const id = useId()
  const face = `${piece.id}:${id}`
  const place = useRef<HTMLElement>(null)
  const seen = useSeen(place)
  const [came, setCame] = useState(false)
  if (seen && open && !came) setCame(true)
  const [height, setHeight] = useState(() => piece.height ?? lastOf(piece.id, about).height ?? LOADING)
  const [before, setBefore] = useState(about)
  if (before !== about) {
    setBefore(about)
    setHeight(piece.height ?? lastOf(piece.id, about).height ?? height)
  }
  const said = state !== NOT_SAID
  useEffect(() => {
    if (said) keepLast(piece.id, about, { shown: true })
  }, [piece.id, about, said])
  // More room at once, less only when the page stays lower: one that turns to another run is almost empty before it
  // draws that one. A page that says it is busy still waits for what it shows, so it keeps the room that this took last.
  // Less room moves what stands there, so it waits for the pointer to rest, and to leave the sections: it may be about to press.
  const callOff = useRef<() => void>(undefined)
  useEffect(() => () => callOff.current?.(), [about])
  const fitted = (now: number, busy = false) => {
    const next = Math.round(Math.min(MOST, Math.max(LEAST, now)))
    const take = () => {
      if (!busy) keepLast(piece.id, about, { height: next })
      setHeight(next)
    }
    const takeLess = () => {
      keepLast(piece.id, about, { height: next })
      callOff.current = onceLeft(place.current?.parentElement, take)
    }
    callOff.current?.()
    if (next === height || (next > height && !(busy && lastOf(piece.id, about).height))) take()
    else if (next > height) {
      const timer = setTimeout(take, LONG)
      callOff.current = () => clearTimeout(timer)
    } else if (!busy) callOff.current = onceStill(place.current, takeLess)
  }
  return (
    <section ref={place} data-slot="piece-section" data-piece={piece.id} aria-label={title} className="group/section border-t border-rule">
      <div className="flex min-h-9 items-center gap-1 pr-2">
        <Heading className="m-0 flex min-w-0 flex-1">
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
        </Heading>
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
            <Renewed key={piece.src}>
              <PieceFrame piece={piece} context={context} face={face} onHeight={piece.height ? undefined : fitted} />
            </Renewed>
          )}
        </div>
      )}
    </section>
  )
}
