// What waits for the person, shown where they deal with it, with the keys in place: in the answer of a task, on its first
// choice, on the key that goes on with a run that stopped, or on Approve and run. A task and a run are dealt with on the
// run's own page or, from anywhere else, in Home's "Needs you", which opens for it; a plan on its page. The words come with the run, which is
// read first; the keys go there once they are drawn, unless the person did something else meanwhile.
import type { WorkbenchStore } from './store'

const WAIT = 4000 // ms

let last: (() => void) | null = null // stops the wait before

// needAt is what waits as the page that shows has it (data-needs): null where it does not.
export function needAt(run: string, task?: string): Element | null {
  const items = document.querySelectorAll(`[data-needs="${CSS.escape(task ? `${run}:${task}` : run)}"]`)
  return [...items].find((item) => item.checkVisibility?.() ?? true) ?? null
}

const goesOn = (item: Element | null) => item?.querySelector<HTMLElement>('[data-goes-on]:enabled') ?? null

// placeIn is what has the keys there: null while it is still being read. A run with no key to press leads to its page.
function placeIn(item: Element | null, task?: string): HTMLElement | null {
  if (!item || item.getAttribute('aria-busy') === 'true') return null
  return task ? item.querySelector('input, textarea, [role="group"] button') : (goesOn(item) ?? item.querySelector('a'))
}

// giveOnce looks for a place until it is there, and gives it the keys. The border of the active panel goes out then, unless
// they are in it (dock.css).
function giveOnce(find: () => HTMLElement | null) {
  last?.()
  const until = Date.now() + WAIT
  let timer = 0
  const stop = () => {
    clearTimeout(timer)
    for (const type of ['keydown', 'pointerdown'] as const) window.removeEventListener(type, stop, true)
    last = null
  }
  const look = () => {
    const place = find()
    if (place) {
      place.closest('[data-needs]')!.scrollIntoView({ block: 'nearest' })
      place.focus({ preventScroll: true })
      document.documentElement.dataset.keyboard &&= 'tab'
    }
    if (place || Date.now() > until) return stop()
    timer = window.setTimeout(look, 50)
  }
  timer = window.setTimeout(() => {
    for (const type of ['keydown', 'pointerdown'] as const) window.addEventListener(type, stop, true)
    look()
  })
  last = stop
}

export function goToNeed(store: Pick<WorkbenchStore, 'openOnHome' | 'openRun' | 'selection'>, run: string, task?: string) {
  let onHome = !needAt(run, task)
  if (onHome) store.openOnHome('needs')
  if (task) store.selection.pickTask(task, run)
  else store.selection.pickRun(run)
  giveOnce(() => {
    const item = needAt(run, task)
    // Home lists the last runs that stopped: an older one is dealt with on its own page.
    if (onHome && !task && !item && document.querySelector('[data-slot="needs-you"] [data-needs]')) {
      onHome = false
      store.openRun(run)
    }
    return placeIn(item, task)
  })
}

export function goToPlan(store: Pick<WorkbenchStore, 'openPlan'>, plan: string) {
  store.openPlan(plan)
  giveOnce(() => goesOn(needAt(plan)))
}
