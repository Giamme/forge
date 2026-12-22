// The diff (E8, board 11 centre): a run's changes as forge-ui serves them, each review finding under the
// line it names, so a reviewer's claim can be checked against the code. Sources: the final result (the
// combined diff a final review read), the integration branch (what an integration's review read), and
// a task (each attempt's diff, and the diff each of its reviews read). Changed files on the left where there
// is room for them, one unified view on the right. The steppers in the bar, and the keys n and p, go to the
// next and previous file; the others, and j and k, to the next and previous finding. A long diff draws only
// the lines in view.
import { useVirtualizer } from '@tanstack/react-virtual'
import { useEffect, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type Ref } from 'react'
import { PathName } from '@/components/forge/path-name'
import { Severity } from '@/components/forge/severity'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import {
  bestReview,
  defaultDiff,
  DiffDetail,
  diffModel,
  diffURL,
  lastMerged,
  noDiff,
  pathOf,
  placeOf,
  reviewsOf,
  reviewWords,
  said,
  taskFor,
  whereOf,
  type DiffFile,
  type DiffFinding,
  type DiffKind,
  type DiffModel,
  type DiffRow,
  type DiffSource,
  type DiffWhere,
} from '@/lib/diff'
import { repoOf, type FinalReviewSummary, type RunDetail } from '@/lib/forge'
import { useRead, useRun } from '@/lib/live'
import { clock, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { useDiffPick, usePickToDraw, useSelection } from '@/workbench/context'
import { OpenWith } from '@/workbench/OpenWith'
import { PieceKeys } from '@/workbench/Pieces'
import type { DiffPick } from '@/workbench/selection'
import { usePlaced } from '@/workbench/use-pieces'
import { Bar, Choices, Say } from './library-parts'

// A diff of more rows than this draws only the rows in view.
const VIRTUAL_OVER = 600
const SEVERITY_INDEX = { P0: 0, P1: 1, P2: 2, P3: 3 } as const
const TONE = { P0: 'text-sev-p0', P1: 'text-sev-p1', P2: 'text-sev-p2', P3: 'text-sev-p3' } as const

export default function DiffPanel() {
  const [picked] = usePickToDraw()
  const [pick] = useDiffPick()
  const live = useRun(picked.run)
  const run = live.value
  if (!run) return <Say busy={live.loading}>{live.error ? `forge could not read this run: ${live.error}.` : 'Reading the run.'}</Say>
  const mine = pick && pick.run === run.key ? pick : null
  const url = mine?.url ?? defaultDiff(run, picked.task)
  if (!url) return <Say>This run has no task yet, so there is no diff.</Say>
  return <RunDiff run={run} url={url} pick={mine && mine.url === url ? mine : null} picked={picked.task} />
}

function RunDiff({ run, url, pick, picked }: { run: RunDetail; url: string; pick: DiffPick | null; picked: string | null }) {
  const [, selection] = useSelection()
  const [live] = useRead(url, DiffDetail, run.updated)
  const where = whereOf(url, run)
  const detail = live.value
  const show = (next: string) => selection.pickDiff({ run: run.key, url: next })
  const [at, setAt] = useState<At>(NOWHERE)
  const steps = useRef<Steps | null>(null)
  const review = where?.review ? run.final_reviews.find((r) => r.name === where.review) : undefined
  return (
    <div data-slot="diff" className="flex h-full min-h-0 flex-col [container-type:inline-size]">
      <Sources run={run} url={url} where={where} detail={detail} picked={picked} at={detail?.available ? at : NOWHERE} steps={steps} onShow={show} />
      {review?.outdated && (
        <p className="m-0 border-b border-rule px-3 py-1.5 mono-meta text-warn-ink">
          {review.merged_since.length
            ? `Merged after this review read it: ${review.merged_since.join(', ')}.`
            : 'Tasks merged after this review read it.'}
        </p>
      )}
      {!detail ? (
        <Say busy={live.loading} alert={!!live.error}>
          {live.error ? `forge-ui could not read this diff: ${live.error}.` : 'Reading the diff.'}
        </Say>
      ) : !detail.available ? (
        <NoDiff run={run} detail={detail} task={where?.task ?? null} onShow={show} />
      ) : (
        <DiffView key={url} url={url} detail={detail} pick={pick} onReached={(seq) => selection.reachedDiff(seq)} onAt={setAt} ref={steps} />
      )}
    </div>
  )
}

// NoDiff says why there is nothing to read, and offers the changes that merged last.
function NoDiff({ run, detail, task, onShow }: { run: RunDetail; detail: DiffDetail; task: string | null; onShow: (url: string) => void }) {
  const { title, text } = noDiff(
    detail,
    run.tasks.find((t) => t.id === task),
  )
  const other = lastMerged(run, task)
  return (
    <Empty>
      <EmptyIcon name="split" />
      <EmptyTitle>{title}</EmptyTitle>
      <EmptyDescription>{text}</EmptyDescription>
      {other && (
        <EmptyContent>
          <Button size="sm" onClick={() => onShow(diffURL.task(run.key, other))}>
            Show {other}'s changes
          </Button>
        </EmptyContent>
      )}
      <Warnings detail={detail} />
    </Empty>
  )
}

// Where the reader is in a diff: the file in view of how many, and the finding gone to last (-1 for none).
interface At {
  path: string
  file: number
  files: number
  finding: number
  findings: number
}
const NOWHERE: At = { path: '', file: 0, files: 0, finding: -1, findings: 0 }

interface Steps {
  file(step: 1 | -1): void
  finding(step: 1 | -1): void
}

// ---- the source bar

const WHICH: Record<string, string> = {
  current: 'Latest attempt',
  prev: 'The attempt before',
  committed: 'As committed',
  existing: 'Changes found before the run',
}

function sourceLabel(source: DiffSource): string {
  const words = WHICH[source.id] ?? source.label.charAt(0).toUpperCase() + source.label.slice(1)
  return [words, source.verdict, WHICH[source.id] ? source.label : null].filter(Boolean).join(' · ')
}

function reviewLabel(review: FinalReviewSummary, now: number): string {
  return [review.published ? 'published' : null, review.verdict ?? review.state, clock(review.at, now)].filter(Boolean).join(' · ')
}

function Sources({
  run,
  url,
  where,
  detail,
  picked,
  at,
  steps,
  onShow,
}: {
  run: RunDetail
  url: string
  where: DiffWhere | null
  detail: DiffDetail | undefined
  picked: string | null
  at: At
  steps: { readonly current: Steps | null }
  onShow: (url: string) => void
}) {
  const finals = reviewsOf(run, 'final')
  const integrations = reviewsOf(run, 'integration')
  const kind: DiffKind = where?.kind ?? 'task'
  const options: { value: DiffKind; label: string }[] = []
  if (finals.length) options.push({ value: 'final', label: 'Final result' })
  if (integrations.length) options.push({ value: 'integration', label: 'Integration branch' })
  if (run.tasks.length) options.push({ value: 'task', label: 'By task' })
  const choose = (next: DiffKind) => {
    if (next === kind) return
    if (next === 'task') {
      const task = taskFor(run, picked)
      if (task) onShow(diffURL.task(run.key, task))
      return
    }
    const review = next === 'final' ? bestReview(finals) : integrations[0]
    if (review) onShow(diffURL.review(run.key, review.name))
  }
  const reviews = kind === 'final' ? finals : kind === 'integration' ? integrations : []
  // The diff this answer is: a task's which, else an execution's or a review's name.
  const current = detail ? (detail.source.kind === 'task' ? (detail.source.which ?? 'current') : detail.source.id) : null
  const others = detail?.sources.filter((s) => s.url) ?? []
  const now = useNow(60_000)
  const placed = usePlaced('diff.toolbar', { project: repoOf(run) ?? '', run: run.key, task: where?.task ?? '', file: at.path })
  return (
    <Bar>
      {options.length > 1 && <Choices label="Diff source" value={kind} options={options} onChange={choose} />}
      {reviews.length > 1 && (
        <NativeSelect
          size="sm"
          aria-label="Review"
          value={where?.review ?? ''}
          onChange={(event) => onShow(diffURL.review(run.key, event.target.value))}
        >
          {reviews.map((review) => (
            <NativeSelectOption key={review.name} value={review.name}>
              {reviewLabel(review, now)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
      {kind === 'task' && (
        <NativeSelect size="sm" aria-label="Task" value={where?.task ?? ''} onChange={(event) => onShow(diffURL.task(run.key, event.target.value))}>
          {!where?.task && <NativeSelectOption value="">—</NativeSelectOption>}
          {run.tasks.map((task) => (
            <NativeSelectOption key={task.id} value={task.id}>
              {task.id}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
      {kind === 'task' && current && others.length > 1 && others.some((s) => s.id === current) && (
        <NativeSelect
          size="sm"
          className="max-w-[210px]"
          aria-label="Which diff"
          value={current}
          onChange={(event) => {
            const next = others.find((s) => s.id === event.target.value)?.url
            if (next && next !== url) onShow(next)
          }}
        >
          {others.map((source) => (
            <NativeSelectOption key={source.id} value={source.id}>
              {sourceLabel(source)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
      <span className="flex-1" />
      {at.path && <OpenWith file={at.path} project={repoOf(run) ?? undefined} run={run.key} task={(kind === 'task' && where?.task) || undefined} />}
      <PieceKeys placed={placed} />
      {at.files > 1 && <Stepper what="file" at={at.file} of={at.files} keys={['p', 'n']} onStep={(step) => steps.current?.file(step)} />}
      {at.findings > 0 && <Stepper what="finding" at={at.finding} of={at.findings} keys={['k', 'j']} onStep={(step) => steps.current?.finding(step)} />}
    </Bar>
  )
}

// Stepper goes through a diff's files or its findings, one at a time, and says which of how many is in view.
function Stepper({ what, at, of, keys, onStep }: { what: string; at: number; of: number; keys: [string, string]; onStep: (step: 1 | -1) => void }) {
  const many = of === 1 ? what : `${what}s`
  return (
    <span role="group" aria-label={`The ${what}s of this diff`} className="inline-flex flex-none items-center">
      <span className="mr-1 mono-meta text-muted-foreground">{at < 0 ? `${of} ${many}` : `${what} ${at + 1} of ${of}`}</span>
      <Tip label={`Previous ${what}`} shortcut={keys[0]}>
        <Button variant="ghost" size="icon-sm" disabled={at === 0} aria-label={`Previous ${what}`} onClick={() => onStep(-1)}>
          <Icon name="chev-l" size={13} />
        </Button>
      </Tip>
      <Tip label={`Next ${what}`} shortcut={keys[1]}>
        <Button variant="ghost" size="icon-sm" disabled={at === of - 1} aria-label={`Next ${what}`} onClick={() => onStep(1)}>
          <Icon name="chev-r" size={13} />
        </Button>
      </Tip>
    </span>
  )
}

// ---- the diff itself

interface Spot {
  file: number
  finding: string | null
  jump: number // grows each time the view should scroll to the spot
}

function estimate(row: DiffRow): number {
  switch (row.kind) {
    case 'line':
      return 20
    case 'hunk':
      return 28
    case 'file':
      return 34
    case 'finding':
      return 96
    default:
      return 24
  }
}

interface DiffViewProps {
  url: string
  detail: DiffDetail
  pick: DiffPick | null
  onReached: (seq: number) => void
  onAt: (at: At) => void
  ref: Ref<Steps>
}

function DiffView({ url, detail, pick, onReached, onAt, ref }: DiffViewProps) {
  const model = useMemo(() => diffModel(detail), [detail])
  const scroller = useRef<HTMLDivElement>(null)
  const [spot, setSpot] = useState<Spot>({ file: 0, finding: null, jump: 0 })
  const virtual = model.rows.length > VIRTUAL_OVER
  // TanStack Virtual's instance changes in place, so the compiler leaves this component alone.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: virtual ? model.rows.length : 0,
    getScrollElement: () => scroller.current,
    estimateSize: (index) => estimate(model.rows[index]),
    overscan: 24,
  })

  // A place another panel opened the diff at: go there once, now that the diff is here.
  const [taken, setTaken] = useState(0)
  if (pick && pick.seq !== taken && (pick.file !== null || pick.finding !== null)) {
    setTaken(pick.seq)
    const place = placeOf(model, detail.files, pick)
    if (place) setSpot({ ...place, jump: spot.jump + 1 })
  }
  useEffect(() => {
    if (pick && pick.seq === taken) onReached(pick.seq)
  }, [pick, taken, onReached])

  const target = spot.finding !== null ? model.findingRow.get(spot.finding) : model.fileRow[spot.file]
  useEffect(() => {
    if (spot.jump === 0 || target === undefined) return
    if (virtual) {
      virtualizer.scrollToIndex(target, { align: 'start' })
      return
    }
    const box = scroller.current
    const row = box?.querySelector<HTMLElement>(`[data-index="${target}"]`)
    if (box && row) box.scrollTop = Math.max(0, row.offsetTop - 4)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- only when a key or a pick moved the spot
  }, [spot.jump])

  const goFile = (to: number) => {
    if (!detail.files.length) return
    const file = Math.max(0, Math.min(detail.files.length - 1, to))
    setSpot({ file, finding: null, jump: spot.jump + 1 })
  }
  const goFinding = (step: 1 | -1) => {
    const list = model.findings
    if (!list.length) return
    let index = spot.finding !== null ? list.findIndex((f) => f.id === spot.finding) : -1
    if (index < 0) {
      // From the file in view: the first finding at or after its header, or the last before it.
      const from = model.fileRow[spot.file] ?? 0
      const rows = list.map((f) => model.findingRow.get(f.id) ?? 0)
      index = step > 0 ? rows.findIndex((row) => row >= from) : rows.findLastIndex((row) => row < from)
      if (index < 0) index = step > 0 ? list.length - 1 : 0
    } else {
      index = Math.max(0, Math.min(list.length - 1, index + step))
    }
    const finding = list[index]
    const row = model.findingRow.get(finding.id) ?? 0
    setSpot({ file: model.rows[row].file ?? spot.file, finding: finding.id, jump: spot.jump + 1 })
  }

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.altKey || event.ctrlKey || event.metaKey) return
    if ((event.target as HTMLElement).closest('input, select, textarea, [contenteditable="true"]')) return
    switch (event.key) {
      case 'n':
        goFile(spot.file + 1)
        break
      case 'p':
        goFile(spot.file - 1)
        break
      case 'j':
        goFinding(1)
        break
      case 'k':
        goFinding(-1)
        break
      default:
        return
    }
    event.preventDefault()
  }

  // The file in view follows the scroll, so n and p go on from where the reader is.
  const frame = useRef(0)
  const onScroll = () => {
    cancelAnimationFrame(frame.current)
    frame.current = requestAnimationFrame(() => {
      const top = topRow(scroller.current, virtual ? virtualizer.getVirtualItems() : null)
      if (top === null) return
      // At its end the diff scrolls no further: a file one went to there is the one in view, though it is not at the top.
      if (model.fileRow[spot.file] > top && atEnd(scroller.current)) return
      const file = model.rows[top]?.file
      if (file !== null && file !== undefined && file !== spot.file) setSpot((s) => ({ ...s, file }))
    })
  }
  useEffect(() => () => cancelAnimationFrame(frame.current), [])

  const files = detail.files
  const shown = files[spot.file] ? pathOf(files[spot.file]) : ''
  const counted = model.findings.length
  const findingAt = spot.finding === null ? -1 : model.findings.findIndex((finding) => finding.id === spot.finding)
  useEffect(
    () => onAt({ path: shown, file: spot.file, files: files.length, finding: findingAt, findings: counted }),
    [onAt, shown, spot.file, files.length, findingAt, counted],
  )
  useImperativeHandle(ref, () => ({ file: (step) => goFile(spot.file + step), finding: goFinding }))
  const label = `Diff of ${files.length} ${files.length === 1 ? 'file' : 'files'}${counted ? `, ${counted} ${counted === 1 ? 'finding' : 'findings'}` : ''}`
  const draw = (row: DiffRow) => <Row row={row} file={row.file !== null ? files[row.file] : undefined} model={model} spot={spot} first={row === model.rows[0]} />
  return (
    <div className="flex min-h-0 flex-1" onKeyDown={onKeyDown}>
      <nav aria-label="Changed files" className="w-[clamp(170px,26%,260px)] flex-none overflow-auto border-r border-rule [@container(max-width:760px)]:hidden">
        <ul className="m-0 list-none p-0">
          {files.map((file, i) => (
            <li key={i}>
              <button
                type="button"
                aria-current={i === spot.file || undefined}
                onClick={() => goFile(i)}
                className={cn(
                  'flex w-full cursor-pointer items-center gap-1.5 border-0 border-b border-rule bg-transparent px-2.5 py-1.5 text-left outline-none hover:bg-module-2 focus-visible:bg-module-2 focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset',
                  i === spot.file && 'bg-module-2 shadow-[inset_0_0_0_1px_var(--fd-rule-2)]',
                )}
              >
                <PathName path={pathOf(file)} stacked className={cn('flex-1', i === spot.file ? 'text-ink-strong' : 'text-ink-2')} />
                {model.count[i] > 0 && (
                  <span
                    className={cn('rounded-small border border-rule-2 px-1 font-mono text-[11px]', TONE[model.worst[i] ?? 'P3'])}
                    aria-label={`${model.count[i]} ${model.count[i] === 1 ? 'finding' : 'findings'}`}
                  >
                    {model.count[i]}
                  </span>
                )}
                <span className="font-mono text-[11px] text-add-ink">+{file.additions}</span>
                <span className="font-mono text-[11px] text-del-ink">−{file.deletions}</span>
              </button>
            </li>
          ))}
        </ul>
      </nav>
      <div
        ref={scroller}
        role="region"
        aria-label={label}
        tabIndex={0}
        data-scroll-key={url}
        onScroll={onScroll}
        className="relative min-w-0 flex-1 overflow-auto bg-field pb-1 outline-offset-[-2px]"
      >
        {!files.length && !model.findings.length && <Say>This diff changes nothing.</Say>}
        {detail.truncated && <p className="m-0 px-3 py-1 mono-meta text-warn-ink">forge-ui cut this diff short: it reads at most 8 MiB and 300 files.</p>}
        {virtual ? (
          <div className="relative w-full" style={{ height: virtualizer.getTotalSize() }}>
            {virtualizer.getVirtualItems().map((item) => (
              <div
                key={model.rows[item.index].key}
                data-index={item.index}
                ref={virtualizer.measureElement}
                className="absolute top-0 left-0 w-full"
                style={{ transform: `translateY(${item.start}px)` }}
              >
                {draw(model.rows[item.index])}
              </div>
            ))}
          </div>
        ) : (
          model.rows.map((row, i) => (
            <div key={row.key} data-index={i}>
              {draw(row)}
            </div>
          ))
        )}
        <Warnings detail={detail} />
      </div>
    </div>
  )
}

function Warnings({ detail }: { detail: DiffDetail }) {
  if (!detail.warnings.length) return null
  return (
    <details className="mx-3 my-2 mono-meta text-muted-foreground">
      <summary className="cursor-pointer">forge-ui's reader warnings ({detail.warnings.length})</summary>
      <pre className="m-0 mt-1 whitespace-pre-wrap">{detail.warnings.join('\n')}</pre>
    </details>
  )
}

const atEnd = (box: HTMLDivElement | null) => !!box && box.scrollTop + box.clientHeight >= box.scrollHeight - 2

// topRow is the first row in view: from TanStack's items, else from the drawn rows' offsets.
function topRow(box: HTMLDivElement | null, items: { index: number; end: number }[] | null): number | null {
  if (!box) return null
  const top = box.scrollTop + 4
  if (items) return items.find((item) => item.end > top)?.index ?? null
  const rows = box.querySelectorAll<HTMLElement>(':scope > [data-index]')
  let low = 0
  let high = rows.length - 1
  let found: number | null = null
  while (low <= high) {
    const mid = (low + high) >> 1
    if (rows[mid].offsetTop + rows[mid].offsetHeight > top) {
      found = mid
      high = mid - 1
    } else low = mid + 1
  }
  return found === null ? null : Number(rows[found].dataset.index)
}

const SIGN_CLASS = {
  '+': 'bg-add text-add-ink',
  '-': 'bg-del text-del-ink',
  ' ': 'text-ink-2',
  '\\': 'text-muted-foreground italic',
} as const

const STATUS_WORD: Record<string, string> = { added: 'new file', deleted: 'deleted', renamed: 'renamed', copied: 'copied' }

function Row({ row, file, model, spot, first }: { row: DiffRow; file: DiffFile | undefined; model: DiffModel; spot: Spot; first: boolean }) {
  switch (row.kind) {
    case 'file':
      return <FileHead file={file as DiffFile} count={model.count[row.file]} current={row.file === spot.file} first={first} />
    case 'hunk':
      return <div className="px-3 pt-2.5 pb-1 font-mono text-[12px] [overflow-wrap:anywhere] text-muted-foreground">{row.text}</div>
    case 'line':
      return (
        <div data-sign={row.sign} data-line={row.number ?? undefined} className={cn('flex font-mono text-[12.5px] leading-5', SIGN_CLASS[row.sign])}>
          <span aria-hidden className="w-12 flex-none pr-2 text-right text-muted-foreground select-none">
            {row.number ?? ''}
          </span>
          <span aria-hidden className="w-4 flex-none select-none">
            {row.sign === '+' || row.sign === '-' ? row.sign : ''}
          </span>
          <span className="min-w-0 flex-1 pr-3 whitespace-pre-wrap [overflow-wrap:anywhere]">
            {row.sign === '+' && <span className="sr-only">added: </span>}
            {row.sign === '-' && <span className="sr-only">removed: </span>}
            {row.text}
          </span>
        </div>
      )
    case 'finding':
      return <FindingBox finding={row.finding} current={row.finding.id === spot.finding} loose={row.file === null || row.finding.off_diff !== null} />
    default:
      return <div className="px-3 py-1 mono-meta text-muted-foreground">{row.text}</div>
  }
}

// FileHead is a file's name over its lines; the first stands at the top edge, level with the files beside it.
function FileHead({ file, count, current, first }: { file: DiffFile; count: number; current: boolean; first: boolean }) {
  const renamed = file.status === 'renamed' && file.old && file.new && file.old !== file.new
  return (
    <div
      data-file={pathOf(file)}
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-rule bg-panel-head px-3 py-1.5',
        !first && 'mt-1 border-t',
        current && 'shadow-[inset_0_0_0_1px_var(--fd-rule-2)]',
      )}
    >
      <h3 className="m-0 min-w-0 flex-1 font-mono text-[13px] font-semibold [overflow-wrap:anywhere] text-ink-strong">
        {renamed ? `${file.old} → ${file.new}` : pathOf(file)}
      </h3>
      {STATUS_WORD[file.status] && <span className="mono-meta text-muted-foreground">{STATUS_WORD[file.status]}</span>}
      {count > 0 && <span className="mono-meta text-muted-foreground">{count === 1 ? '1 finding' : `${count} findings`}</span>}
      <span className="font-mono text-[12px] text-add-ink">+{file.additions}</span>
      <span className="font-mono text-[12px] text-del-ink">−{file.deletions}</span>
    </div>
  )
}

function FindingBox({ finding, current, loose }: { finding: DiffFinding; current: boolean; loose: boolean }) {
  const words = said(finding)
  const more = finding.text.trim()
  const where = loose ? [finding.location ?? 'no location', finding.off_diff].filter(Boolean).join(' · ') : null
  return (
    <div
      role="note"
      aria-label={`Finding${finding.severity ? ` ${finding.severity}` : ''}: ${words}`}
      aria-current={current || undefined}
      data-finding={finding.id}
      className={cn(
        'my-1.5 mr-3 flex flex-col gap-1 rounded-key border bg-module-2 px-2.5 py-2',
        loose ? 'ml-3' : 'ml-16',
        current ? 'border-ink-2' : 'border-rule-2',
      )}
    >
      <div className="flex items-start gap-2">
        {finding.severity && <Severity p={SEVERITY_INDEX[finding.severity]} className="mt-px flex-none" />}
        <span className="text-[14px] leading-snug font-semibold text-ink-strong">{words}</span>
      </div>
      {more && more !== finding.summary.trim() && (
        <details>
          <summary className="cursor-pointer mono-meta text-muted-foreground">Details</summary>
          <pre className="m-0 mt-1 font-mono text-[12px] whitespace-pre-wrap text-ink-2">{more}</pre>
        </details>
      )}
      <div className="mono-meta text-muted-foreground">
        {[reviewWords(finding.review), finding.status.toLowerCase(), where].filter(Boolean).join(' · ')}
      </div>
    </div>
  )
}
