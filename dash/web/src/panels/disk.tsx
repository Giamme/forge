// Storage (H6, #345, board 18 right): what forge takes on disk, by kind, by project and by run, the models the
// extensions keep, and what can go without losing a run. forge-ui measures (/api/storage, the same report as `forge
// du --all`); it visits every file, so it measures in the background and the page follows it. Compacting packs
// review snapshots and log copies (`forge runs compact --all --logs`, or `--repo DIR` for one project) after its dry
// run said what it frees.
import { useMemo, useState, type ReactNode } from 'react'
import { CopyKey } from '@/components/copy-key'
import { Button } from '@/components/ui/button'
import { Progress } from '@/components/ui/progress'
import { useAsk } from '@/lib/ask'
import { outputJSON, type CommandState } from '@/lib/commands'
import { useStorage, useStorageView, type StorageData, type StorageView } from '@/lib/housekeeping'
import { useRuns } from '@/lib/live'
import { useProjects, type ProjectRow } from '@/lib/projects'
import { runTitle } from '@/lib/runview'
import { useScrollFocus } from '@/lib/scroll-focus'
import { ago, useNow } from '@/lib/time'
import { projectHref, runHref } from '@/workbench/pages'
import { KeptModels } from './extension-models'
import { KeptOwnFiles } from './extension-own-files'
import { AddressLink } from './home-parts'
import { Say } from './library-parts'
import { SettingsColumn, SettingsGroup, SettingsNote } from './setting-parts'

const MOST = 8 // the projects and the runs listed: the largest

type Target = { all: true } | { project: ProjectRow }

export default function DiskPanel() {
  const { view, failure } = useStorageView()
  const [version, setVersion] = useState(0)
  const { live, measure } = useStorage(version)
  const [projects] = useProjects()
  const [asking, setAsking] = useState(false)
  const ask = useAsk()
  const now = useNow(10_000)
  const scrollFocus = useScrollFocus<HTMLDivElement>()
  const answer = live.value
  const data = answer?.data ?? null
  const byRoot = useMemo(() => new Map((projects.value?.projects ?? []).map((p) => [p.root, p])), [projects.value])

  if (!view) {
    if (failure) return <Say alert>Could not load forge-ui's disk report: {failure}</Say>
    return <Say busy>Reading the disk report.</Say>
  }
  if (live.error && !answer) return <Say alert>Could not read the disk report: {live.error}</Say>
  if (!answer) return <Say busy>Asking forge-ui…</Say>

  const measuring = answer.state === 'measuring'
  const again = async () => {
    setAsking(true)
    try {
      await measure()
    } finally {
      setAsking(false)
    }
  }
  const compact = (target: Target) =>
    ask({
      title: 'all' in target ? 'Compact every finished run?' : `Compact the finished runs of ${target.project.name}?`,
      text: 'Packs review snapshots, which nothing reads once a review ended, and gzips log copies. Every run stays viewable. One that is at work, or changed in the last hour, is left for later.',
      action: 'Compact',
      dryRun: true,
      request: 'all' in target ? { kind: 'disk.compact', all: true } : { kind: 'disk.compact', project: target.project.id },
      summary: (state) => <CompactSummary state={state} view={view} />,
      onDone: () => {
        void measure()
        setVersion((n) => n + 1)
      },
    })

  return (
    <SettingsColumn slot="disk" ref={scrollFocus} role="region" aria-label="Disk use" data-scroll-key="disk">
      <section aria-label="In all" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end gap-x-4 gap-y-2">
          <div className="flex min-w-0 flex-1 basis-[260px] flex-col gap-0.5">
            <p className="m-0 flex items-baseline gap-2 text-ink-strong">
              <span className="text-[26px] leading-8 font-semibold tracking-[-0.02em] tabular-nums">{data ? view.humanBytes(view.summary(data).total) : 'Not measured'}</span>
              {data && <span className="text-[13px] text-ink-2">on disk</span>}
            </p>
            <p role="status" className="m-0 text-body text-muted-foreground">
              {measuring ? (
                <Measuring progress={answer.progress} again={!!data} />
              ) : data ? (
                <>
                  Every repository forge ran in, measured {ago(now - data.computed * 1000)}.{!data.complete && ' It stopped at its time limit: some sizes are lower bounds.'}
                </>
              ) : null}
            </p>
          </div>
          <Button variant="outline" size="sm" disabled={measuring || asking} onClick={() => void again()}>
            Measure again
          </Button>
        </div>
        {measuring && !!answer.progress?.of && <Progress value={answer.progress.done / answer.progress.of} aria-label="Measured" />}
        {data && <CanGo {...view.summary(data)} view={view} onCompact={() => compact({ all: true })} />}
      </section>
      {(answer.state === 'error' || answer.state === 'unavailable') && <Say alert>Could not measure: {answer.error || 'unknown error'}.</Say>}
      {!data && !measuring && answer.state === 'ready' && <Say>forge has nothing on disk to measure.</Say>}
      {data && (
        <>
          <Kinds data={data} view={view} />
          <Projects data={data} view={view} byRoot={byRoot} onCompact={compact} />
          <Largest data={data} view={view} now={now} />
        </>
      )}
      <KeptModels />
      <KeptOwnFiles />
      {data && <DataHome data={data} view={view} />}
    </SettingsColumn>
  )
}

