// The focus into an extension's frame, and back into it after a dialog closes. Base UI gives focus back
// to the element that had it, which for a frame is iframe.focus(): after that, Chrome leaves the page's
// document.activeElement on that frame even once the user clicks into another frame. The click gate
// (frame-bridge.ts, clickedIn) reads activeElement, so it then refused the frame clicked and accepted
// the one no longer in use. Focusing the frame's window instead keeps activeElement true.
import { useLayoutEffect, useState } from 'react'

const LATE = 200 // ms after which what waits for the keys goes on without them, as in a window that is not in front

// intoFrame gives an extension's page the keys, and then does what waited for that: Chrome lets a page put the
// focus on one of its own fields only while it has the keys, or once somebody has pressed something in it.
export function intoFrame(frame: HTMLIFrameElement | null | undefined, then?: () => void) {
  const win = frame?.ownerDocument.defaultView
  if (!then || !win || frame.ownerDocument.activeElement === frame) {
    frame?.contentWindow?.focus()
    then?.()
    return
  }
  const on = () => {
    clearTimeout(late)
    win.removeEventListener('blur', on)
    then()
  }
  const late = setTimeout(on, LATE)
  win.addEventListener('blur', on) // the frame has them
  frame.contentWindow?.focus()
}

type FinalFocus<T> = boolean | React.RefObject<HTMLElement | null> | ((closeType: T) => boolean | HTMLElement | null | void) | undefined

// useFrameSafeFinalFocus wraps a popup's finalFocus: when nothing else was asked for and a frame had the
// focus when the popup opened, the focus goes back through the frame's window. The popup holds an Opener,
// which says what had it.
export function useFrameSafeFinalFocus<T>(given: FinalFocus<T>): [FinalFocus<T>, (opener: Element | null) => void] {
  const [opener, setOpener] = useState<Element | null>(null)
  return [given ?? (() => returnFocus(opener)), setOpener]
}

// Opener is the first thing in a popup, so it is there before anything of the popup takes the focus.
export function Opener({ found }: { found: (opener: Element | null) => void }) {
  useLayoutEffect(() => found(document.activeElement), [found])
  return null
}

// returnFocus answers Base UI's finalFocus: false once the focus is in a frame, because a pick in the popup
// put it there, or because it had it before and has it back.
export function returnFocus(opener: Element | null): boolean {
  const now = document.activeElement
  if (now instanceof HTMLIFrameElement && now !== opener) return false
  if (!(opener instanceof HTMLIFrameElement) || !opener.isConnected || !opener.contentWindow) return true
  opener.contentWindow.focus()
  return false
}
