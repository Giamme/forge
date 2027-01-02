// A box for words is as high as its words, up to its max-height. The boxes of the extensions' pages are measured in the same
// way, so that stands in their kit. The app measures its own in every browser alike.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
// @ts-expect-error -- plain JavaScript, served to extension pages as it is
import { grow as measure } from '../../../internal/extensions/kit/grows.js'

const grow = measure as (box: HTMLTextAreaElement) => void

type Box = RefObject<HTMLTextAreaElement | null>

// useGrows is the box that grows with text, which is what stands in it: one of its own, or the given one.
export function useGrows(text: string, given?: Box): Box {
  const own = useRef<HTMLTextAreaElement>(null)
  const box = given ?? own
  useLayoutEffect(() => {
    if (box.current) grow(box.current)
  }, [box, text])
  // Its width comes when its tab is first shown, and changes with the panel: the text wraps anew.
  useEffect(() => {
    const element = box.current
    if (!element) return
    let width = element.clientWidth
    const observer = new ResizeObserver(() => {
      if (element.clientWidth === width) return
      width = element.clientWidth
      grow(element)
    })
    observer.observe(element)
    return () => observer.disconnect()
  }, [box])
  return box
}
