// The pictures that forge took of a page, whole (lib/looks.ts): one page at a time, as wide as it was taken, with a key
// for each of its looks. The looks lie on each other, so what differs between two shows as one goes from one to the
// other. A press on the picture shows how it was before for as long as it is held, as a program for photographs does.
// Beside it, or under it where there is little room, is what stood out as the picture was taken.
import { useEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent, type RefObject } from 'react'
import { Icon } from '@/components/icons'
import { Reading, Say } from '@/components/say'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogTitle } from '@/components/ui/dialog'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { usePicture } from '@/lib/app-picture'
import { oldNotes, type Look, type Screen } from '@/lib/looks'
import { saveBytes } from '@/lib/save'
import { cn } from '@/lib/utils'
import { PictureNotes } from './look-notes'

export const GONE = 'These pictures are not there any more.'

interface ViewerProps {
  screens: readonly Screen[]
  at: string | null // the page that is shown, null: the viewer is closed
  onAt: (id: string | null) => void
  reading?: boolean // the pages are on their way
  error?: string
  onClosed?: () => void // it has faded
}

export function LookViewer({ screens, at, onAt, reading, error, onClosed }: ViewerProps) {
  const [last, setLast] = useState(at) // what is in the dialog stays as it fades
  if (at !== null && at !== last) setLast(at)
  const shown = screens.find(({ id }) => id === last)
  const page = useRef<HTMLDivElement>(null)
  return (
    <Dialog open={at !== null} onOpenChange={(open) => !open && onAt(null)} onOpenChangeComplete={(open) => !open && onClosed?.()}>
      <DialogContent className="h-full w-full" initialFocus={shown && page}>
        {shown ? (
          <Whole screens={screens} screen={shown} page={page} onAt={onAt} />
        ) : (
          <>
            <DialogTitle className="sr-only">How it looks</DialogTitle>
            {/* Without the last word a page has none: its pictures are taken anew, or went with the run. */}
            {reading || error ? <Reading what="the pictures" error={error} /> : <Say>{GONE}</Say>}
            <Button size="sm" variant="outline" className="mx-3 self-start" onClick={() => onAt(null)}>
              Close
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  )
}

function Whole({ screens, screen, page, onAt }: { screens: readonly Screen[]; screen: Screen; page: RefObject<HTMLDivElement | null>; onAt: (id: string | null) => void }) {
  const [of, setOf] = useState<Look['of'] | null>(null) // the look asked for: it stays from one page to the next
  const [held, setHeld] = useState(false)
  const looks = screen.wanted ? [...screen.looks, screen.wanted] : screen.looks
  const newest = screen.looks[screen.looks.length - 1]
  const before = screen.looks.find((look) => look.of === 'before')
  const chosen = looks.find((look) => look.of === of) ?? newest
  const other = chosen.of === 'before' || chosen.of === 'wanted' ? newest : before
  const beside = other && other !== chosen ? other : undefined
  const look = held && beside ? beside : chosen
  const old = useMemo(() => oldNotes(screens), [screens])
  // Its room is there for all of the pages or for none, so that each picture stands where the one before it was.
  const noted = screens.some(({ looks }) => looks.some(({ notes }) => notes.length))

  // It may come in place of the words that the pictures are read, and the focus went with their key.
  useEffect(() => {
    const doc = page.current?.ownerDocument
    if (doc && doc.activeElement === doc.body) page.current?.focus()
  }, [page])

  const n = screens.indexOf(screen)
  const go = (step: number) => {
    const next = screens[n + step]
    if (!next) return
    setHeld(false)
    if (page.current) Object.assign(page.current, { scrollTop: 0, scrollLeft: 0 })
    if (!screens[n + 2 * step]) page.current?.focus() // the pressed key is off now, and would take the focus with it
    onAt(next.id)
  }
  const onKeyDown = (event: KeyboardEvent) => {
    const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0
    // The keys of the looks go from one to the other with the same arrows.
    if (!step || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || (event.target as Element).closest('[data-slot=toggle-group]')) return
    event.preventDefault()
    go(step)
  }
  const hold = (event: PointerEvent) => event.button === 0 && event.pointerType !== 'touch' && beside && setHeld(true)
  // The press may end anywhere.
  useEffect(() => {
    if (!held) return
    const win = page.current?.ownerDocument.defaultView ?? window
    const over = () => setHeld(false)
    for (const end of ['pointerup', 'pointercancel', 'blur']) win.addEventListener(end, over)
    return () => {
      for (const end of ['pointerup', 'pointercancel', 'blur']) win.removeEventListener(end, over)
    }
  }, [held, page])

  return (
    <div data-slot="look-viewer" className="@container flex min-h-0 flex-1 flex-col" onKeyDown={onKeyDown}>
      <header className="flex flex-none flex-wrap items-center gap-x-4 gap-y-2 border-b border-rule py-2 pr-2 pl-4">
        <div className="flex min-w-[160px] flex-1 flex-col gap-0.5">
          <DialogTitle className="truncate text-panel">{screen.name}</DialogTitle>
          <p className="m-0 truncate mono-meta text-muted-foreground">{[screen.repo, screen.route, screen.width, look.state].filter(Boolean).join(' · ') || '\u00a0'}</p>
        </div>
        {looks.length > 1 && (
          <div className="@max-[640px]:order-last @max-[640px]:basis-full">
            <ToggleGroup
              size="sm"
              aria-label="Which look"
              value={[look.of]}
              onValueChange={(value) => value[0] && setOf(value[0] as Look['of'])}
              onClick={(event) => event.detail > 0 && page.current?.focus()} // after a pointer the arrows go on through the pages
            >
              {looks.map((one) => (
                <ToggleGroupItem key={one.of} value={one.of} title={one.about}>
                  {one.name}
                </ToggleGroupItem>
              ))}
            </ToggleGroup>
          </div>
        )}
        <div className="flex flex-none items-center gap-0.5">
          {screens.length > 1 && (
            <>
              <Tip label="The page before" shortcut="←">
                <Button size="icon-sm" variant="ghost" aria-label="The page before" disabled={n === 0} onClick={() => go(-1)}>
                  <Icon name="kit:chevron-left" />
                </Button>
              </Tip>
              <span className="min-w-[44px] text-center mono-meta text-muted-foreground" aria-live="polite">
                {n + 1} of {screens.length}
              </span>
              <Tip label="The next page" shortcut="→">
                <Button size="icon-sm" variant="ghost" aria-label="The next page" disabled={n === screens.length - 1} onClick={() => go(1)}>
                  <Icon name="kit:chevron-right" />
                </Button>
              </Tip>
            </>
          )}
          <SaveKey look={look} />
          <Tip label="Close" shortcut="Esc">
            <Button size="icon-sm" variant="ghost" aria-label="Close" onClick={() => onAt(null)}>
              <Icon name="close" />
            </Button>
          </Tip>
        </div>
      </header>
      <div className="flex min-h-0 flex-1 flex-col @min-[860px]:flex-row">
        <div ref={page} tabIndex={0} role="group" aria-label="The page" className="min-h-0 min-w-0 flex-1 overflow-auto bg-desk outline-none focus-visible:-outline-offset-2">
          <div onPointerDown={hold} className={cn('grid w-full justify-items-center p-4 select-none', beside && 'cursor-pointer')}>
            {looks.map((one) => (
              <Picture key={one.address} look={one} screen={screen} shown={one === look} />
            ))}
          </div>
        </div>
        {noted && (
          <PictureNotes
            look={look}
            old={old}
            className="max-h-[36%] flex-none border-t border-rule @min-[860px]:max-h-none @min-[860px]:w-[288px] @min-[860px]:border-t-0 @min-[860px]:border-l"
          />
        )}
      </div>
      <footer className="flex flex-none flex-wrap items-center justify-between gap-x-4 border-t border-rule px-4 py-1.5 mono-meta text-muted-foreground">
        <span>{look.about}</span>
        {beside && <span>Hold the picture to see it {beside === before ? 'before' : 'now'}.</span>}
      </footer>
      {/* The neighbours are there as one goes to them. */}
      {[screens[n - 1], screens[n + 1]].map((next) => next && <Ahead key={next.id} address={next.looks[next.looks.length - 1].address} />)}
    </div>
  )
}

function Ahead({ address }: { address: string }) {
  usePicture(address)
  return null
}

// Picture is a look, in its place under or over the others. One of a screen with more dots to the inch is twice as large
// as the page was: it is shown as wide as the page. No picture is wider than the room there is.
function Picture({ look, screen, shown }: { look: Look; screen: Screen; shown: boolean }) {
  const { url, lost } = usePicture(look.address)
  const [natural, setNatural] = useState(0)
  const place = cn('col-start-1 row-start-1', !shown && 'invisible')
  if (lost) return <Say className={place}>This picture is not there any more.</Say>
  if (!url) return <Reading what="the picture" className={place} />
  const wide = look.of !== 'wanted' && screen.wide && natural > screen.wide * 1.4 ? screen.wide : natural
  return (
    <img
      src={url}
      alt={`${screen.name}: ${look.name}`}
      aria-hidden={!shown}
      draggable={false}
      onLoad={(event) => setNatural(event.currentTarget.naturalWidth)}
      style={wide ? { width: wide } : undefined}
      className={cn('h-auto max-w-full rounded-small border border-rule', place)}
    />
  )
}

function SaveKey({ look }: { look: Look }) {
  const { url } = usePicture(look.address)
  const save = () => {
    const file = decodeURIComponent(look.address.replace(/\?.*$/, '').replace(/^.*\//, ''))
    const name = file.replace(/(\.\w+)$/, look.of === 'now' || look.of === 'merged' ? '$1' : `-${look.name.toLowerCase().replace(/ /g, '-')}$1`)
    void saveBytes(name, Uint8Array.from(atob(url.slice(url.indexOf(',') + 1)), (one) => one.charCodeAt(0)))
  }
  return (
    <Tip label="Save this picture">
      <Button size="icon-sm" variant="ghost" aria-label="Save this picture" disabled={!url} onClick={save}>
        <Icon name="kit:download" />
      </Button>
    </Tip>
  )
}
