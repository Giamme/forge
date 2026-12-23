// A group of radios one moves through with the arrow keys, Home and End, as radios do: the one moved to is picked. The
// group takes it as its onKeyDown; its picked radio (or the first) has tabIndex 0 and the others -1, so Tab goes past it.
import type { KeyboardEvent } from 'react'

export function radioKeys(event: KeyboardEvent<HTMLElement>) {
  if (event.altKey || event.ctrlKey || event.metaKey) return
  const radios = [...event.currentTarget.querySelectorAll<HTMLElement>('[role=radio]:not(:disabled):not([aria-disabled=true])')]
  const at = radios.findIndex((radio) => radio.contains(event.target as Node))
  if (at < 0) return
  const to = { ArrowRight: at + 1, ArrowDown: at + 1, ArrowLeft: at - 1, ArrowUp: at - 1, Home: 0, End: radios.length - 1 }[event.key]
  if (to === undefined) return
  event.preventDefault()
  const next = radios[(to + radios.length) % radios.length]
  next.focus()
  next.click()
}
