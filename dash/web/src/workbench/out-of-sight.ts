// The keys go where the person is. A browser lets an extension's page take them by itself for some seconds after a press
// in it, also when its panel is behind another tab by then, or the page was left (last-moment.ts): whatever is typed
// elsewhere would go into it, and count as a press there. The kit holds its page back from that. This is for a page
// that takes them in a way the kit does not see, and for one that wants them by all means.
import { backInto } from '@/lib/frame-focus'

const COUNTS = 5_000 // ms that a press, or a key, lets a page take the focus
const LOOKS = 100 // ms: from one frame to another the focus goes without a word to the app's page
const TOO_OFTEN = 4 // times: no accident any more

// staysOut looks after the keys from the moment that a frame goes out of sight: they go back to what had them. often is
// called when its page does not stop taking them. It answers what ends that, for when the frame is in sight again.
export function staysOut(frame: HTMLIFrameElement, often: () => void): () => void {
  const doc = frame.ownerDocument
  if (doc.activeElement === frame) frame.blur()
  let had = doc.activeElement
  let until = performance.now() + COUNTS
  let times = 0
  const clock = setInterval(() => {
    const now = performance.now()
    if (doc.activeElement !== frame) had = doc.activeElement
    else {
      until = now + COUNTS // the keys that it got meanwhile
      if (++times === TOO_OFTEN) often()
      frame.blur()
      if (had instanceof HTMLIFrameElement) backInto(had)
      else if (had instanceof HTMLElement && had !== doc.body) had.focus({ preventScroll: true })
    }
    if (now > until) clearInterval(clock)
  }, LOOKS)
  return () => clearInterval(clock)
}
