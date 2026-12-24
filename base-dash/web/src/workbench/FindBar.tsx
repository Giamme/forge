// The bar of the search within the page (page-search.ts), in the app's own window: over the panels at the top right, where a
// browser has it. It makes room for the match that one is at.
import { useEffect, useLayoutEffect, useRef, useState, useSyncExternalStore, type KeyboardEvent, type RefObject } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { MOST_FOUND, type Spot } from '@/lib/finder'
import { returnFocus } from '@/lib/frame-focus'
import { cn } from '@/lib/utils'
import { useCommands } from './context'
import { shortcut } from './keys'
import type { Found } from './page-search'

const GAP = 4 // px between the bar and a match, at least

export function FindBar({ page }: { page: RefObject<HTMLElement | null> }) {
  const store = useCommands()
  const { search } = store
  const found = useSyncExternalStore(search.subscribe, () => search.found)
  useEffect(() => {
    search.within(page.current, () => store.front())
    return () => search.within(null, () => store.front())
  }, [store, search, page])
  return found.open ? <Bar found={found} /> : null
}

function Bar({ found }: { found: Found }) {
  const { search } = useCommands()
  const { words, count, at, spot, part, silent, asked } = found
  const bar = useRef<HTMLDivElement>(null)
  const field = useRef<HTMLInputElement>(null)
  // The keys go back to what had them.
  useLayoutEffect(() => {
    const had = document.activeElement
    return () => {
      if (returnFocus(had) && had instanceof HTMLElement && had.isConnected) had.focus({ preventScroll: true })
    }
  }, [])
  useLayoutEffect(() => {
    field.current?.focus()
    field.current?.select()
  }, [asked])
  const [aside, setAside] = useState(0) // px that it stands further left, off the match
  useLayoutEffect(() => setAside(bar.current && spot ? leftOf(bar.current, spot) : 0), [spot])
  const none = !!words.trim() && !count
  // Words that the page has only later, as while it loads, are gone to then, for as long as the caret waits in the field.
  const waits = useRef(false)
  useEffect(() => {
    if (waits.current && count && at < 0 && document.activeElement === field.current) void search.step(1)
    waits.current = none
  }, [search, none, count, at])
  const onKeyDown = (event: KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return
    if (event.key === 'Enter' && event.target === field.current) void search.step(event.shiftKey ? -1 : 1)
    else if (event.key === 'Escape') search.close()
    else return
    event.preventDefault()
  }
  return (
    <div
      ref={bar}
      role="search"
      aria-label="Find on this page"
      data-slot="find-bar"
      data-unfound
      style={{ translate: `${-aside}px` }}
      className="absolute top-[38px] right-3 z-20 flex w-80 max-w-[calc(100%-24px)] items-center gap-0.5 rounded-panel border border-rule-2 bg-module-2 py-1 pr-1 pl-3 shadow-pop transition-[translate] duration-(--fd-motion-base) ease-(--fd-ease-out)"
      // Before its keys: the tip of the one that has the focus would take the Escape for itself.
      onKeyDownCapture={onKeyDown}
      // A press on its keys leaves the caret in the field: WebKit would take the focus from it and give it to nothing.
      onMouseDown={(event) => event.target !== field.current && event.preventDefault()}
    >
      <input
        ref={field}
        aria-label="Find on this page"
        value={words}
        placeholder="Find on this page"
        spellCheck={false}
        autoComplete="off"
        className="h-7 min-w-0 flex-1 border-0 bg-transparent text-body text-ink-strong outline-none placeholder:text-muted-foreground"
        onChange={(event) => void search.look(event.target.value)}
      />
      <span className={cn('flex-none px-1.5 mono-meta', none ? 'text-warn-ink' : 'text-muted-foreground')} aria-live="polite">
        {none ? (silent ? 'Cannot be searched' : part ? 'No match nearby' : 'No match') : words.trim() && numbers(found)}
      </span>
      <Step label="The one before" by={-1} off={!count} />
      <Step label="The next one" by={1} off={!count} />
      <Tip label="Close the search" shortcut="Esc">
        <Button variant="ghost" size="icon-sm" aria-label="Close the search" onClick={() => search.close()}>
          <Icon name="close" size={14} />
        </Button>
      </Tip>
    </div>
  )
}

function Step({ label, by, off }: { label: string; by: 1 | -1; off: boolean }) {
  const { search } = useCommands()
  return (
    <Tip label={label} shortcut={shortcut({ kind: by > 0 ? 'find-next' : 'find-previous' })}>
      <Button variant="ghost" size="icon-sm" aria-label={label} disabled={off} onClick={() => void search.step(by)}>
        <Icon name="arrow" size={14} className={by > 0 ? 'rotate-90' : '-rotate-90'} />
      </Button>
    </Tip>
  )
}

// leftOf is how far a bar has to stand further left for a match under its usual place to be free, in the page's own pixels; 0
// where it covers none, or where there is no room.
function leftOf(bar: HTMLElement, spot: Spot): number {
  const room = bar.offsetParent?.getBoundingClientRect()
  if (!room) return 0
  const zoom = bar.getBoundingClientRect().height / bar.offsetHeight || 1
  const [left, top] = [room.left + bar.offsetLeft * zoom, room.top + bar.offsetTop * zoom]
  const [right, bottom] = [left + bar.offsetWidth * zoom, top + bar.offsetHeight * zoom]
  if (spot.bottom <= top - GAP || spot.top >= bottom + GAP || spot.right <= left || spot.left >= right) return 0
  const by = right - spot.left + 3 * GAP
  return left - by > room.left ? by / zoom : 0
}

function numbers({ count, at, part }: Found): string {
  const all = `${count}${part || count >= MOST_FOUND ? '+' : ''}`
  return at < 0 ? all : `${at + 1} of ${all}`
}
