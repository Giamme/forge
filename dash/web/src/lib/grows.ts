// A box for words is as high as its words, up to its max-height. The boxes of the extensions' pages are measured in the same
// way, so that stands in their kit. The app measures its own in every browser alike.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'
// @ts-expect-error -- plain JavaScript, served to extension pages as it is
import { grow as measure } from '../../../internal/extensions/kit/grows.js'

const grow = measure as (box: HTMLTextAreaElement) => void

// useGrows is the box that grows with text, which is what stands in it.
export function useGrows(text: string): RefObject<HTMLTextAreaElement | null> {
  const box = useRef<HTMLTextAreaElement>(null)
  useLayoutEffect(() => {
    if (box.current) grow(box.current)
  }, [text])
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
  }, [])
  return box
}
