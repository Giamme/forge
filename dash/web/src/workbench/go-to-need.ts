// goToNeed shows a task that waits for the person where they answer it, in Home's "Needs you", with the keys in its
// answer or on its first choice. Its words come with its run, which is read first; the keys go there once they are
// drawn, unless the person did something else meanwhile.
import type { WorkbenchStore } from './store'

const WAIT = 4000 // ms

let last: (() => void) | null = null // stops the wait before

export function goToNeed(store: Pick<WorkbenchStore, 'go' | 'selection'>, run: string, task?: string) {
  last?.()
  store.go('#/home')
  if (!task) return store.selection.pickRun(run)
  store.selection.pickTask(task, run)
  const until = Date.now() + WAIT
  let timer = 0
  const stop = () => {
    clearTimeout(timer)
    for (const type of ['keydown', 'pointerdown'] as const) window.removeEventListener(type, stop, true)
    last = null
  }
  const look = () => {
    const item = document.querySelector(`[data-needs="${CSS.escape(`${run}:${task}`)}"]`)
    const field = item?.querySelector<HTMLElement>('input, textarea, [role="group"] button')
    if (field) {
      item!.scrollIntoView({ block: 'nearest' })
      field.focus({ preventScroll: true })
    }
    if (field || Date.now() > until) return stop()
    timer = window.setTimeout(look, 50)
  }
  timer = window.setTimeout(() => {
    for (const type of ['keydown', 'pointerdown'] as const) window.addEventListener(type, stop, true)
    look()
  })
  last = stop
}
