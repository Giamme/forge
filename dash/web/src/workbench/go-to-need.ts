// goToNeed shows what waits for the person where they deal with it, in Home's "Needs you", with the keys in place: in the
// answer of a task, on its first choice, or on the key that goes on with a run that stopped. The words come with the run,
// which is read first; the keys go there once they are drawn, unless the person did something else meanwhile.
import type { WorkbenchStore } from './store'

const WAIT = 4000 // ms

let last: (() => void) | null = null // stops the wait before

// placeIn is what has the keys in the item of a task, or of a run that stopped: null while it is still being read.
function placeIn(item: Element | null, task?: string): HTMLElement | null {
  if (!item || item.getAttribute('aria-busy') === 'true') return null
  return task
    ? item.querySelector<HTMLElement>('input, textarea, [role="group"] button')
    : (item.querySelector<HTMLElement>('[data-slot="act-keys"] button:enabled') ?? item.querySelector('a'))
}

export function goToNeed(store: Pick<WorkbenchStore, 'go' | 'openRun' | 'selection'>, run: string, task?: string) {
  last?.()
  store.go('#/home')
  if (task) store.selection.pickTask(task, run)
  else store.selection.pickRun(run)
  const until = Date.now() + WAIT
  let timer = 0
  const stop = () => {
    clearTimeout(timer)
    for (const type of ['keydown', 'pointerdown'] as const) window.removeEventListener(type, stop, true)
    last = null
  }
  const look = () => {
    const item = document.querySelector(task ? `[data-needs="${CSS.escape(`${run}:${task}`)}"]` : `[data-stopped="${CSS.escape(run)}"]`)
    const place = placeIn(item, task)
    if (place) {
      item!.scrollIntoView({ block: 'nearest' })
      place.focus({ preventScroll: true })
    }
    // Home lists the last runs that stopped: an older one is dealt with on its own page.
    const older = !task && !item && !!document.querySelector('[data-stopped]')
    if (older) store.openRun(run)
    if (place || older || Date.now() > until) return stop()
    timer = window.setTimeout(look, 50)
  }
  timer = window.setTimeout(() => {
    for (const type of ['keydown', 'pointerdown'] as const) window.addEventListener(type, stop, true)
    look()
  })
  last = stop
}