function Measuring({ progress, again }: { progress?: { done: number; of: number } | null; again: boolean }) {
  if (again) return <>Measuring again…</>
  if (progress?.of)
    return (
      <>
        Measuring run {progress.done + 1} of {progress.of}: every file is visited, so a large one takes a while.
      </>
    )
  return <>Measuring: every file is visited, so this takes a while.</>
}

// CanGo is what compacting takes back now, with the key that does it, and what it leaves for later.
function CanGo({ reclaimable, later, view, onCompact }: { reclaimable: number; later: number; view: StorageView; onCompact(): void }) {
  const waits = later > 0 && `${view.humanBytes(later)} ${reclaimable > 0 ? 'more ' : ''}can go later, from runs that are at work or changed in the last hour.`
  if (reclaimable <= 0) return <p className="m-0 text-[13px] text-ink-2">{waits ? `Nothing can go now. About ${waits}` : 'Nothing can go now: every finished run is packed.'}</p>
  return (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 rounded-key bg-module-2 px-3.5 py-3">
      <p className="m-0 min-w-0 flex-1 basis-[300px] text-body text-ink-2">
        <span className="font-semibold text-ink-strong">About {view.humanBytes(reclaimable)} can go</span> by packing the review snapshots and the logs of finished runs. Every run stays
        viewable.{waits && ` ${waits}`}
      </p>
      <Button onClick={onCompact}>Compact</Button>
    </div>
  )
}

// Line is one row of a list by size: what it is, a bar as long as its share of the largest, its size, and a word or
// a key at the end. The bar says the size again, so it is for the eye only.
function Line({ name, note, title, of, size, end }: { name: ReactNode; note?: ReactNode; title?: string; of: number; size: string; end?: ReactNode }) {
  return (
    <li title={title} className="flex min-h-11 items-center gap-4 border-b border-rule py-1.5 last:border-b-0">
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate text-[13px] text-ink-strong">{name}</span>
        {note && <span className="truncate text-[12px] text-muted-foreground">{note}</span>}
      </span>
      <span aria-hidden="true" className="h-1.5 w-[clamp(48px,22cqw,190px)] flex-none overflow-hidden rounded-full bg-groove">
        <span className="block h-full min-w-1 rounded-full bg-muted-foreground" style={{ width: `${100 * of}%` }} />
      </span>
      <span className="w-[62px] flex-none text-right text-[13px] text-ink-strong tabular-nums">{size}</span>
      {end !== undefined && <span className="flex w-[68px] flex-none justify-end text-right text-[12px] text-muted-foreground tabular-nums">{end}</span>}
    </li>
  )
}

const KIND_WORDS: Record<string, { name: string; note: string }> = {
  snapshots: { name: 'Review snapshots', note: 'The code each review read; not needed once it ended' },
  logs: { name: 'Logs', note: 'What each agent printed' },
  other: { name: 'Prompts, changes and verdicts', note: 'What a run’s page shows' },
  strays: { name: 'Not forge’s', note: 'Found inside the folders of runs; forge never removes it' },
  worktrees: { name: 'Worktrees', note: 'A project’s Worktrees tab lists its own' },
  home: { name: 'forge’s data', note: 'What it learns from, archives and exports' },
}

function Kinds({ data, view }: { data: StorageData; view: StorageView }) {
  const parts = view
    .breakdown(data)
    .filter((p) => p.bytes > 0)
    .sort((a, b) => b.bytes - a.bytes)
  if (!parts.length) return null
  return (
    <SettingsGroup id="disk-kinds" title="What takes the space">
      <ul aria-labelledby="disk-kinds-title" className="m-0 list-none p-0">
        {parts.map((p) => (
          <Line key={p.key} name={KIND_WORDS[p.key]?.name ?? p.label} note={KIND_WORDS[p.key]?.note ?? p.note} of={p.bytes / parts[0].bytes} size={view.humanBytes(p.bytes)} end={view.pct(p.share)} />
        ))}
      </ul>
    </SettingsGroup>
  )
}

