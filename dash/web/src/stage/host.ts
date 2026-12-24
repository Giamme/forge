// A panel's host for forge-ui's 3D stage, shared by the Run map (StageView) and the run cloud (CloudView):
// the stage gets a host of its own inside the panel once the panel is on screen, is told when the theme
// changed while the panel was off screen, keeps its keys in the panel, and is released, WebGL context and
// all, when the panel goes, also when it arrives after that.
import { step } from '@/probe'
import { createStage, pageTheme, releaseStage, type Stage, type StageCallbacks } from './load'

export interface HostEvents {
  started: (stage: Stage) => void
  failed: (reason: string) => void
  // just before the stage starts: the panel's last word on what the stage reads as it starts
  starting?: () => void
}

// hostStage starts the stage in panel with callbacks, and returns what releases it.
export function hostStage(panel: HTMLElement, callbacks: StageCallbacks, on: HostEvents): () => void {
  let host: HTMLDivElement | null = null
  let made: Stage | null = null
  let gone = false
  let stopKeys = () => {}
  let theme = ''
  const start = () => {
    // a host of the stage's own: it fills it with its canvas and overlays and listens on it
    const mine = document.createElement('div')
    mine.className = 'forge-stage'
    panel.append(mine)
    host = mine
    // added before the stage adds its own listener, so it runs first
    stopKeys = keepKeysIn(panel)
    on.starting?.()
    createStage(mine, callbacks).then(
      (started) => {
        step(gone ? 'started, gone' : 'started')
        if (gone) {
          releaseStage(started, mine)
          return
        }
        made = started
        on.started(started)
      },
      (error: unknown) => {
        step('failed ' + String(error))
        if (!gone) on.failed(error instanceof Error ? error.message : String(error))
      },
    )
  }
  // The stage reads its size and its colours from the page when it starts, and its colours again when
  // the theme changes; a panel that is not on screen (a tab behind another) has neither. So the stage
  // starts once its panel is on screen, and reads its colours again when the panel comes back after the
  // theme changed.
  step('watch')
  const watch = new ResizeObserver(() => {
    step(`size ${panel.isConnected} ${panel.clientWidth}x${panel.clientHeight}`)
    if (!panel.isConnected || !panel.clientWidth || !panel.clientHeight) return
    const now = pageTheme()
    if (!host) start()
    else if (now !== theme) window.dispatchEvent(new Event('forge-theme'))
    theme = now
  })
  watch.observe(panel)
  return () => {
    step('released')
    gone = true
    watch.disconnect()
    stopKeys()
    if (made && host) releaseStage(made, host)
    host?.remove()
  }
}

// The keys forge-ui's stage takes (stagectl.js): it listens on the whole page while the stage is on
// screen, as forge-ui's page has one stage and no panels. In the workbench a panel's keys work while it
// has the focus, so outside the stage its keys are marked as handled, which stops the stage and changes
// nothing else (outside a text field these keys do nothing). The sheet of keys (?) lists forge-ui's page,
// not the app, so it never opens: stage.css hides its button. The keys the stage's canvas takes (the
// cloud's arrows, [ and ], Enter) reach it only while the canvas has the focus.
const STAGE_KEYS = new Set(['f', 'F', '+', '=', '-', '_', 'v', 'V', '0', 'l', 'L', 'i', 'I'])

function typing(target: EventTarget | null) {
  return target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
}

function keepKeysIn(panel: HTMLElement) {
  const guard = (event: KeyboardEvent) => {
    if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey || typing(event.target)) return
    const sheet = event.key === '?'
    if (!sheet && !STAGE_KEYS.has(event.key)) return
    if (!sheet && event.target instanceof Node && panel.contains(event.target)) return
    event.preventDefault()
  }
  document.addEventListener('keydown', guard)
  return () => document.removeEventListener('keydown', guard)
}
