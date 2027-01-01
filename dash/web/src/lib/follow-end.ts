// A log that shows its newest line: it stays at its end until the user scrolls up, and follows again once
// they are back at the end or press Follow. Behind another tab it has no size, and it comes back at its
// top, so it goes to its end whenever it gets a size. Whether it follows is kept with its name
// (lib/kept.ts); the place of one scrolled up is its panel's to keep (workbench/kept-scroll.ts, which
// leaves a log that follows alone: data-follows).
import { useEffect, useLayoutEffect, type RefObject } from 'react'
import { useKept } from './kept'

const NEAR = 24 // px from the end that still count as at it

function toEnd(box: HTMLElement) {
  box.scrollTop = box.scrollHeight
}

// useFollowEnd follows the end of box: name is the log's, news changes with what it shows, on says
// whether it follows at all (a conversation does only while it runs), and first whether it does from the
// start (not one that opens at another place, lib/opens-at.ts). log goes on the box.
export function useFollowEnd(box: RefObject<HTMLElement | null>, name: string, news: unknown, on = true, first = true) {
  const [wants, setFollow] = useKept(`follow:${name}`, first)
  const follow = on && wants
  useLayoutEffect(() => {
    if (follow && box.current) toEnd(box.current)
  }, [box, follow, news])
  useEffect(() => {
    const element = box.current
    if (!follow || !element) return
    const sizes = new ResizeObserver(() => toEnd(element))
    sizes.observe(element)
    return () => sizes.disconnect()
  }, [box, follow])
  const onScroll = () => {
    const element = box.current
    if (on && element) setFollow(element.scrollHeight - element.scrollTop - element.clientHeight < NEAR)
  }
  return { follow, setFollow, log: { onScroll, 'data-follows': follow ? '' : undefined } }
}
