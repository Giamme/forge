// The run cloud (E4, #320): every run floating in 3D, grouped by project, in one of forge-ui's five
// layouts (helix, sphere, galaxy, timeline, constellation), each run a block or an orb: forge-ui's own
// cloud, run by its stage unchanged, as the Run map runs it. A tab beside Every run: the runs it shows
// are the ones Every run's filters keep (the Filters panel; one filter for both, kept per layout). A
// click picks a run, as in Every run, and its card shows here; a double click, Enter, or Open opens it
// in the Run layout. Runs can be dragged anywhere: where each is dropped is kept per layout, in the app's
// settings, and the View menu puts them back, or saves and loads them as a file. Without WebGL the
// panel says so and points to Every run, which shows the same runs flat.
import { useEffect, useMemo, useRef, useState, type ChangeEvent, type Ref } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Reading, Say } from '@/components/say'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { CLOUD_LAYOUTS, CLOUD_SHAPES, isCloudLayout, isCloudShape, isPositions, movedCount, trimPositions, type CloudLayout, type CloudShape, type Positions } from '@/lib/cloud'
import { repoName, repoOf, type RunSummary } from '@/lib/forge'
import { useRuns } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { filtering, matches } from '@/lib/runfilter'
import { runTitle } from '@/lib/runview'
import { saveText } from '@/lib/save'
import { RUN_STATES, runState } from '@/lib/status'
import { ago, useNow } from '@/lib/time'
import { CloudView, POSITIONS } from '@/stage/CloudView'
import { webglMissing, type Cloud } from '@/stage/load'
import { AreaEmpty } from '@/workbench/AreaEmpty'
import { useSelection, useWorkbench } from '@/workbench/context'
import { Bar, Choices } from './library-parts'
import { RunModels } from './run-facts'
import { useRunFilter } from './use-run-filter'

const CARD = 300 // px: the run card's width, kept clear when the cloud frames its runs

function readPositions(): Positions | null {
  try {
    return trimPositions(JSON.parse(localStorage.getItem(POSITIONS) ?? 'null'))
  } catch {
    return null
  }
}

