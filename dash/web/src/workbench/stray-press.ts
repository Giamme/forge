// The app hears nothing of a press on an extension's frame: it goes to the page in it. But for a moment while another
// frame of the window comes, goes or changes its size, Chrome gives the app what was meant for that page: all of a
// press, or only its way down. It then comes to the frame's element, where nothing answered it, and the person had
// pressed for nothing. The app says to the page what it heard and where (press.passed), and the kit does the press
// there (passPress in forge-kit.js). A drag is not passed on.
import { useEffect, type RefObject } from 'react'
import { intoFrame } from '@/lib/frame-focus'
import { inputFor } from '@/lib/frame-input'

const PARTS = ['mousedown', 'click', 'dblclick', 'contextmenu'] as const

// PassedPress is what came of a press. x and y are shares of the frame's width and height: the interface size draws a
// page smaller or larger than it takes itself to be.
export interface PassedPress {
  type: (typeof PARTS)[number]
  button: number
  times: number // which press of a quick row it is, as an event's detail
  x: number
  y: number
  ctrl: boolean // the keys that were held
  alt: boolean
  shift: boolean
  meta: boolean
}

// strayPresses tells of what comes to a frame's element, until what it returns is called.
export function strayPresses(frame: HTMLIFrameElement, tell: (press: PassedPress) => void): () => void {
  const pass = (event: MouseEvent) => {
    event.stopPropagation() // It is no press on what the frame stands in, and opens no menu of the app's page.
    event.preventDefault()
    if (event.type === 'mousedown') intoFrame(frame)
    inputFor(frame)
    const { left, top, width, height } = frame.getBoundingClientRect()
    const { button, detail: times, clientX, clientY, ctrlKey: ctrl, altKey: alt, shiftKey: shift, metaKey: meta } = event
    const type = event.type as PassedPress['type']
    tell({ type, button, times, x: (clientX - left) / width, y: (clientY - top) / height, ctrl, alt, shift, meta })
  }
  for (const type of PARTS) frame.addEventListener(type, pass)
  return () => {
    for (const type of PARTS) frame.removeEventListener(type, pass)
  }
}

export function useStrayPresses(frame: RefObject<HTMLIFrameElement | null>, tell: (press: PassedPress) => void) {
  useEffect(() => (frame.current ? strayPresses(frame.current, tell) : undefined), [frame, tell])
}
