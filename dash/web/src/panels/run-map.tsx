// The Run map (board 5, centre): the selected run's plan, and its execution on the clock. In 3D it is
// forge-ui's own stage (#319), its files unchanged; in 2D the plan is drawn wave by wave, each task a block
// with its lamp and a line to what waits on it (run-plan.tsx), and the execution is a lane for each task
// (run-timeline.tsx). A task picked on the map is picked everywhere, and one picked anywhere shows on the
// map; Session opens what its dwarf says. Without WebGL, or when the stage cannot start, the panel draws the
// run flat and says why. View sets what the stage draws, as forge-ui's View menu does: its layers, how blocks
// are sized and coloured, and the marks over the plate; the flat map has the critical path among them.
// Replay plays the run again on any of the four, as forge-ui replays one.
import { useRef, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Slider } from '@/components/ui/slider'
import { Toggle } from '@/components/ui/toggle'
import { Tip } from '@/components/tooltip-button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { RunFindings } from '@/lib/files'
import { working } from '@/lib/forge'
import { useRead, useRun } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { useReplay, type Replay } from '@/lib/replay'
import {
  changed,
  COLOURS,
  DEFAULT_LAYERS,
  DEFAULT_OVERLAY,
  HEIGHTS,
  isLayers,
  isOverlay,
  isSpeed,
  LAYERS,
  LAYERS_KEY,
  MARKS,
  OVERLAY_KEY,
  runAt,
  SPEED_KEY,
  speedFor,
  SPEEDS,
  useRunModel,
  type RunModel,
  type Speed,
} from '@/lib/runmap'
import { countGroups, type Grouped } from '@/lib/tasknow'
import { hourOf, useNow } from '@/lib/time'
import { webglMissing, type Stage, type StageLayers, type StageMode, type StageOverlay } from '@/stage/load'
import { StageView } from '@/stage/StageView'
import { usePickToDraw } from '@/workbench/context'
import { RunPlan } from './run-plan'
import { RunTimeline } from './run-timeline'
import { SessionKey } from './session-key'

type Drawing = '3d' | '2d'

function isDrawing(value: unknown): value is Drawing {
  return value === '3d' || value === '2d'
}

function isMode(value: unknown): value is StageMode {
  return value === 'plan' || value === 'exec'
}

const isPickedSpeed = (value: unknown): value is Speed | null => value === null || isSpeed(value)

// sentence ends a reason with one full stop.
function sentence(reason: string) {
  const text = reason.trim().replace(/\.+$/, '')
  return text ? `${text}.` : 'The 3D map could not start.'
}

