// A column without a scroll bar fades out at the end where it goes on (`fades-on` in index.css). How far it does, each way,
// is written onto the column here as it scrolls and as its size changes: the last pixels before an end take the fade away.
//
// CSS can do this by itself, by an animation whose timeline is the scroll. WebKit on Linux, whose page is Forge's window there,
// then drew the whole window some 60 times a second for as long as it was open, on every page, though nothing moved.

/** What a fade takes of the column at the most, in the page's own pixels. */
export const FADE = 28

/** fades is the ref of what the column holds, which is one element in it. */
export const fades = (held: HTMLElement | null) => {
  const column = held?.parentElement
  if (!held || !column) return
  let said = ''
  const settle = () => {
    const above = Math.min(FADE, Math.max(0, Math.round(column.scrollTop)))
    const below = Math.min(FADE, Math.max(0, Math.round(column.scrollHeight - column.clientHeight - column.scrollTop)))
    const now = `${above} ${below}`
    if (now === said) return
    said = now
    column.style.setProperty('--fade-head', `${above}px`)
    column.style.setProperty('--fade-foot', `${below}px`)
    column.toggleAttribute('data-goes-past', above + below > 0)
  }
  column.addEventListener('scroll', settle, { passive: true })
  const sizes = new ResizeObserver(settle) // says so at once, when the page has been laid out
  sizes.observe(column)
  sizes.observe(held)
  return () => {
    column.removeEventListener('scroll', settle)
    sizes.disconnect()
  }
}
