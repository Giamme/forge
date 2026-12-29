// The keys that read on: Page Down and Page Up, the space bar, Home and End, and the arrows up and down.
//
// A browser scrolls with them what is around the thing that has the keys. In an app that is seldom what one reads: a part
// of the page scrolls, not the page, and after one went there the keys are on its name or on the page as a whole. Nothing
// moved then before one had pressed into that part. So here they go to the part that was pressed in last, else to the
// largest one that shows. A key that the page uses by itself stays its own: it says so with preventDefault(). The app's
// pages have this file too (web/src/lib/page-keys.ts).

const PAGE = 0.875 // of what shows: a few lines stay in sight, to go on from
const LINE = 40
const SHARE = 0.2 // of the page: a smaller part stands beside what one reads
const GOES = 400 // ms that a part takes to get there: who presses again meanwhile goes on from where it is to stop

// These do something of their own with them, or have nothing to read.
const THEIRS =
  'select, canvas, iframe, [contenteditable]:not([contenteditable="false"]), [role="application"], [role="grid"], [role="listbox"], [role="menu"], [role="slider"], [role="spinbutton"], [role="tree"], [role="treegrid"], input:is([type="range"], [type^="date"], [type="month"], [type="time"], [type="week"])'
// On these the space bar, Home, End and the arrows have no other meaning: a part of the page as a whole, and the tab that
// shows already.
const WHOLE = 'main, [role="alertdialog"], [role="dialog"], [role="region"], [role="tabpanel"], [role="tab"][aria-selected="true"], :not([role], a, button, input, textarea, summary)[tabindex="-1"]'

const goal = {
  PageUp: (part, from) => from - part.clientHeight * PAGE,
  PageDown: (part, from) => from + part.clientHeight * PAGE,
  ArrowUp: (_, from) => from - LINE,
  ArrowDown: (_, from) => from + LINE,
  Home: () => 0,
  End: (part) => part.scrollHeight,
}

// readOn has the keys read on in a window until what it returns is called. place(at) is the part of the page that they are
// for when at has them: a dialog that is open, a panel. rowsOf(part) is the table in a part that has nothing else, which one
// goes through row by row: it takes the keys. taken(event) is told of a key that scrolled.
export function readOn(win, { place, rowsOf = () => null, taken }) {
  const doc = win.document
  let pressed = null // where the pointer went down last
  let aim = null // where a part is on its way to

  const scrolls = (el) => {
    if (el.scrollHeight - el.clientHeight <= 1 || !el.clientHeight) return false
    const { overflowY, visibility } = win.getComputedStyle(el)
    return /auto|scroll/.test(overflowY) && visibility === 'visible'
  }
  const shown = (el) => {
    const { left, top, right, bottom } = el.getBoundingClientRect()
    return Math.max(0, Math.min(right, win.innerWidth) - Math.max(left, 0)) * Math.max(0, Math.min(bottom, win.innerHeight) - Math.max(top, 0))
  }
  // The page as a whole the browser scrolls, wherever the keys are.
  const wholeScrolls = () => {
    const page = doc.scrollingElement
    const [root, body] = [doc.documentElement, doc.body].map((el) => win.getComputedStyle(el).overflowY)
    return !!page && page.scrollHeight - page.clientHeight > 1 && !/hidden|clip/.test(root === 'visible' ? body : root)
  }
  const around = (from, within) => {
    for (let el = from; el && within.contains(el); el = el.parentElement) if (scrolls(el)) return el
    return null
  }
  const largest = (within) => {
    let [found, most] = [null, shown(within) * SHARE]
    for (const el of [within, ...within.querySelectorAll('*')]) {
      const rows = rowsOf(el)
      if (!rows && el.scrollHeight - el.clientHeight <= 1) continue
      const size = shown(el)
      if (size > most && (rows || scrolls(el))) [found, most] = [el, size]
    }
    return found
  }
  // A table takes the keys, and with them the one that was pressed.
  const goInto = (table, { key, code }) => {
    table.focus({ preventScroll: true })
    table.dispatchEvent(new win.KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }))
  }
  const isStill = () => win.matchMedia('(prefers-reduced-motion: reduce)').matches || parseFloat(win.getComputedStyle(doc.documentElement).getPropertyValue('--fd-motion-base')) === 0

  const read = (event) => {
    if (event.defaultPrevented || event.isComposing || event.ctrlKey || event.altKey || event.metaKey) return
    const space = event.key === ' '
    const key = space ? (event.shiftKey ? 'PageUp' : 'PageDown') : event.key
    if (!Object.hasOwn(goal, key) || (event.shiftKey && !space)) return
    const at = doc.activeElement ?? doc.body
    if (at.closest(THEIRS)) return
    if (at !== doc.body && !event.key.startsWith('Page') && !at.matches(WHOLE)) return

    const within = place(at)
    const near = around(at.contains(pressed) ? pressed : at, within)
    // What is around the thing that has the keys the browser scrolls by itself.
    if ((near && at !== doc.body && near.contains(at)) || (!near && wholeScrolls())) return
    const part = near ?? largest(within)
    if (!part) return
    event.preventDefault()
    const table = space ? null : rowsOf(part)
    if (table) return goInto(table, event)
    taken?.(event)

    const now = win.performance.now()
    const end = part.scrollHeight - part.clientHeight
    const top = Math.min(end, Math.max(0, goal[key](part, aim?.part === part && now < aim.until ? aim.top : part.scrollTop)))
    const glides = !event.repeat && key !== 'Home' && key !== 'End' && !isStill()
    aim = glides ? { part, top, until: now + GOES } : null
    part.scrollTo({ top, behavior: glides ? 'smooth' : 'instant' })
  }

  // The last to hear of a key, also after what the page began to listen with later.
  const last = () => {
    win.removeEventListener('keydown', read)
    win.addEventListener('keydown', read)
  }
  const press = ({ target }) => (pressed = target)
  win.addEventListener('keydown', last, true)
  win.addEventListener('pointerdown', press, true)
  return () => {
    win.removeEventListener('keydown', last, true)
    win.removeEventListener('pointerdown', press, true)
    win.removeEventListener('keydown', read)
  }
}
