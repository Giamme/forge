// Dialogs that come up by themselves: an AI asks for a change, an extension wants to send something. The person
// may be typing just then, or about to press what is behind the dialog now, and nothing of that may answer it.
// So such a dialog waits until they stop typing (useOnceQuiet), has the focus on none of its keys, and takes no
// key and no press until there was none for a moment (holdBack; components/ui/alert-dialog.tsx, guarded).
import { useEffect, useState } from 'react'

const PAUSE_MS = 1000 // without a key in the field the person types in: then they have stopped
const HOLD_MS = 500 // without a key or a press since the dialog came up: then the next one is meant for it

const ANSWERS = new Set(['Enter', ' ', 'Escape'])

let typed: { field: Element; at: number } | null = null

const isField = (target: EventTarget | null): target is HTMLElement =>
  target instanceof HTMLElement && (target.isContentEditable || target.matches('input, textarea, select'))

// watchTyping notes each key that goes to a field or a terminal of this window; what it returns stops that.
export function watchTyping(): () => void {
  const note = (event: KeyboardEvent) => {
    if (isField(event.target)) typed = { field: event.target, at: performance.now() }
  }
  window.addEventListener('keydown', note, true)
  return () => window.removeEventListener('keydown', note, true)
}

// typedIn notes a key in an extension's page, which this window does not see: the page's kit says so.
export function typedIn(frame: HTMLIFrameElement) {
  typed = { field: frame, at: performance.now() }
}

// typingFor is how much longer the person counts as typing, in ms: 0 when they do not type. A field they left, such
// as the palette's once its command runs, is not typed in any more.
function typingFor(): number {
  if (!typed || document.activeElement !== typed.field) return 0
  return Math.max(0, typed.at + PAUSE_MS - performance.now())
}

// useOnceQuiet is item once the person does not type, and undefined until then. An item that need not wait
// (waits false) is there at once.
export function useOnceQuiet<T>(item: T | undefined, waits: boolean): T | undefined {
  const [shown, setShown] = useState<T>()
  const holds = item !== undefined && waits && shown !== item
  useEffect(() => {
    if (!holds) return
    let timer: ReturnType<typeof setTimeout>
    const look = () => {
      const left = typingFor()
      if (left > 0) timer = setTimeout(look, left)
      else setShown(item)
    }
    timer = setTimeout(look, 0)
    return () => clearTimeout(timer)
  }, [holds, item])
  return holds ? undefined : item
}

// holdBack keeps what the person does in win from a dialog that just came up: every key, until there was no key and
// no press for a moment, which free is told; and after that an Enter, a Space or an Escape that comes in a row with
// other keys, as in a line that is typed blindly, unless they went to a field of the dialog. What it returns ends it.
export function holdBack(win: Window, free: () => void): () => void {
  let last = performance.now()
  let held = true
  let timer: ReturnType<typeof setTimeout>
  const look = () => {
    const left = last + HOLD_MS - performance.now()
    if (left > 0) {
      timer = setTimeout(look, left)
      return
    }
    held = false
    free()
  }
  timer = setTimeout(look, HOLD_MS)
  const key = (event: KeyboardEvent) => {
    const now = performance.now()
    // What they type into a field of the dialog, they typed for it.
    if (held || (ANSWERS.has(event.key) && now - last < HOLD_MS && !isField(event.target))) {
      event.preventDefault()
      event.stopImmediatePropagation()
      if (!held) return // pressed again a moment later, it counts
    }
    last = now
  }
  const press = () => {
    if (held) last = performance.now()
  }
  win.addEventListener('keydown', key, true)
  win.addEventListener('pointerdown', press, true)
  return () => {
    clearTimeout(timer)
    win.removeEventListener('keydown', key, true)
    win.removeEventListener('pointerdown', press, true)
  }
}

// useHeld says whether a dialog in the window of element still holds back what the person does (guarded).
export function useHeld(guarded: boolean, windowOf: () => Window | null | undefined): boolean {
  const [held, setHeld] = useState(guarded)
  useEffect(() => {
    if (!guarded) return
    return holdBack(windowOf() ?? window, () => setHeld(false))
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once, for the life of the dialog
  }, [])
  return held
}
