// The process that draws a page can end by itself: an extension took all the memory there was, or the computer wanted it
// back while it slept. The browser, or the app's own window, then loads the page again, with what was open in it. If that
// was the cause it ends again, and so on, with nobody able to press anything. So a page that goes says so here, and the
// next one in the same window knows from it how the last one went. After two in a row it does not open the app again, but
// says what happened (workbench/AppStopped.tsx).
import { inDesktop } from './desktop'

const KEY = 'forge-dash-page'

// IN_A_ROW is how long after a page ended by itself another that does so counts as the second of the two.
const IN_A_ROW = 120_000

interface Kept {
  here: boolean // a page is there, and has not said that it goes
  ended: number[] // when those before it ended by themselves, one soon after the other
}

function read(): Kept {
  try {
    const { here, ended } = JSON.parse(sessionStorage.getItem(KEY) ?? '') as Partial<Kept>
    return { here: here === true, ended: Array.isArray(ended) ? ended.filter((at) => typeof at === 'number') : [] }
  } catch {
    return { here: false, ended: [] } // the first page of this window, or one that may keep nothing
  }
}

function write(kept: Kept) {
  try {
    sessionStorage.setItem(KEY, JSON.stringify(kept))
  } catch {
    // The next page will not know then.
  }
}

// loadedAgain says whether this page is in the place of the one before it. A window that opens from another has a copy of
// what that one keeps here, and its page is the first in it. The app's own window has one page after the other, and on
// Windows loads the next by its address.
const loadedAgain = () => inDesktop() || performance.getEntriesByType('navigation').some((entry) => (entry as PerformanceNavigationTiming).type === 'reload')

// pagesEnded says how many pages before this one ended by themselves, one soon after the other, and has this one say when
// it goes. It is asked once, as the page starts.
export function pagesEnded(now = Date.now()): number {
  const before = read()
  const ended = before.here && loadedAgain() ? [...before.ended.filter((at) => now - at < IN_A_ROW), now] : []
  write({ here: true, ended })
  window.addEventListener('pagehide', () => write({ here: false, ended: [] }))
  window.addEventListener('pageshow', (event) => {
    if (event.persisted) write({ here: true, ended: [] }) // it is back as it was: the browser had kept it
  })
  return ended.length
}