export default function RunCloudPanel() {
  const runs = useRuns()
  const [picked, selection] = useSelection()
  const workbench = useWorkbench()
  const [filter] = useRunFilter()
  const now = useNow(60_000)
  const [layout, setLayout] = usePref<CloudLayout>('cloud.layout', 'helix', isCloudLayout)
  const [shape, setShape] = usePref<CloudShape>('cloud.shape', 'blocks', isCloudShape)
  const [positions, setPositions] = usePref<Positions | null>('cloud.positions', null, isPositions)
  const [focus, setFocus] = useState<string | null>(null)
  const [closed, setClosed] = useState<string | null>(null) // the run whose card the user closed
  const [cloud, setCloud] = useState<Cloud | null>(null)
  const [broken, setBroken] = useState<string | null>(webglMissing)
  const [said, setSaid] = useState<{ text: string; undo?: () => void } | null>(null)
  const file = useRef<HTMLInputElement>(null)

  const all = runs.value?.runs
  const shown = useMemo(() => (all ?? []).filter((run) => matches(run, filter, now)), [all, filter, now])
  const sel = picked.run && picked.run !== closed ? picked.run : null
  // The picked run's card, unless the page has the Selected run beside the cloud, which says the same and more.
  const card = sel && !workbench.shows('selected-run') ? all?.find((run) => run.key === sel) : undefined
  const [box, setBox] = useState<HTMLElement | null>(null)
  const [high, setHigh] = useState(0)
  useEffect(() => {
    if (!box) return
    const sizes = new ResizeObserver(() => setHigh(box.offsetHeight))
    sizes.observe(box)
    return () => sizes.disconnect()
  }, [box])
  // The card lies over the lower right corner: the runs stand beside it or above it, where they are larger.
  const hasCard = !!card
  const inset = useMemo(() => {
    if (!hasCard) return null
    const beside = { l: 0, r: CARD + 24, t: 8, b: 0 }
    return high ? [beside, { l: 0, r: 0, t: 8, b: high + 24 }] : [beside]
  }, [hasCard, high])
  const moved = movedCount(positions, layout)

  // Each change of positions goes from the browser's storage, where the cloud keeps them, to the settings.
  const keep = () => setPositions(readPositions())
  const open = (key: string) => workbench.openRun(key)
  const resetAll = () => {
    if (!cloud) return
    const undo = cloud.resetPositions('layout')
    keep()
    const name = CLOUD_LAYOUTS.find((l) => l.value === layout)?.label ?? layout
    setSaid({
      text: `The runs you moved went back to their places in ${name}.`,
      undo: () => {
        undo()
        keep()
        setSaid(null)
      },
    })
  }
  const exportPositions = () => {
    if (cloud) saveText('forge-cloud-positions.json', JSON.stringify(cloud.exportPositions(), null, 2))
  }
  const importPositions = async (event: ChangeEvent<HTMLInputElement>) => {
    const chosen = event.target.files?.[0]
    event.target.value = ''
    if (!chosen || !cloud) return
    if (chosen.size > 5 * 1024 * 1024) return setSaid({ text: 'That file is larger than 5 MB: not a file of cloud positions.' })
    let parsed: unknown
    try {
      parsed = JSON.parse(await chosen.text())
    } catch {
      return setSaid({ text: 'That file is not JSON.' })
    }
    const result = cloud.importPositions(parsed)
    if (!result.ok) return setSaid({ text: `Not loaded: ${result.errors[0] ?? 'not a file of cloud positions'}.` })
    keep()
    const count = result.count ?? 0
    setSaid({
      text: `Loaded ${count} ${count === 1 ? 'position' : 'positions'}${result.unknown ? `, ${result.unknown} for runs not listed here` : ''}${result.errors.length ? `; ${result.errors.length} left out` : ''}.`,
    })
  }

  if (all && !all.length) return <AreaEmpty area="runs" className="h-full" />
  return (
    <div data-slot="run-cloud" className="flex h-full min-h-0 flex-col">
      <Bar>
        <span aria-live="polite" className="mono-meta text-muted-foreground">
          {all && `${shown.length < all.length ? `${shown.length} of ` : ''}${all.length} ${all.length === 1 ? 'run' : 'runs'}`}
        </span>
        <span className="flex-1" />
        <Button variant="ghost" size="sm" onClick={() => workbench.openPanel('run-filters')}>
          {filtering(filter) ? 'Filters · on' : 'Filters'}
        </Button>
        {!broken && (
          <>
            <Choices label="Layout" value={layout} options={CLOUD_LAYOUTS.map(({ value, label }) => ({ value, label }))} onChange={setLayout} />
            <Choices label="Run shape" value={shape} options={CLOUD_SHAPES} onChange={setShape} />
            <DropdownMenu>
              <DropdownMenuTrigger render={<Button variant="outline" size="sm" disabled={!cloud} aria-label={moved ? `View: ${moved} moved` : 'View'} />}>
                View{moved > 0 && <span className="mono-meta text-muted-foreground">· {moved} moved</span>}
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-72">
                <DropdownMenuItem onClick={() => cloud?.resetView()}>
                  Show every run again
                  <DropdownMenuShortcut>0</DropdownMenuShortcut>
                </DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuGroup>
                  <DropdownMenuLabel>
                    {moved
                      ? `${moved} ${moved === 1 ? 'run' : 'runs'} moved by you in ${CLOUD_LAYOUTS.find((l) => l.value === layout)?.label}.`
                      : 'Drag a run to move it. Where you drop it is kept, per layout.'}
                  </DropdownMenuLabel>
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
                <DropdownMenuItem disabled={!moved} onClick={resetAll}>
                  Put the moved runs back
                </DropdownMenuItem>
                <DropdownMenuItem onClick={exportPositions}>Save the positions as a file…</DropdownMenuItem>
                <DropdownMenuItem onClick={() => file.current?.click()}>Load positions from a file…</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
            <input ref={file} type="file" accept="application/json,.json" hidden aria-label="A file of cloud positions" onChange={(event) => void importPositions(event)} />
          </>
        )}
      </Bar>
      {said && (
        <p role="status" className="m-0 flex flex-wrap items-center gap-2 border-b border-rule px-3 py-1.5 text-[12px] text-ink-2">
          {said.text}
          {said.undo && (
            <Button variant="link" size="sm" onClick={said.undo}>
              Undo
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => setSaid(null)}>
            Close
          </Button>
        </p>
      )}
      {broken ? (
        <div className="flex flex-col items-start gap-2 px-3 py-3">
          <Say>{`${sentence(broken)} Every run shows the same runs flat, by repository.`}</Say>
          <Button variant="outline" size="sm" className="mx-3" onClick={() => workbench.openPanel('every-run')}>
            Open Every run
          </Button>
        </div>
      ) : (
        <div className="relative min-h-0 flex-1 overflow-hidden bg-desk">
          {!all && <Reading what="the runs" error={runs.error} />}
          <CloudView
            runs={shown}
            layout={layout}
            shape={shape}
            sel={sel}
            focus={focus}
            inset={inset}
            positions={positions}
            onReady={setCloud}
            onSelect={(key) => {
              if (key) {
                setClosed(null)
                selection.pickRun(key)
              } else setClosed(picked.run)
            }}
            onFocus={setFocus}
            onOpen={open}
            onMoved={keep}
            onLayout={setLayout}
            onShape={setShape}
            onFail={setBroken}
          />
          {card && (
            <RunCard
              ref={setBox}
              run={card}
              hidden={!shown.some((run) => run.key === card.key)}
              pinned={!!cloud?.isPinned(card.key)}
              onOpen={() => open(card.key)}
              onFocus={() => cloud?.focusRun(card.key)}
              onPutBack={() => {
                const undo = cloud?.resetPositions('run', card.key)
                keep()
                if (undo)
                  setSaid({
                    text: 'The run went back to its place.',
                    undo: () => {
                      undo()
                      keep()
                      setSaid(null)
                    },
                  })
              }}
              onClose={() => setClosed(card.key)}
            />
          )}
        </div>
      )}
    </div>
  )
}

function sentence(reason: string) {
  const text = reason.trim().replace(/\.+$/, '')
  return text ? `${text}.` : 'The 3D cloud could not start.'
}

function RunCard({
  ref,
  run,
  hidden,
  pinned,
  onOpen,
  onFocus,
  onPutBack,
  onClose,
}: {
  ref: Ref<HTMLElement>
  run: RunSummary
  hidden: boolean
  pinned: boolean
  onOpen: () => void
  onFocus: () => void
  onPutBack: () => void
  onClose: () => void
}) {
  const now = useNow(60_000)
  const state = RUN_STATES[runState(run)]
  const done = run.task_statuses.filter((t) => ['MERGED', 'ACCEPTED', 'NOCHANGES', 'PASS'].includes(t.status)).length
  return (
    <aside
      ref={ref}
      aria-label="Picked run"
      className="absolute right-3 bottom-3 flex max-h-[calc(100%-24px)] flex-col gap-2 overflow-auto rounded-panel border border-rule bg-module p-3 shadow-lg"
      style={{ width: CARD }}
    >
      <div className="flex items-center gap-2">
        <Lamp state={state.lamp} label={state.word} />
        <span className="mono-meta text-ink-2">{state.word}</span>
        <span className="mono-meta text-muted-foreground">
          {repoName(repoOf(run))} · {run.kind}
        </span>
        <span className="flex-1" />
        <Button variant="ghost" size="icon-sm" aria-label="Close the card" onClick={onClose}>
          <Icon name="close" size={14} />
        </Button>
      </div>
      <h2 className="m-0 own-way text-[14px] leading-5 font-semibold text-ink-strong">{runTitle(run).split('\n')[0]}</h2>
      <span className="mono-code text-muted-foreground">{run.run_id ?? run.key}</span>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-3 gap-y-0.5 text-[12px]">
        <dt className="text-muted-foreground">Tasks</dt>
        <dd className="m-0 text-ink">
          {done} of {run.task_count || run.task_statuses.length} done
        </dd>
        {run.created && (
          <>
            <dt className="text-muted-foreground">Started</dt>
            <dd className="m-0 text-ink">{ago(now - run.created * 1000)}</dd>
          </>
        )}
      </dl>
      <RunModels run={run} />
      {hidden && <p className="m-0 text-[12px] text-warn-ink">The filters leave it out of the cloud.</p>}
      <div className="flex flex-wrap gap-1.5">
        <Button size="sm" onClick={onOpen}>
          Open
        </Button>
        {!hidden && (
          <Button variant="outline" size="sm" onClick={onFocus} title="Bring the camera to this run (F)">
            Go to it
          </Button>
        )}
        {pinned && (
          <Button variant="outline" size="sm" onClick={onPutBack} title="Put this run back where the layout places it">
            Put it back
          </Button>
        )}
      </div>
    </aside>
  )
}
