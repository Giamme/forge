// The search in a terminal's text: a small box in its corner, over the text, so that the program in it keeps its size.
// A search starts from the newest match, at the end of the text: Enter goes on to older ones, up the page, and Shift
// Enter back to newer ones, as the arrows up and down do.
import { useEffect, useEffectEvent, type RefObject } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { countOf, type Matches, type Search } from './terminal-parts'

interface Props {
  field: RefObject<HTMLInputElement | null>
  search: Search
  matches: Matches | null
  onChange(search: Search): void // looks for it from the newest match
  onStep(to: 'older' | 'newer'): void
  onClose(): void
}

export function TerminalSearch({ field, search, matches, onChange, onStep, onClose }: Props) {
  const { text, matchCase } = search
  // It opens with the word looked for last, or the one selected: marked in the text at once, and typing replaces it.
  const open = useEffectEvent(() => {
    field.current?.focus()
    field.current?.select()
    if (text) onChange(search)
  })
  useEffect(() => open(), [])
  const none = !!text && matches?.count === 0
  return (
    <div
      data-slot="terminal-search"
      role="search"
      className="absolute top-1.5 right-4 z-10 flex w-80 max-w-[calc(100%-24px)] items-center gap-0.5 rounded-key border border-glass-off bg-glass py-1 pr-1 pl-2.5 shadow-pop"
      // Before its keys: the tip of the one that has the focus would take the Escape for itself.
      onKeyDownCapture={(event) => {
        if (event.key !== 'Escape' || event.nativeEvent.isComposing) return
        event.preventDefault()
        onClose()
      }}
    >
      <input
        ref={field}
        aria-label="Find in the terminal"
        value={text}
        placeholder="Find"
        spellCheck={false}
        className="h-6 min-w-0 flex-1 border-0 bg-transparent font-mono text-[12px] text-glass-ink outline-none placeholder:text-glass-dim"
        onChange={(event) => onChange({ ...search, text: event.target.value })}
        onKeyDown={(event) => {
          const to = { Enter: event.shiftKey ? 'newer' : 'older', ArrowUp: 'older', ArrowDown: 'newer' }[event.key] as 'older' | 'newer' | undefined
          if (!to || event.nativeEvent.isComposing) return
          event.preventDefault()
          if (text) onStep(to)
        }}
      />
      <span className={cn('flex-none px-1.5 mono-meta', none ? 'text-glass-amber' : 'text-glass-dim')} aria-live="polite">
        {text && matches ? countOf(matches) : ''}
      </span>
      <Tip label="Match case">
        <Button variant="glass" size="icon-sm" aria-label="Match case" aria-pressed={matchCase} className="font-sans text-[12px]" onClick={() => onChange({ ...search, matchCase: !matchCase })}>
          Aa
        </Button>
      </Tip>
      <Tip label="Older match" shortcut="Enter">
        <Button variant="glass" size="icon-sm" aria-label="Older match" disabled={!text} onClick={() => onStep('older')}>
          <Icon name="arrow" size={14} className="-rotate-90" />
        </Button>
      </Tip>
      <Tip label="Newer match" shortcut="Shift Enter">
        <Button variant="glass" size="icon-sm" aria-label="Newer match" disabled={!text} onClick={() => onStep('newer')}>
          <Icon name="arrow" size={14} className="rotate-90" />
        </Button>
      </Tip>
      <Tip label="Close the search" shortcut="Esc">
        <Button variant="glass" size="icon-sm" aria-label="Close the search" onClick={onClose}>
          <Icon name="close" size={14} />
        </Button>
      </Tip>
    </div>
  )
}
