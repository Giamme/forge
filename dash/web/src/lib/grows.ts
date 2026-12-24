// A box for words is as high as its words: it grows while somebody writes, up to its max-height, and scrolls from there on.
// CSS has a word for that (field-sizing), which not every browser knows. The WebKit of macOS 15 does not, and in Forge's own
// window a box stayed one line high there, however much was written in it. So the box is measured, everywhere alike.
import { useEffect, useLayoutEffect, useRef, type RefObject } from 'react'

const NO_ROOM = 24 // px: a box's own padding, which is all that a closed pane leaves of it

// grow gives the box the height of its text. A box in a tab behind another, or in a closed pane, has no width to measure at:
// it keeps the height of its rows until it is shown. While it is measured it has no scroll bar, which would take room from
// the words, and the room under it makes up for what it is lower: a list that is scrolled to its end would jump.
function grow(box: HTMLTextAreaElement) {
  const { style } = box
  Object.assign(style, { marginBottom: `${box.offsetHeight}px`, overflowY: 'hidden', height: 'auto' })
  if (box.clientWidth > NO_ROOM) style.height = `${box.scrollHeight + box.offsetHeight - box.clientHeight}px`
  Object.assign(style, { marginBottom: '', overflowY: '' })
}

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
