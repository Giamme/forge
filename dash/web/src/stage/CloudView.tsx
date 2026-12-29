// forge-ui's run cloud in a panel (E4, #320): every run in 3D, by project, run by forge-ui's own stage
// (cloud3d.js on scene3d.js's engine, unchanged), in a host of its own as the Run map's stage has. The
// panel says which runs, the layout, the shape, the picked run and the project in focus; picks, moves
// and the cloud's own keys (L for the layout, B for the shape) come back through its callbacks.
//
// Where the user drags runs, cloud3d.js keeps in the browser's storage under POSITIONS. The app's origin
// can change (another port when the usual one is taken), so the panel also keeps them in the app's
// settings: they go into the storage before the cloud first reads it, and back after each change.
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import type { RunSummary } from '@/lib/forge'
import { notIn, RUN_STATES, runState, type RunState } from '@/lib/status'
import { lower } from '@/lib/words'
import { hostStage } from './host'
import type { Cloud, CloudInsets, CloudLayout, CloudShape, Stage } from './load'
import './stage.css'

export const POSITIONS = 'forge-ui-cloud-layout-v1' // cloud3d.js STORE_KEY

// A run is in the cloud what it is in every list beside it. Its colour is that of a task that stands so.
const TASK_LIKE: Record<RunState, string> = {
  running: 'RUNNING',
  'needs-you': 'NEEDS_INPUT',
  planned: 'WAITING',
  finished: 'MERGED',
  failed: 'FAIL',
  stopped: 'INTERRUPTED',
}
const standing = (run: unknown): [string, string] => {
  const out = notIn(run as RunSummary)
  if (out) return [TASK_LIKE[out.lamp === 'red' ? 'failed' : 'stopped'], lower(out.word)]
  const state = runState(run as RunSummary)
  return [TASK_LIKE[state], RUN_STATES[state].word.toLowerCase()]
}

export interface CloudViewProps {
  runs: unknown[] // the RunSummary of each run to show
  layout: CloudLayout
  shape: CloudShape
  sel: string | null // the picked run
  focus: string | null // the project in focus
  inset: CloudInsets[] | null
  positions: unknown // the positions kept in the settings, put in the storage before the cloud starts
  onReady: (cloud: Cloud | null) => void
  onSelect: (key: string | null) => void
  onFocus: (project: string | null) => void
  onOpen: (key: string) => void
  onMoved: () => void
  onLayout: (layout: CloudLayout) => void
  onShape: (shape: CloudShape) => void
  onFail: (reason: string) => void
}

export function CloudView(props: CloudViewProps) {
  const { runs, layout, shape, sel, focus, inset } = props
  const box = useRef<HTMLDivElement>(null)
  const [stage, setStage] = useState<Stage | null>(null)
  const call = useEffectEvent(<K extends keyof CloudViewProps>(name: K, ...args: unknown[]) => (props[name] as (...a: unknown[]) => void)(...args))
  const seed = useEffectEvent(() => {
    if (props.positions && typeof props.positions === 'object') {
      try {
        localStorage.setItem(POSITIONS, JSON.stringify(props.positions))
      } catch {
        // storage full or off: the positions last this session
      }
    }
  })

  useEffect(() => {
    const panel = box.current
    if (!panel) return
    const release = hostStage(
      panel,
      {
        cloud: {
          standing,
          onSelect: (key) => call('onSelect', key),
          onFocus: (project) => call('onFocus', project),
          onOpenRun: (key) => call('onOpen', key),
          onMoved: () => call('onMoved'),
          onLayout: (next) => call('onLayout', next),
          onShape: (next) => call('onShape', next),
        },
      },
      { started: (made) => setStage(made), failed: (reason) => call('onFail', reason), starting: () => seed() },
    )
    return () => {
      release()
      setStage(null)
      call('onReady', null)
    }
  }, [])

  // The first showing lays the cloud out and frames it; after that each change goes to the cloud
  // itself, as forge-ui's page does, so the camera stays where the user left it. (Effects run in order:
  // the cloud is there for the ones after the first.)
  const shown = useRef<Stage | null>(null)
  useEffect(() => {
    if (!stage) return
    const cloud = stage.cloud
    if (shown.current !== stage || !cloud) {
      stage.showCloud(runs, { layout, shape, sel, focus, inset })
      if (sel) stage.cloud?.focusRun(sel)
      shown.current = stage
      call('onReady', stage.cloud)
      return
    }
    cloud.update(runs)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the layout, the shape, the pick, the focus and the insets go to the cloud below
  }, [stage, runs])
  useEffect(() => {
    const cloud = stage?.cloud
    if (cloud && cloud.layout !== layout) cloud.setLayout(layout)
  }, [stage, layout])
  useEffect(() => {
    const cloud = stage?.cloud
    if (cloud && cloud.shape !== shape) cloud.setShape(shape)
  }, [stage, shape])
  useEffect(() => {
    stage?.cloud?.select(sel)
  }, [stage, sel])
  useEffect(() => {
    const cloud = stage?.cloud
    if (cloud && cloud.focus !== focus) cloud.focusProject(focus)
  }, [stage, focus])
  useEffect(() => {
    stage?.cloud?.setInsets(inset)
  }, [stage, inset])

  return <div ref={box} data-slot="cloud" className="absolute inset-0" />
}