function Projects({ data, view, byRoot, onCompact }: { data: StorageData; view: StorageView; byRoot: Map<string, ProjectRow>; onCompact(target: Target): void }) {
  const repos = view.byRepo(data)
  const top = repos.slice(0, MOST)
  if (!top.length) return null
  const canGo = new Map<string, number>()
  for (const run of data.runs) if (run.repo && !run.held) canGo.set(run.repo, (canGo.get(run.repo) ?? 0) + run.reclaimable)
  const runs = new Map<string, number>()
  for (const run of data.runs) if (run.repo) runs.set(run.repo, (runs.get(run.repo) ?? 0) + 1)
  const keys = top.some((g) => g.repo && byRoot.has(g.repo) && (canGo.get(g.repo) ?? 0) > 0)
  return (
    <SettingsGroup id="disk-repos" title="By project" about={repos.length > top.length ? `The ${top.length} largest of ${repos.length}.` : undefined}>
      <ul aria-labelledby="disk-repos-title" className="m-0 list-none p-0">
        {top.map((g) => {
          const project = g.repo ? byRoot.get(g.repo) : undefined
          const free = g.repo ? (canGo.get(g.repo) ?? 0) : 0
          const count = g.repo ? (runs.get(g.repo) ?? 0) : 0
          return (
            <Line
              key={g.repo ?? ''}
              title={g.repo ?? undefined}
              name={project ? <AddressLink href={projectHref(project.id)}>{g.name}</AddressLink> : g.name}
              note={[count ? `${count} ${count === 1 ? 'run' : 'runs'}` : null, free > 0 ? `about ${view.humanBytes(free)} can go` : null].filter(Boolean).join(' · ')}
              of={g.total / top[0].total}
              size={view.humanBytes(g.total)}
              end={
                !keys ? undefined : project && free > 0 ? (
                  <Button variant="ghost" size="sm" aria-label={`Compact ${g.name}`} onClick={() => onCompact({ project })}>
                    Compact
                  </Button>
                ) : null
              }
            />
          )
        })}
      </ul>
    </SettingsGroup>
  )
}

function Largest({ data, view, now }: { data: StorageData; view: StorageView; now: number }) {
  const list = useRuns()
  const byKey = useMemo(() => new Map((list.value?.runs ?? []).map((run) => [run.key, run])), [list.value])
  const top = [...data.runs].sort((a, b) => b.total - a.total).slice(0, MOST)
  if (!top.length) return null
  return (
    <SettingsGroup id="disk-runs" title="Largest runs" about={data.runs.length > top.length ? `${top.length} of ${data.runs.length}.` : undefined}>
      <ul aria-labelledby="disk-runs-title" className="m-0 list-none p-0">
        {top.map((row) => {
          const run = row.key ? byKey.get(row.key) : undefined
          return (
            <Line
              key={row.path}
              title={row.path}
              name={run ? <AddressLink href={runHref(run.key)}>{runTitle(run)}</AddressLink> : <span className="mono-code">{row.run_id ?? row.path.split('/').pop()}</span>}
              note={[view.repoName(row.repo), row.updated ? ago(now - row.updated * 1000) : null, row.reclaimable > 0 ? `${view.humanBytes(row.reclaimable)} can go${row.held ? ' later' : ''}` : null]
                .filter(Boolean)
                .join(' · ')}
              of={row.total / top[0].total}
              size={view.humanBytes(row.total)}
            />
          )
        })}
      </ul>
    </SettingsGroup>
  )
}

// DataHome is forge's own folder: what each part is for, and the folders in run dirs that are not forge's.
function DataHome({ data, view }: { data: StorageData; view: StorageView }) {
  const home = data.data_home
  if (!home && !data.strays.length) return null
  const strays = data.strays.reduce((n, s) => n + s.bytes, 0)
  return (
    <SettingsGroup
      id="disk-home"
      title="forge’s data"
      about={
        home && (
          <span className="flex items-center gap-1">
            <span className="min-w-0 mono-code wrap-anywhere">{home.path}</span>
            <CopyKey text={home.path} what="the path of forge’s data" />
          </span>
        )
      }
    >
      {home && (
        <ul aria-labelledby="disk-home-title" className="m-0 list-none p-0">
          {view.homeParts(home).map((part) => (
            <li key={part.key} className="flex min-h-9 items-center gap-3 border-b border-rule py-1 last:border-b-0">
              <span className="min-w-0 flex-1 text-[13px] text-ink">{sentence(part.label)}</span>
              <span className="text-[13px] text-ink-strong tabular-nums">{view.humanBytes(part.bytes)}</span>
            </li>
          ))}
        </ul>
      )}
      {strays > 0 && (
        <SettingsNote className="text-warn-ink">
          {data.strays.length === 1 ? 'One folder inside a run’s own is' : `${data.strays.length} folders inside runs’ own are`} not forge’s ({view.humanBytes(strays)}): forge never removes{' '}
          {data.strays.length === 1 ? 'it' : 'them'}.
        </SettingsNote>
      )}
    </SettingsGroup>
  )
}

const sentence = (text: string) => text.charAt(0).toUpperCase() + text.slice(1)

// CompactSummary is what `forge runs compact --json` reported, in forge-ui's words.
function CompactSummary({ state, view }: { state: CommandState; view: StorageView }) {
  const answer = outputJSON(state)[0]
  if (!answer) return null
  return <span>{view.compactSummary(answer)}.</span>
}