export default function RunMapPanel() {
  const [picked, selection] = usePickToDraw()
  const live = useRun(picked.run)
  const run = live.value
  const [drawing, setDrawing] = usePref<Drawing>('runmap.drawing', '3d', isDrawing)
  const [mode, setMode] = usePref<StageMode>('runmap.mode', 'plan', isMode)
  const [layers, setLayers] = usePref<StageLayers>(LAYERS_KEY, DEFAULT_LAYERS, isLayers)
  const [overlay, setOverlay] = usePref<StageOverlay>(OVERLAY_KEY, DEFAULT_OVERLAY, isOverlay)
  const [picks, setSpeed] = usePref<Speed | null>(SPEED_KEY, null, isPickedSpeed)
  // why the stage cannot draw here: no WebGL, or it failed to start
  const [broken, setBroken] = useState<string | null>(webglMissing)
  const model = useRunModel().module
  const stageRef = useRef<Stage | null>(null)
  const stage = drawing === '3d' && !broken
  // the bars of what runs now grow with the clock
  const now = useNow(run && working(run) && !stage ? 5000 : 60_000) / 1000
  const span = run && model ? model.timeRange(run, now) : null
  const speed = picks ?? speedFor(span ? span.end - span.start : 0)
  const replay = useReplay(run ?? null, model, speed, stageRef)
  // the marks over the blocks: every review's findings, read again when the run changes
  const [findings] = useRead(stage && run ? `/api/runs/${encodeURIComponent(run.key)}/findings` : null, RunFindings, run?.updated)
  if (!run) {
    return (
      <p className="m-0 px-3 py-3 text-body text-muted-foreground" aria-busy={live.loading}>
        {live.error ? `forge could not read this run: ${live.error}.` : 'Reading the run.'}
      </p>
    )
  }
  const shown = replay.at !== null && model ? runAt(model, run, replay.at) : run
  const critical = !stage && overlay.critical && model ? model.criticalPath(run, { now }).ids : undefined
  const flat = { now, task: picked.task, critical, onPickTask: (task: string) => selection.pickTask(task) }
  return (
    <div data-slot="run-map" className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-2 px-2.5 py-1.5">
        <ToggleGroup size="sm" aria-label="View" value={[mode]} onValueChange={(v) => isMode(v[0]) && setMode(v[0])}>
          <ToggleGroupItem value="plan" title="Its waves, and what waits on what">
            Plan
          </ToggleGroupItem>
          <ToggleGroupItem value="exec" title="What ran when, on the clock">
            Execution
          </ToggleGroupItem>
        </ToggleGroup>
        <ToggleGroup size="sm" aria-label="Drawing" value={[stage ? '3d' : '2d']} onValueChange={(v) => isDrawing(v[0]) && setDrawing(v[0])}>
          <ToggleGroupItem value="3d" disabled={!!broken}>
            3D
          </ToggleGroupItem>
          <ToggleGroupItem value="2d">2D</ToggleGroupItem>
        </ToggleGroup>
        {stage ? (
          <ViewMenu layers={layers} overlay={overlay} onLayers={setLayers} onOverlay={setOverlay} />
        ) : (
          <Toggle
            size="sm"
            variant="outline"
            pressed={overlay.critical}
            onPressedChange={(on) => setOverlay({ ...overlay, critical: on })}
            title="The chain of tasks that decided how long the run took"
          >
            Critical path
          </Toggle>
        )}
        <span className="flex-1" />
        <States tasks={shown.tasks} />
        <SessionKey task={run.tasks.some((t) => t.id === picked.task) ? picked.task : null} />
      </div>
      {model && replay.range && <ReplayBar replay={replay} model={model} speed={speed} onSpeed={setSpeed} />}
      {broken && drawing === '3d' && (
        <p role="status" className="m-0 border-t border-rule px-3.5 py-2 text-[13px] text-muted-foreground">
          No 3D map here: {sentence(broken)} The run is drawn flat.
        </p>
      )}
      <div className="relative min-h-0 flex-1 border-t border-rule bg-desk">
        {stage ? (
          <StageView
            run={run}
            mode={mode}
            task={picked.task}
            onPickTask={(task) => selection.pickTask(task)}
            onMode={setMode}
            onFail={setBroken}
            layers={layers}
            overlay={overlay}
            findings={findings.value ?? undefined}
            replay={replay.at}
            onStage={(made) => (stageRef.current = made)}
          />
        ) : mode === 'plan' ? (
          <RunPlan run={shown} {...flat} />
        ) : (
          <RunTimeline run={run} at={replay.at} range={replay.range} {...flat} />
        )}
      </div>
    </div>
  )
}

// States is how many tasks are in each state now, or at the moment a replay shows.
function States({ tasks }: { tasks: Grouped[] }) {
  return (
    <ul aria-label="Tasks by state" className="m-0 flex list-none flex-wrap items-center gap-x-3 gap-y-1 p-0 text-[12px] text-ink-2">
      {countGroups(tasks).map(({ id, word, lamp, n }) => (
        <li key={id} className="inline-flex items-center gap-1.5">
          <Lamp state={lamp} decorative />
          <span className="font-semibold tabular-nums text-ink-strong">{n}</span> {word.toLowerCase()}
        </li>
      ))}
    </ul>
  )
}

