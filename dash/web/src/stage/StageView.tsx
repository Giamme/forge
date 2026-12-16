// forge-ui's 3D stage in a panel. StageView gives the stage a host of its own inside the panel once the
// panel is on screen, shows the run in it and keeps it in step as the run changes, and releases it,
// WebGL context and all, when the panel unmounts. The app's selection is a run and a task: a pick on a task picks it, a pick on an attempt
// picks its task, and a pick on the finish line picks no task, while the stage keeps showing what was
// picked on it.
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { RunDetail } from '@/lib/forge'
import { createStage, pageTheme, releaseStage, taskOf, type Stage, type StageMode, type StageSelection } from './load'
import './stage.css'

export interface StageViewProps {
  run: RunDetail
  mode: StageMode
  // the selected task, or null
  task: string | null
  onPickTask: (task: string | null) => void
  // the stage's own key for the mode (E)
  onMode: (mode: StageMode) => void
  // the stage could not start: why
  onFail: (reason: string) => void
}

export function StageView({ run, mode, task, onPickTask, onMode, onFail }: StageViewProps) {
  const box = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<Stage | null>(null)
  // what was picked on the stage itself, while the app's selection still holds its task
  const [own, setOwn] = useState<StageSelection | null>(null)

  const picked = useEffectEvent((selection: StageSelection | null) => {
    setOwn(selection)
    onPickTask(taskOf(selection))
  })
  const switched = useEffectEvent((next: StageMode) => onMode(next))
  const failed = useEffectEvent((reason: string) => onFail(reason))

  useEffect(() => {
    const panel = box.current
    if (!panel) return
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
      createStage(mine, { onSelect: (selection) => picked(selection), onMode: (next) => switched(next) }).then(
        (started) => {
          if (gone) {
            releaseStage(started, mine)
            return
          }
          made = started
          setStage(started)
        },
        (error: unknown) => {
          if (!gone) failed(error instanceof Error ? error.message : String(error))
        },
      )
    }
    // The stage reads its size and its colours from the page when it starts, and its colours again
    // when the theme changes; a panel that is not on screen (a tab behind another) has neither. So the
    // stage starts once its panel is on screen, and reads its colours again when the panel comes back
    // after the theme changed.
    const watch = new ResizeObserver(() => {
      if (!panel.isConnected || !panel.clientWidth || !panel.clientHeight) return
      const now = pageTheme()
      if (!host) start()
      else if (now !== theme) window.dispatchEvent(new Event('forge-theme'))
      theme = now
    })
    watch.observe(panel)
    return () => {
      gone = true
      watch.disconnect()
      stopKeys()
      if (made && host) releaseStage(made, host)
      host?.remove()
      setStage(null)
    }
  }, [])

  // the mode first, so a change of mode is the stage's own move from one view to the other
  useEffect(() => {
    stage?.setMode(mode)
  }, [stage, mode])

  useEffect(() => {
    if (!stage) return
    const selection = own && taskOf(own) === task ? own : task ? { kind: 'task', id: task } : null
    stage.showRun(run, { mode, sel: selection })
  }, [stage, run, mode, own, task])

  return <div ref={box} data-slot="stage" className="absolute inset-0" />
}

// The keys forge-ui's stage takes (stagectl.js): it listens on the whole page while the stage is on
// screen, as forge-ui's page has one stage and no panels. In the workbench a panel's keys work while it
// has the focus, so outside the stage its keys are marked as handled, which stops the stage
// and changes nothing else (outside a text field these keys do nothing). The sheet of keys (?) lists
// forge-ui's page, not the app, so it never opens: stage.css hides its button.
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
