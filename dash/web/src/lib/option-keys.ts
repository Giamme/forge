// A list that a text field offers: the focus stays in the field, the arrow keys go through the list, and the field
// points at the option they are on (aria-activedescendant). Enter takes it. For a list the pointer alone reached.
import { useEffect, useId, useRef, useState, type KeyboardEvent } from 'react'

// useOptionKeys gives what the field, the list and each option of it take. count is how many options there are now;
// first has the first one ready for Enter before a key moved, or the one with that number.
export function useOptionKeys({ count, first = false, onPick }: { count: number; first?: boolean | number; onPick: (at: number) => void }) {
  const base = useId()
  const list = useRef<HTMLElement | null>(null)
  const [moved, setMoved] = useState<number | null>(null)
  const at = count === 0 ? -1 : moved === null ? (first === false ? -1 : Math.min(Number(first === true ? 0 : first), count - 1)) : Math.min(moved, count - 1)
  useEffect(() => {
    if (moved !== null) list.current?.querySelector('[role=option][aria-selected=true]')?.scrollIntoView?.({ block: 'nearest' })
  }, [moved])
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.altKey || event.ctrlKey || event.metaKey || event.nativeEvent.isComposing) return
    if (event.key === 'Enter') {
      if (at < 0) return
      event.preventDefault()
      onPick(at)
      setMoved(null)
      return
    }
    const to = { ArrowDown: at + 1, ArrowUp: at < 0 ? count - 1 : at - 1, PageDown: Math.min(at + 8, count - 1), PageUp: Math.max(at - 8, 0) }[event.key]
    if (to === undefined || count === 0) return
    event.preventDefault()
    setMoved((to + count) % count)
  }
  return {
    at,
    // again starts over: what was typed gives another list.
    again: () => setMoved(null),
    field: {
      role: 'combobox' as const,
      autoComplete: 'off',
      'aria-autocomplete': 'list' as const,
      'aria-expanded': count > 0,
      'aria-controls': count > 0 ? `${base}list` : undefined,
      'aria-activedescendant': at >= 0 ? `${base}${at}` : undefined,
      onKeyDown,
    },
    list: {
      id: `${base}list`,
      role: 'listbox' as const,
      ref: (el: HTMLElement | null) => {
        list.current = el
      },
      // A press here leaves the focus in the field.
      onMouseDown: (event: { preventDefault(): void }) => event.preventDefault(),
    },
    option: (n: number) => ({ id: `${base}${n}`, role: 'option' as const, 'aria-selected': n === at, onClick: () => onPick(n) }),
  }
}
