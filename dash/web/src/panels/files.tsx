// Files (E10, board 11 bottom right): the files the selected run touched, each with how many of its tasks
// touched it, in how many tries, and how many review findings name it, counted as forge-ui's heatmap
// counts (files.js). Sorted by tasks, tries or findings, or by path, and filtered by path. A click opens
// the diff at that file: the final result's when the run has one that holds it, else the diff of the
// last task that touched it.
import { useState } from 'react'
import { PathName } from '@/components/forge/path-name'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { bestReview, diffURL, pathOf, reviewsOf, type DiffDetail } from '@/lib/diff'
import { FilesAnswer, heatOf, level, RunFindings, sortHeat, useFilesView, type FileHeat, type FileSort } from '@/lib/files'
import type { RunDetail } from '@/lib/forge'
import { useForgeData, useRead, useRun } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { cn } from '@/lib/utils'
import { useCommands, usePickToDraw, useSelection } from '@/workbench/context'
import { Bar, Foot, Say } from './library-parts'

const SORTS: { value: FileSort; label: string }[] = [
  { value: 'tasks', label: 'By tasks' },
  { value: 'tries', label: 'By tries' },
  { value: 'findings', label: 'By findings' },
  { value: 'path', label: 'By path' },
]
const isSort = (value: unknown): value is FileSort => SORTS.some((s) => s.value === value)
const TONE: Record<string, string> = { P0: 'text-sev-p0', P1: 'text-sev-p1', P2: 'text-sev-p2', P3: 'text-sev-p3' }

const plural = (n: number, word: string, many = `${word}s`) => `${n} ${n === 1 ? word : many}`

export default function FilesPanel() {
  const [picked] = usePickToDraw()
  const live = useRun(picked.run)
  const run = live.value
  if (!run) return <Say busy={live.loading}>{live.error ? `forge could not read this run: ${live.error}.` : 'Reading the run.'}</Say>
  return <RunFiles run={run} />
}

function RunFiles({ run }: { run: RunDetail }) {
  const [, selection] = useSelection()
  const commands = useCommands()
  const data = useForgeData()
  const view = useFilesView()
  const [sort, setSort] = usePref<FileSort>('files.sort', 'tasks', isSort)
  const [filter, setFilter] = useState('')
  const [files] = useRead(`/api/runs/${run.key}/files`, FilesAnswer, run.updated)
  const [findings] = useRead(`/api/runs/${run.key}/findings`, RunFindings, run.updated)
  if (view.failure) return <Say alert>forge-ui's files heatmap did not load: {view.failure}.</Say>
  if (!files.value || !view.module) {
    return (
      <Say busy={files.loading} alert={!!files.error}>
        {files.error ? `forge-ui could not read the run's files: ${files.error}.` : 'Reading the files.'}
      </Say>
    )
  }
  const answer = files.value
  const all = heatOf(view.module, answer, run, findings.value)
  const needle = filter.trim().toLowerCase()
  const rows = sortHeat(needle ? all.filter((row) => row.path.toLowerCase().includes(needle)) : all, sort)
  const measure = (row: FileHeat) => (sort === 'tries' ? row.tries : sort === 'findings' ? row.findings : row.tasks)
  const max = Math.max(0, ...all.map(measure))
  const unit = sort === 'tries' ? 'tries' : sort === 'findings' ? 'findings' : 'tasks'

  // The diff to open a file in: the final result's when it holds the file (or is not read yet), else
  // the diff of the last task that touched it.
  const open = (path: string) => {
    const review = bestReview(reviewsOf(run, 'final'))
    const finalURL = review && review.state === 'done' ? diffURL.review(run.key, review.name) : null
    const known = finalURL ? (data.readState(finalURL).value as DiffDetail | undefined) : undefined
    const holds = finalURL && (!known || (known.available && known.files.some((f) => pathOf(f) === path)))
    const touched = answer.files.find((f) => f.path === path)?.touched_by ?? []
    const task = touched[touched.length - 1]
    const url = holds ? finalURL : task ? diffURL.task(run.key, task) : finalURL
    if (!url) return
    selection.pickDiff({ run: run.key, url, file: path })
    commands.openPanel('diff')
  }

  return (
    <div data-slot="files" className="flex h-full min-h-0 flex-col @container/files">
      <Bar className="gap-x-2">
        <NativeSelect aria-label="Heat by" size="sm" value={sort} onChange={(event) => isSort(event.target.value) && setSort(event.target.value)}>
          {SORTS.map(({ value, label }) => (
            <NativeSelectOption key={value} value={value}>
              {label}
            </NativeSelectOption>
          ))}
        </NativeSelect>
        <Input
          size="sm"
          type="search"
          aria-label="Filter files by path"
          placeholder="Filter"
          value={filter}
          onChange={(event) => setFilter(event.target.value)}
          className="min-w-0 max-w-[280px] flex-1"
        />
      </Bar>
      {!all.length ? (
        <Say>No task of this run has touched a file yet.</Say>
      ) : !rows.length ? (
        <Say>No file matches “{filter.trim()}”.</Say>
      ) : (
        <ul aria-label="Files the run touched" className="m-0 min-h-0 flex-1 list-none overflow-auto p-0">
          {rows.map((row) => {
            const step = level(measure(row), max)
            // When every file counts the same, the meter says nothing: it stays out.
            const even = rows.every((other) => measure(other) === measure(rows[0]))
            return (
              <li key={row.path}>
                <button
                  type="button"
                  onClick={() => open(row.path)}
                  title={`Open the diff at ${row.path}`}
                  className="grid w-full cursor-pointer grid-cols-[minmax(0,1fr)_auto] items-center gap-x-2.5 gap-y-0.5 border-0 border-b border-rule bg-transparent px-3 py-1.5 text-left outline-none hover:bg-module-2 focus-visible:bg-module-2 focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset @[560px]/files:grid-cols-[minmax(0,1fr)_auto_132px_84px]"
                >
                  <PathName path={row.path} className="text-ink" />
                  <span className="flex items-center gap-2.5 justify-self-end">
                    {(row.drift || row.conflict) && (
                      <span className="mono-meta text-[11.5px] text-warn-ink">{[row.drift && 'drift', row.conflict && 'conflict'].filter(Boolean).join(' · ')}</span>
                    )}
                    {!even && (
                      <span role="img" aria-label={`${unit}: ${step} of 4`} className="inline-flex flex-none gap-0.5">
                        {[1, 2, 3, 4].map((i) => (
                          <span key={i} className={cn('h-1.5 w-2.5 rounded-[1.5px]', i <= step ? 'bg-ink-2' : 'bg-rule-2')} />
                        ))}
                      </span>
                    )}
                  </span>
                  <span className="mono-meta whitespace-nowrap text-muted-foreground">
                    {plural(row.tasks, 'task')} · {plural(row.tries, 'try', 'tries')}
                  </span>
                  <span className={cn('justify-self-end mono-meta whitespace-nowrap', row.findings ? (TONE[row.worst ?? ''] ?? 'text-ink-2') : 'text-muted-foreground')}>
                    {row.findings ? plural(row.findings, 'finding') : '—'}
                  </span>
                </button>
              </li>
            )
          })}
        </ul>
      )}
      <Foot>
        <span>
          {needle ? `${rows.length} of ${plural(all.length, 'file')}` : plural(all.length, 'file')}
          {findings.value && !findings.value.available ? ' · forge-ui could not read the findings' : ''}
        </span>
        {answer.truncated && <span className="text-warn-ink">forge-ui lists at most 2,000 files.</span>}
      </Foot>
    </div>
  )
}