// ViewMenu: what the stage draws, as forge-ui's View menu sets it. The key counts what differs from
// forge-ui's own starting view.
export function ViewMenu({
  layers,
  overlay,
  onLayers,
  onOverlay,
}: {
  layers: StageLayers
  overlay: StageOverlay
  onLayers: (layers: StageLayers) => void
  onOverlay: (overlay: StageOverlay) => void
}) {
  const differs = changed(layers, overlay)
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={<Button variant="outline" size="sm" aria-label={differs ? `View: ${differs} changed` : 'View'} />}>
        View{differs > 0 && <span className="mono-meta text-muted-foreground">· {differs}</span>}
      </DropdownMenuTrigger>
      <DropdownMenuContent align="end" className="w-72">
        <DropdownMenuGroup>
          <DropdownMenuLabel>Marks</DropdownMenuLabel>
          {MARKS.map((mark) => (
            <DropdownMenuCheckboxItem
              key={mark.id}
              checked={overlay[mark.id]}
              onCheckedChange={(on) => onOverlay({ ...overlay, [mark.id]: on })}
              title={mark.hint}
            >
              {mark.label}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Height</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={overlay.height} onValueChange={(value) => onOverlay({ ...overlay, height: value as StageOverlay['height'] })}>
            {HEIGHTS.map((h) => (
              <DropdownMenuRadioItem key={h.value} value={h.value}>
                {h.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Colour</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={overlay.color} onValueChange={(value) => onOverlay({ ...overlay, color: value as StageOverlay['color'] })}>
            {COLOURS.map((c) => (
              <DropdownMenuRadioItem key={c.value} value={c.value}>
                {c.label}
              </DropdownMenuRadioItem>
            ))}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
        <DropdownMenuSeparator />
        <DropdownMenuGroup>
          <DropdownMenuLabel>Layers</DropdownMenuLabel>
          {LAYERS.map((layer) => (
            <DropdownMenuCheckboxItem
              key={layer.id}
              checked={layers[layer.id]}
              onCheckedChange={(on) => onLayers({ ...layers, [layer.id]: on })}
              title={layer.hint}
            >
              {layer.label}
            </DropdownMenuCheckboxItem>
          ))}
        </DropdownMenuGroup>
        {differs > 0 && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem
              onClick={() => {
                onLayers(DEFAULT_LAYERS)
                onOverlay(DEFAULT_OVERLAY)
              }}
            >
              Back to forge-ui's view
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// ReplayBar: the run played again, as forge-ui's replay bar plays it. Play starts it (from where it was
// paused, else from the start), the slider jumps to a moment, the speed key steps through the speeds
// (replay seconds per second), and Live goes back to the run as it is now.
function ReplayBar({ replay, model, speed, onSpeed }: { replay: Replay; model: RunModel; speed: Speed; onSpeed: (speed: Speed) => void }) {
  const range = replay.range!
  const span = Math.max(1, range.end - range.start)
  const share = replay.at === null ? 1 : Math.min(1, Math.max(0, (replay.at - range.start) / span))
  const at = replay.at === null ? null : `+${model.fmtDur(replay.at - range.start)} · ${hourOf(replay.at, true)}`
  const next = SPEEDS[(SPEEDS.indexOf(speed) + 1) % SPEEDS.length]
  return (
    <div data-slot="replay" className="flex items-center gap-2 border-t border-rule px-2.5 py-1">
      <Tip label={replay.playing ? 'Pause the replay' : 'Replay the run'}>
        <Button variant="ghost" size="icon-sm" onClick={replay.toggle} aria-label={replay.playing ? 'Pause the replay' : 'Replay the run'}>
          <Icon name={replay.playing ? 'pause' : 'play'} size={14} />
        </Button>
      </Tip>
      <Slider
        className="min-w-[120px] flex-1"
        aria-label="Replay time"
        min={0}
        max={1000}
        value={Math.round(share * 1000)}
        onValueChange={(value) => replay.scrub((Array.isArray(value) ? value[0] : value) / 1000)}
        aria-valuetext={at ?? 'live'}
      />
      {at && (
        <span data-slot="replay-at" className="mono-meta whitespace-nowrap text-muted-foreground">
          {at}
        </span>
      )}
      <Tip label={`Replay speed: ${speed} s a second. Click for ×${next}`}>
        <Button variant="ghost" size="sm" aria-label={`Replay speed ×${speed}`} className="tabular-nums" onClick={() => onSpeed(next)}>
          ×{speed}
        </Button>
      </Tip>
      <Button variant="ghost" size="sm" onClick={replay.live} disabled={replay.at === null} className="gap-1.5">
        {replay.at === null && <Lamp state="green" decorative />}
        Live
      </Button>
    </div>
  )
}
