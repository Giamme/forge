// forge-ui's 3D stage in a panel. StageView gives the stage a host of its own inside the panel once the
// panel is on screen, shows the run in it and keeps it in step as the run changes, and releases it,
// WebGL context and all, when the panel unmounts. The app's selection is a run and a task: a pick on a task picks it, a pick on an attempt
// picks its task, and a pick on the finish line picks no task, while the stage keeps showing what was
// picked on it. What it draws (layers, marks, how blocks are sized and coloured), the run's findings
// as marks over their blocks, and the replay's time are the panel's, handed on as they change.
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { RunDetail } from '@/lib/forge'
import { between } from '@/lib/time'
import { hostStage } from './host'
import { taskOf, type Stage, type StageLayers, type StageMode, type StageOverlay, type StageSelection } from './load'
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
  layers?: StageLayers
  overlay?: StageOverlay
  // every review's findings of the run (GET /api/runs/<key>/findings), once read
  findings?: unknown
  // the replay's time (seconds since the epoch), or null for the run as it is now
  replay?: number | null
  // the stage once it has started, and null when it goes: a replay that plays moves it every frame
  onStage?: (stage: Stage | null) => void
}

export function StageView({ run, mode, task, onPickTask, onMode, onFail, layers, overlay, findings, replay = null, onStage }: StageViewProps) {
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
  const handed = useEffectEvent((made: Stage | null) => onStage?.(made))

  useEffect(() => {
    const panel = box.current
    if (!panel) return
    const release = hostStage(
      panel,
      { alone: true, between, onSelect: (selection) => picked(selection), onMode: (next) => switched(next) },
      { started: (made) => setStage(made), failed: (reason) => failed(reason) },
    )
    return () => {
      release()
      setStage(null)
    }
  }, [])

  useEffect(() => {
    if (!stage) return
    handed(stage)
    return () => handed(null)
  }, [stage])

  // what it draws before what it shows, so a run is built once, as it is to be seen
  useEffect(() => {
    if (stage && layers) stage.setLayers(layers)
  }, [stage, layers])

  useEffect(() => {
    if (stage && overlay) stage.setOverlay(overlay)
  }, [stage, overlay])

  // the mode first, so a change of mode is the stage's own move from one view to the other
  useEffect(() => {
    stage?.setMode(mode)
  }, [stage, mode])

  useEffect(() => {
    if (!stage) return
    const selection = own && taskOf(own) === task ? own : task ? { kind: 'task', id: task } : null
    stage.showRun(run, { mode, sel: selection })
  }, [stage, run, mode, own, task])

  useEffect(() => {
    if (stage && findings !== undefined) stage.setFindings(findings)
  }, [stage, findings])

  useEffect(() => {
    stage?.setReplay(replay)
  }, [stage, replay])

  return <div ref={box} data-slot="stage" className="absolute inset-0" />
}
