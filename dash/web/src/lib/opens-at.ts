// A talk that does not open at its end but where something in it is: the run whose page it is on. The first time that it
// shows, that place comes into view and stays there until the person moves on; later the talk is where they left it
// (workbench/kept-scroll.ts, lib/follow-end.ts).
import { useLayoutEffect, useRef, type RefObject } from 'react'
import { useKept } from './kept'
import { bringIntoView } from './stays-in-view'

// useOpensAt opens box, the talk of this name, at the message that the selector finds in it, or at a place in that message,
// once it is there and one can see it: behind another tab the box has no size, and does not scroll.
export function useOpensAt(box: RefObject<HTMLElement | null>, name: string, there: boolean, message: string, inside?: string) {
  const [opened, setOpened] = useKept(`opened:${name}`, false)
  const comes = useRef(!opened)
  useLayoutEffect(() => {
    const element = box.current
    if (!element || !there || !comes.current) return
    let stays: (() => void) | undefined
    const open = () => {
      const found = element.clientHeight > 0 ? element.querySelector<HTMLElement>(message) : null
      const place = (inside && found?.querySelector<HTMLElement>(inside)) || found
      if (!place) return
      sizes.disconnect()
      comes.current = false
      setOpened(true)
      stays = bringIntoView(place, element.firstElementChild ?? element, 'center')
    }
    const sizes = new ResizeObserver(open)
    sizes.observe(element)
    open()
    return () => {
      sizes.disconnect()
      stays?.()
    }
  }, [box, message, inside, there, setOpened])
}

function scrollOn(box: HTMLElement, by: number) {
  box.scrollTop += by
}

// useStaysPut keeps what one reads in box where it is as more comes above it. Chrome does that by itself but for a box that
// is at its top, and WebKit, which draws the app's own window on a Mac and on Linux, never: so the box has it done here
// alone (overflow-anchor: none). first is the number of the first message in it, which has it in data-n.
export function useStaysPut(box: RefObject<HTMLElement | null>, first: number | undefined) {
  const top = useRef<{ n: number; at: number }>(null)
  useLayoutEffect(() => {
    const element = box.current
    const offset = (n: number) => element?.querySelector<HTMLElement>(`[data-n="${n}"]`)?.offsetTop
    if (!element || first === undefined) return
    const was = top.current
    if (was && first < was.n) scrollOn(element, (offset(was.n) ?? was.at) - was.at)
    top.current = { n: first, at: offset(first) ?? 0 }
  }, [box, first])
}
