// useOnScreen tells whether an element can be seen: shown in its pane (a panel whose tab is behind
// another is not), and the page's own tab in front. A panel that reads forge again and again for what it
// shows stops while nobody can see it. Where the browser cannot tell (no IntersectionObserver), it is.
import { useEffect, useState, type RefObject } from 'react'

export function useOnScreen(ref: RefObject<Element | null>): boolean {
  const [seen, setSeen] = useState(true)
  useEffect(() => {
    const element = ref.current
    if (!element || typeof IntersectionObserver === 'undefined') return
    let intersecting = true
    const tell = () => setSeen(intersecting && document.visibilityState !== 'hidden')
    const sight = new IntersectionObserver((entries) => {
      intersecting = entries.some((entry) => entry.isIntersecting)
      tell()
    })
    sight.observe(element)
    document.addEventListener('visibilitychange', tell)
    return () => {
      sight.disconnect()
      document.removeEventListener('visibilitychange', tell)
    }
  }, [ref])
  return seen
}
