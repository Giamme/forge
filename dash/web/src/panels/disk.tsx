// Disk (H6, #345, board 18 right): what forge takes on disk, by kind and by repository, and what can go
// without losing a run, as forge-ui's Disk screen measures it (/api/storage, the same report as `forge du
// --all`). Measuring visits every file, so forge-ui measures in the background: the panel follows it
// while it measures, and "Measure again" starts another. Compacting packs review snapshots and log
// copies (`forge runs compact --all --logs`, or `--repo DIR` for one repository) after its dry run said
// what it frees.
import { useMemo, useState } from 'react'
import { CommandLine } from '@/components/command-line'
import { Button } from '@/components/ui/button'
import { useAsk } from '@/lib/ask'
import { outputJSON, type CommandState } from '@/lib/commands'
import { PART_CLASS, useStorage, useStorageView, type DiskPart, type StorageData, type StorageView } from '@/lib/housekeeping'
import { useProjects, type ProjectRow } from '@/lib/projects'
import { useScrollFocus } from '@/lib/scroll-focus'
import { ago, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { Say } from './library-parts'

export default function DiskPanel() {
  const { view, failure } = useStorageView()
  const [version, setVersion] = useState(0)
  const { live, measure } = useStorage(version)
  const [projects] = useProjects()
  const [asking, setAsking] = useState(false)
  const ask = useAsk()
  const now = useNow(10_000)
  const answer = live.value
  const data = answer?.data ?? null
  const byRoot = useMemo(() => new Map((projects.value?.projects ?? []).map((p) => [p.root, p])), [projects.value])

  if (!view) {
    if (failure) return <Say alert>Could not load forge-ui's disk report: {failure}</Say>
    return <Say busy>Reading the disk report…</Say>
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
  const compact = (target: { all: true } | { project: ProjectRow }) =>
    ask({
      title: 'all' in target ? 'Compact every finished run?' : `Compact the finished runs of ${target.project.name}?`,
      text: 'Packs review snapshots, which nothing reads once a review ended, and gzips log copies. Every run stays viewable; an active run is skipped.',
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
    <div data-slot="disk" className="flex h-full min-h-0 flex-col">
      <div className="flex flex-none flex-wrap items-center gap-2.5 px-3 py-3">
        <div data-glass="" className="flex items-baseline gap-2 rounded-md px-3 py-1.5 font-mono">
          <span className="text-[18px] font-semibold">{data ? view.humanBytes(view.summary(data).total) : '—'}</span>
          <span className="text-glass-dim">on disk</span>
        </div>
        <span className="min-w-[110px] flex-[1_1_110px] mono-meta text-muted-foreground" role="status">
          {measuring ? <Measuring progress={answer.progress} again={!!data} /> : data ? `measured ${ago(now - data.computed * 1000)}` : null}
        </span>
        <Button variant="outline" size="sm" disabled={measuring || asking} onClick={() => void again()}>
          Measure again
        </Button>
      </div>
      {(answer.state === 'error' || answer.state === 'unavailable') && (
        <Say alert>Could not measure: {answer.error || 'unknown error'}.</Say>
      )}
      {data ? (
        <Report data={data} view={view} byRoot={byRoot} onCompact={compact} />
      ) : (
        !measuring && answer.state === 'ready' && <Say>forge has nothing on disk to measure.</Say>
      )}
    </div>
  )
}

function Measuring({ progress, again }: { progress?: { done: number; of: number } | null; again: boolean }) {
  if (again) return <>measuring again…</>
  if (progress?.of) return <>Measuring run dir {progress.done + 1} of {progress.of}: every file is visited, so a large one takes a while.</>
  return <>Measuring: every file is visited, so this takes a while.</>
}

function Report({
  data,
  view,
  byRoot,
  onCompact,
}: {
  data: StorageData
  view: StorageView
  byRoot: Map<string, ProjectRow>
  onCompact: (target: { all: true } | { project: ProjectRow }) => void
}) {
  const sum = view.summary(data)
  const parts = view.breakdown(data)
  const shown = parts.filter((p) => p.bytes > 0)
  const repos = view.byRepo(data)
  const top = repos.slice(0, 10)
  const largest = top.length ? top[0].total : 0
  const canGo = new Map<string, number>()
  for (const run of data.runs) if (run.repo) canGo.set(run.repo, (canGo.get(run.repo) ?? 0) + run.reclaimable)
  const runs = [...data.runs].sort((a, b) => b.total - a.total).slice(0, 8)
  const anyCompact = top.some((g) => g.repo && byRoot.has(g.repo) && (canGo.get(g.repo) ?? 0) > 0)
  const anyReclaim = runs.some((run) => run.reclaimable > 0)
  const scrollFocus = useScrollFocus<HTMLDivElement>()
  const home = view.homeParts(data.data_home)
  return (
    <>
      <div ref={scrollFocus} role="region" aria-label="Disk use" className="min-h-0 flex-1 overflow-auto outline-offset-[-2px]">
        <p className="m-0 px-3 pb-2 mono-meta text-muted-foreground">
          {sum.text}
          {!data.complete && ' · measuring stopped at its time limit: some sizes are lower bounds'}
        </p>
        {shown.length > 0 && (
          <section aria-label="Where the space goes" className="px-3 pb-2">
            <Segments parts={shown} label={`Space by kind: ${shown.map((p) => `${p.label} ${view.pct(p.share)}`).join(', ')}`} />
            <ul className="m-0 mt-2 list-none p-0">
              {shown.map((p) => (
                <li key={p.key} title={p.note} className="flex min-h-7 items-center gap-2 border-b border-rule last:border-b-0">
                  <span aria-hidden="true" className={cn('size-2.5 flex-none rounded-[2px]', PART_CLASS[p.key])} />
                  <span className="min-w-0 flex-1 truncate text-ink">{p.label}</span>
                  <span className="font-mono text-[12px] text-ink-strong">{view.humanBytes(p.bytes)}</span>
                  <span className="w-[38px] text-right mono-meta text-muted-foreground">{view.pct(p.share)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}
        {top.length > 0 && (
          <section aria-labelledby="disk-repos" className="border-t border-rule px-3 py-2.5">
            <h3 id="disk-repos" className="m-0 mb-1 label-small text-muted-foreground">
              By repository{repos.length > top.length ? ' (the 10 largest)' : ''}
            </h3>
            <ul className="m-0 list-none p-0">
              {top.map((g) => {
                const project = g.repo ? byRoot.get(g.repo) : undefined
                const free = g.repo ? (canGo.get(g.repo) ?? 0) : 0
                return (
                  <li key={g.repo ?? ''} className="flex min-h-7 items-center gap-2 border-b border-rule last:border-b-0">
                    <span className="min-w-0 flex-1 truncate text-ink" title={g.repo ?? undefined}>
                      {g.name}
                    </span>
                    <span className="flex h-1.5 w-12 flex-none overflow-hidden rounded-full bg-rule" aria-hidden="true">
                      <span className="flex h-full gap-px" style={{ width: `${(100 * g.total) / largest}%` }}>
                        {parts.map((p) => {
                          const n = g.parts[p.key] ?? 0
                          return n > 0 ? <span key={p.key} className={cn('h-full', PART_CLASS[p.key])} style={{ flexGrow: n }} /> : null
                        })}
                      </span>
                    </span>
                    <span className="w-[52px] text-right font-mono text-[12px] text-ink-strong">{view.humanBytes(g.total)}</span>
                    {project && free > 0 ? (
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label={`Compact ${g.name}`}
                        title={`about ${view.humanBytes(free)} can go`}
                        onClick={() => onCompact({ project })}
                      >
                        Compact
                      </Button>
                    ) : anyCompact ? (
                      <span className="w-[68px]" />
                    ) : null}
                  </li>
                )
              })}
            </ul>
          </section>
        )}
        {runs.length > 0 && (
          <section aria-labelledby="disk-runs" className="border-t border-rule px-3 py-2.5">
            <h3 id="disk-runs" className="m-0 mb-1 label-small text-muted-foreground">
              Largest run dirs{data.runs.length > runs.length ? ` (${runs.length} of ${data.runs.length})` : ''}
            </h3>
            <ul className="m-0 list-none p-0">
              {runs.map((run) => (
                <li key={run.path} title={run.path} className="flex min-h-7 items-center gap-2 border-b border-rule last:border-b-0">
                  <span className="min-w-0 flex-1 truncate">
                    <span className="font-mono text-[12px] text-ink">{run.run_id ?? run.path.split('/').pop()}</span>
                    <span className="mono-meta text-muted-foreground"> · {view.repoName(run.repo)}</span>
                  </span>
                  <span className="font-mono text-[12px] text-ink-strong">{view.humanBytes(run.total)}</span>
                  {anyReclaim && (
                    <span className="w-[86px] text-right mono-meta text-muted-foreground">
                      {run.reclaimable > 0 ? `${view.humanBytes(run.reclaimable)} can go` : ''}
                    </span>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}
        {(data.data_home || data.strays.length > 0) && (
          <section aria-labelledby="disk-home" className="border-t border-rule px-3 py-2.5">
            <h3 id="disk-home" className="m-0 mb-1 label-small text-muted-foreground">
              Data home
            </h3>
            {data.data_home && (
              <p className="m-0 mono-meta text-muted-foreground">
                {view.humanBytes(data.data_home.bytes)} in <span className="text-ink-2">{data.data_home.path}</span>
              </p>
            )}
            <ul className="m-0 mt-1 list-none p-0">
              {home.map((part) => (
                <li key={part.key} className="flex gap-2 mono-meta">
                  <span className="w-[60px] flex-none text-right text-ink-strong">{view.humanBytes(part.bytes)}</span>
                  <span className="text-ink-2">{part.label}</span>
                </li>
              ))}
            </ul>
            {data.strays.length > 0 && (
              <p className="m-0 mt-2 mono-meta text-warn-ink">
                {data.strays.length === 1 ? 'One folder' : `${data.strays.length} folders`} inside run dirs {data.strays.length === 1 ? "is" : 'are'} not forge's
                ({view.humanBytes(data.strays.reduce((n, s) => n + s.bytes, 0))}): forge never removes them.
              </p>
            )}
          </section>
        )}
      </div>
      <div className="flex flex-none flex-col gap-2 border-t border-rule px-3 py-2.5">
        {sum.reclaimable > 0 ? (
          <>
            <div>
              <span className="font-semibold text-ink-strong">About {view.humanBytes(sum.reclaimable)} can go</span>{' '}
              <span className="text-ink-2">by packing review snapshots and logs of finished runs.</span>
            </div>
            <CommandLine command="forge runs compact --all --logs" />
            <div>
              <Button onClick={() => onCompact({ all: true })}>Compact</Button>
            </div>
          </>
        ) : (
          <span className="mono-meta text-muted-foreground">Nothing can go now: every finished run is packed.</span>
        )}
      </div>
    </>
  )
}

// Segments is the whole split into its kinds: a thin bar, each kind a part as wide as its share, kept
// apart by a gap; the list below names each kind with its size.
function Segments({ parts, label }: { parts: DiskPart[]; label: string }) {
  return (
    <div role="img" aria-label={label} className="flex h-2 gap-0.5 overflow-hidden rounded-full">
      {parts.map((p) => (
        <span key={p.key} title={`${p.label}: ${p.note}`} className={cn('h-full min-w-0.5', PART_CLASS[p.key])} style={{ flexGrow: p.bytes }} />
      ))}
    </div>
  )
}

// CompactSummary is what `forge runs compact --json` reported, in forge-ui's words.
function CompactSummary({ state, view }: { state: CommandState; view: StorageView }) {
  const answer = outputJSON(state)[0]
  if (!answer) return null
  return <span>{view.compactSummary(answer)}.</span>
}
