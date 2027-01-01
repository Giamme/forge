// The diff (E8, board 11 centre): a run's changes as forge-ui serves them, each review finding under the
// line it names, so a reviewer's claim can be checked against the code. It shows the whole run, as it is now
// or as a final review read it, with the tasks that changed each file; or one task (each attempt's diff, and
// the diff each of its reviews read). Changed files by folder on the left, or in the bar where there is no room for them, one
// unified view on the right, where a file folds and a very long one starts folded. The steppers in the bar, and
// the keys n and p, go to the next and previous file; the others, and j and k, to the next and previous finding.
// A long diff draws only the lines in view.
import { useVirtualizer } from '@tanstack/react-virtual'
import { Fragment, useEffect, useImperativeHandle, useMemo, useRef, useState, type KeyboardEvent, type Ref } from 'react'
import { Markdown } from '@/components/forge/markdown'
import { Severity } from '@/components/forge/severity'
import { Shown } from '@/components/forge/shown'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Said } from '@/components/said'
import { Reading, Say } from '@/components/say'
import { WordKey } from '@/components/word-key'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import {
  cutShort,
  defaultDiff,
  DiffDetail,
  diffModel,
  diffURL,
  fileWords,
  foldedFiles,
  foldersOf,
  hasWhole,
  inFolders,
  insteadOf,
  reviewLabel,
  lastMerged,
  noDiff,
  pathOf,
  placeOf,
  reviewWords,
  sizeOf,
  taskDiff,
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
import { FilesAnswer } from '@/lib/files'
import { useOverscan } from '@/lib/finding'
import type { RunDetail, Task } from '@/lib/forge'
import { spelled } from '@/lib/hidden'
import { useRead, useRun } from '@/lib/live'
import { everyTask, findTask, ownName } from '@/lib/parts'
import { reachOf } from '@/lib/reach'
import { allSaid, said, sureWord } from '@/lib/results'
import { fileIn, ownPath, projectOf } from '@/lib/run-repos'
import { verdictLook, verdictOn } from '@/lib/status'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { begun, upper } from '@/lib/words'
import { useDiffPick, usePickToDraw, useSelection } from '@/workbench/context'
import { OpenWith } from '@/workbench/OpenWith'
import { PieceKeys } from '@/workbench/Pieces'
import type { DiffPick } from '@/workbench/selection'
import { usePlaced } from '@/workbench/use-pieces'
import { Bar, Choices } from './library-parts'

// A diff of more rows than this draws only the rows in view.
const VIRTUAL_OVER = 600
const SEVERITY_INDEX = { P0: 0, P1: 1, P2: 2, P3: 3 } as const
const TONE = { P0: 'text-sev-p0', P1: 'text-sev-p1', P2: 'text-sev-p2', P3: 'text-sev-p3' } as const

export default function DiffPanel() {
  const [picked] = usePickToDraw()
  const [pick] = useDiffPick()
  const live = useRun(picked.run)
  const run = live.value
  if (!run) return <Reading what="the run" error={live.error} />
  const mine = pick && pick.run === run.key ? pick : null
  const url = mine?.url ?? defaultDiff(run, picked.task)
  if (!url) return <Say>This run has no task yet, so there is no diff.</Say>
  return <RunDiff run={run} url={url} pick={mine && mine.url === url ? mine : null} picked={picked.task} />
}

function RunDiff({ run, url, pick, picked }: { run: RunDetail; url: string; pick: DiffPick | null; picked: string | null }) {
  const [, selection] = useSelection()
  const [live] = useRead(url, DiffDetail, run.updated)
  const where = whereOf(url, run)
  const detail = useMemo(() => live.value && inFolders(live.value), [live.value])
  const show = (next: string) => selection.pickDiff({ run: run.key, url: next })
  const some = !!detail?.available && detail.files.length + detail.findings.length > 0
  // Which tasks changed each file of the whole.
  const [touched] = useRead(where?.kind === 'run' ? `/api/runs/${run.key}/files` : null, FilesAnswer, run.updated)
  const authors = useMemo<Authors | null>(() => {
    if (where?.kind !== 'run' || !touched.value) return null
    const by = new Map(touched.value.files.map((file) => [file.path, file.touched_by]))
    return { of: (path) => by.get(path) ?? [], onOpen: (task, path) => selection.pickDiff({ run: run.key, url: diffURL.task(run.key, task), file: ownPath(run.repos, path) }) }
  }, [where?.kind, touched.value, selection, run.key, run.repos])
  const [at, setAt] = useState<At>(NOWHERE)
  const steps = useRef<Steps | null>(null)
  const review = where?.review ? run.final_reviews.find((r) => r.name === where.review) : undefined
  // The whole is read from the repository, a task's changes are not: where that has moved, the page opens at the picked
  // task's, or at the ones that merged last. Asked for the whole, it says why there is none.
  const merged = findTask(run, picked)?.merged_at ? picked : lastMerged(run, null)
  const instead = !pick && where?.kind === 'run' && live.value?.available === false ? merged : null
  if (instead) return <RunDiff key={instead} run={run} url={taskDiff(run, instead)} pick={null} picked={instead} />
  return (
    <div data-slot="diff" className="flex h-full min-h-0 flex-col [container-type:inline-size]">
      <Sources run={run} url={url} where={where} detail={detail} picked={picked} at={some ? at : NOWHERE} steps={steps} onShow={show} />
      {review?.outdated && (
        <p className="m-0 border-b border-rule px-3 py-1.5 mono-meta text-warn-ink">
          {review.merged_since.length
            ? `Merged after this review read it: ${review.merged_since.join(', ')}.`
            : 'Tasks merged after this review read it.'}
        </p>
      )}
      {!detail ? (
        <Reading what="the diff" error={live.error} />
      ) : !some ? (
        <NoDiff run={run} detail={detail} task={where?.task ?? null} onShow={show} />
      ) : (
        <DiffView key={url} url={url} detail={detail} authors={authors} pick={pick} onReached={(seq) => selection.reachedDiff(seq)} onAt={setAt} ref={steps} />
      )}
    </div>
  )
}

// Authors is who changed a file of the whole run: its tasks, each with its own changes one press away.
interface Authors {
  of: (path: string) => string[]
  onOpen: (task: string, path: string) => void
}

// NoDiff says why there is nothing to read, and offers what can be read instead.
function NoDiff({ run, detail, task, onShow }: { run: RunDetail; detail: DiffDetail; task: string | null; onShow: (url: string) => void }) {
  const { title, text } = noDiff(
    detail,
    findTask(run, task),
    hasWhole(run),
  )
  const others = insteadOf(run, task)
  return (
    <Empty>
      <EmptyIcon name="split" />
      <EmptyTitle>{title}</EmptyTitle>
      <EmptyDescription>{text}</EmptyDescription>
      {others.length > 0 && (
        <EmptyContent>
          {others.map((other) => (
            <Button key={other} size="sm" variant="outline" onClick={() => onShow(taskDiff(run, other))}>
              Show {ownName(other)}'s changes
            </Button>
          ))}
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
  toFile(file: number): void
  finding(step: 1 | -1): void
}

// ---- the source bar

const WHICH: Record<string, string> = {
  current: 'Latest try',
  prev: 'The try before',
  committed: 'As committed',
  existing: 'Changes found before the run',
}

// sourceLabel names one of a task's diffs: "Latest try", or "Try 1 as reviewed · asks for changes".
function sourceLabel(source: DiffSource, task?: Task): string {
  if (WHICH[source.id]) return WHICH[source.id]
  const words = source.attempt ? `Try ${source.attempt} as ${source.kind === 'shadow' ? 'a second reviewer read it' : 'reviewed'}` : source.label.charAt(0).toUpperCase() + source.label.slice(1)
  const verdict = (source.kind !== 'shadow' && task && verdictOn(task, source.attempt ?? null)) || source.verdict
  return [words, verdict && verdictLook(verdict).word].filter(Boolean).join(' · ')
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
  const kind: DiffKind = where?.kind ?? 'task'
  const whole = hasWhole(run)
  const options: { value: DiffKind; label: string }[] = []
  if (whole || kind === 'run') options.push({ value: 'run', label: 'Whole run' })
  if (run.tasks.length) options.push({ value: 'task', label: 'By task' })
  const choose = (next: DiffKind) => {
    if (next === kind) return
    const task = next === 'task' ? taskFor(run, picked) : null
    if (task) onShow(taskDiff(run, task))
    else if (next === 'run') onShow(diffURL.run(run.key))
  }
  const reviews = kind === 'run' ? run.final_reviews : []
  // The diff this answer is: a task's which, else an execution's or a review's name.
  const current = detail ? (detail.source.kind === 'task' ? (detail.source.which ?? 'current') : detail.source.id) : null
  const others = detail?.sources.filter((s) => s.url) ?? []
  const now = useNow(60_000)
  // Where the file in view is: the paths of a task's changes are its own project's.
  const task = (kind === 'task' && where?.task) || undefined
  const place = task ? { project: projectOf(run, task), file: at.path } : fileIn(run, at.path)
  const placed = usePlaced('diff.toolbar', { project: place.project, run: run.key, task: where?.task ?? '', file: place.file })
  return (
    <Bar>
      {options.length > 1 && <Choices label="Diff source" value={kind} options={options} onChange={choose} />}
      {reviews.length > 0 && (
        <NativeSelect
          size="sm"
          className="max-w-[260px]"
          aria-label="As of"
          value={where?.review ?? ''}
          onChange={(event) => onShow(event.target.value ? diffURL.review(run.key, event.target.value) : diffURL.run(run.key))}
        >
          {whole && <NativeSelectOption value="">As it is now</NativeSelectOption>}
          {reviews.map((review) => (
            <NativeSelectOption key={review.name} value={review.name}>
              {reviewLabel(review, now)}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
      {kind === 'task' && (
        <NativeSelect size="sm" aria-label="Task" value={where?.task ?? ''} onChange={(event) => onShow(taskDiff(run, event.target.value))}>
          {!where?.task && <NativeSelectOption value="">—</NativeSelectOption>}
          {everyTask(run.tasks).map((task) => (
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
              {sourceLabel(source, findTask(run, where?.task ?? null))}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      )}
      <span className="flex-1" />
      {at.path && <OpenWith file={place.file} project={place.project || undefined} run={run.key} task={task} />}
      <PieceKeys placed={placed} />
      {detail?.available && <Counts {...sizeOf(detail.files)} />}
      {/* Where there is no room for the list of the files, they are picked here. */}
      {at.files > 1 && detail && (
        <span className="hidden min-w-0 [@container(max-width:600px)]:inline-flex">
          <NativeSelect size="sm" aria-label="File" className="max-w-[200px] font-mono" value={at.file} onChange={(event) => steps.current?.toFile(Number(event.target.value))}>
            {detail.files.map((file, i) => (
              <NativeSelectOption key={pathOf(file)} value={i}>
                {spelled(pathOf(file))}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        </span>
      )}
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
      <span className="mr-1 mono-meta text-muted-foreground">{at < 0 ? `${of} ${many}` : `${upper(what)} ${at + 1} of ${of}`}</span>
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

// Counts is how many lines are added, and how many removed, each only when some are.
function Counts({ additions, deletions, className }: { additions: number; deletions: number; className?: string }) {
  if (!additions && !deletions) return null
  return (
    <span className={cn('inline-flex flex-none gap-1.5 mono-meta', className)}>
      {additions > 0 && <span className="text-add-ink">+{additions.toLocaleString('en')}</span>}
      {deletions > 0 && <span className="text-del-ink">−{deletions.toLocaleString('en')}</span>}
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
    case 'odd':
      return 48
    default:
      return 32
  }
}

// How high the name of the file in view stands over its lines, once its own header is out of sight.
const NAME_HIGH = 32

interface DiffViewProps {
  url: string
  detail: DiffDetail
  authors: Authors | null
  pick: DiffPick | null
  onReached: (seq: number) => void
  onAt: (at: At) => void
  ref: Ref<Steps>
}

function DiffView({ url, detail, authors, pick, onReached, onAt, ref }: DiffViewProps) {
  const [byHand, setByHand] = useState<Record<string, boolean>>({}) // the files folded (true) or opened, by path
  const folded = useMemo(() => foldedFiles(detail, byHand), [detail, byHand])
  const model = useMemo(() => diffModel(detail, folded), [detail, folded])
  const scroller = useRef<HTMLDivElement>(null)
  const [spot, setSpot] = useState<Spot>({ file: 0, finding: null, jump: 0 })
  const [past, setPast] = useState(false) // the header of the file in view is out of sight, above
  const virtual = model.rows.length > VIRTUAL_OVER
  // TanStack Virtual's instance changes in place, so the compiler leaves this component alone.
  // eslint-disable-next-line react-hooks/incompatible-library
  const virtualizer = useVirtualizer({
    count: virtual ? model.rows.length : 0,
    getScrollElement: () => scroller.current,
    getItemKey: (index) => model.rows[index].key,
    estimateSize: (index) => estimate(model.rows[index]),
    scrollPaddingStart: spot.finding === null ? 0 : NAME_HIGH + 4,
    overscan: useOverscan(model.rows.length, 24),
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
    if (box && row) box.scrollTop = Math.max(0, row.offsetTop - (spot.finding === null ? 0 : NAME_HIGH + 4))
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
      const items = virtual ? virtualizer.getVirtualItems() : null
      const top = rowAt(scroller.current, items, 4)
      if (top === null) return
      const file = model.rows[top]?.file
      // The name stands over the lines as long as the next file's header does not come under it.
      const under = rowAt(scroller.current, items, NAME_HIGH + 4)
      setPast(file !== null && file !== undefined && top > model.fileRow[file] && under !== null && model.rows[under]?.file === file)
      // At its end the diff scrolls no further: a file one went to there is the one in view, though it is not at the top.
      if (model.fileRow[spot.file] > top && atEnd(scroller.current)) return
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
  useImperativeHandle(ref, () => ({ file: (step) => goFile(spot.file + step), toFile: goFile, finding: goFinding }))
  const label = `Diff of ${files.length} ${files.length === 1 ? 'file' : 'files'}${counted ? `, ${counted} ${counted === 1 ? 'finding' : 'findings'}` : ''}`
  const fold = (file: number, on: boolean) => {
    setByHand((held) => ({ ...held, [pathOf(files[file])]: on }))
    // A file folded from the middle of its lines: its header comes back in view, not the file after it.
    if (on) setSpot({ file, finding: null, jump: spot.jump + 1 })
  }
  const draw = (row: DiffRow) => (
    <Row row={row} file={row.file !== null ? files[row.file] : undefined} model={model} authors={authors} spot={spot} first={row === model.rows[0]} folded={row.file !== null && folded.has(row.file)} onFold={fold} />
  )
  const cut = cutShort(detail)
  return (
    <div className="flex min-h-0 flex-1" onKeyDown={onKeyDown}>
      {files.length > 1 && <FileList files={files} model={model} current={spot.file} onGo={goFile} />}
      <div
        ref={scroller}
        role="region"
        aria-label={label}
        tabIndex={0}
        data-scroll-key={url}
        onScroll={onScroll}
        className="relative min-w-0 flex-1 overflow-auto bg-field pb-1 outline-offset-[-2px]"
      >
        {past && files[spot.file] && (
          <div aria-hidden data-slot="diff-name" className="sticky top-0 z-10 h-0">
            <div className="flex items-center gap-3 border-b border-rule bg-panel-head px-3" style={{ height: NAME_HIGH }}>
              <span className="min-w-0 flex-1 truncate font-mono text-[12.5px] font-semibold text-ink-strong">{spelled(shown)}</span>
              <Counts {...files[spot.file]} />
            </div>
          </div>
        )}
        {cut && <p className="m-0 px-3 py-1.5 text-body text-warn-ink">{cut}</p>}
        {files.length > 1 && model.odd.length > 0 && <OddFiles files={files} odd={model.odd} onGo={goFile} />}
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

// FileList is the diff's files, each folder's together, with their findings and how much of them changed.
function FileList({ files, model, current, onGo }: { files: DiffFile[]; model: DiffModel; current: number; onGo: (file: number) => void }) {
  const list = useRef<HTMLElement>(null)
  // The file in view stays in sight here too, while one reads down the diff.
  useEffect(() => {
    const box = list.current
    const row = box?.querySelector<HTMLElement>('[aria-current]')
    if (!box || !row) return
    const [from, to] = [row.offsetTop - 28, row.offsetTop + row.offsetHeight + 28]
    if (from < box.scrollTop) box.scrollTop = Math.max(0, from)
    else if (to > box.scrollTop + box.clientHeight) box.scrollTop = to - box.clientHeight
  }, [current])
  return (
    <nav ref={list} aria-label="Changed files" className="relative w-[clamp(176px,27%,280px)] flex-none overflow-auto border-r border-rule p-1.5 [@container(max-width:600px)]:hidden">
      {foldersOf(files).map(({ folder, files: here }) => (
        <div key={folder} className="[&+&]:mt-2">
          {folder && (
            <p title={spelled(folder)} className="m-0 truncate px-1.5 pb-0.5 text-left mono-code text-muted-foreground [direction:rtl]">
              <bdi dir="ltr">{spelled(folder.slice(0, -1))}</bdi>
            </p>
          )}
          <ul className="m-0 list-none p-0" aria-label={folder ? `In ${spelled(folder.slice(0, -1))}` : undefined}>
            {here.map((i) => (
              <li key={i}>
                <button
                  type="button"
                  aria-current={i === current || undefined}
                  title={spelled(pathOf(files[i]))}
                  onClick={() => onGo(i)}
                  className={cn(
                    'flex h-7 w-full cursor-pointer items-center gap-1.5 rounded-key border-0 bg-transparent px-1.5 text-left text-ink-2 outline-none hover:bg-module-2 focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset',
                    i === current && 'bg-module-2 text-ink-strong shadow-[inset_0_0_0_1px_var(--fd-rule-2)]',
                  )}
                >
                  <span className="min-w-0 flex-1 truncate font-mono text-[12.5px]">{spelled(pathOf(files[i]).slice(folder.length))}</span>
                  {model.odd.includes(i) && (
                    <span className="flex-none text-warn-ink">
                      <Icon name="eye" size={13} />
                      <span className="sr-only">, letters that do not show or look like others</span>
                    </span>
                  )}
                  {model.count[i] > 0 && (
                    <span
                      className={cn('flex-none rounded-small border border-rule-2 px-1 text-[11px] tabular-nums', TONE[model.worst[i] ?? 'P3'])}
                      aria-label={`${model.count[i]} ${model.count[i] === 1 ? 'finding' : 'findings'}`}
                    >
                      {model.count[i]}
                    </span>
                  )}
                  <Counts {...files[i]} />
                </button>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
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

// rowAt is the row that far under the top edge: from TanStack's items, else from the drawn rows' offsets.
function rowAt(box: HTMLDivElement | null, items: { index: number; end: number }[] | null, down: number): number | null {
  if (!box) return null
  const top = box.scrollTop + down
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

interface RowProps {
  row: DiffRow
  file: DiffFile | undefined
  model: DiffModel
  authors: Authors | null
  spot: Spot
  first: boolean
  folded: boolean
  onFold: (file: number, on: boolean) => void
}

function Row({ row, file, model, authors, spot, first, folded, onFold }: RowProps) {
  switch (row.kind) {
    case 'file':
      return <FileHead file={file as DiffFile} authors={authors} count={model.count[row.file]} current={row.file === spot.file} first={first} folded={folded} onFold={(on) => onFold(row.file, on)} />
    case 'folded':
      return (
        <div className="flex items-center gap-3 px-3 py-1.5 text-body text-muted-foreground">
          {row.lines.toLocaleString('en')} {row.lines === 1 ? 'line' : 'lines'}
          <Button size="sm" variant="ghost" onClick={() => onFold(row.file, false)}>
            Show {row.lines === 1 ? 'it' : 'them'}
          </Button>
        </div>
      )
    case 'odd':
      return (
        <p role="note" className="m-0 flex items-start gap-2 px-3 py-1.5 text-body text-warn-ink">
          <Icon name="eye" size={14} className="mt-[3px] flex-none" />
          {row.text}
        </p>
      )
    case 'hunk':
      return (
        <div className="px-3 pt-2.5 pb-1 font-mono text-[12px] [overflow-wrap:anywhere] text-muted-foreground">
          <Shown text={row.text} />
        </div>
      )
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
            <Shown text={row.text} />
          </span>
        </div>
      )
    case 'finding':
      return <FindingBox finding={row.finding} current={row.finding.id === spot.finding} loose={row.file === null || row.finding.off_diff !== null} />
    default:
      return <div className="px-3 py-1 mono-meta text-muted-foreground">{row.text}</div>
  }
}

const SOME = 3 // files that are named, of the ones with letters that do not show

// OddFiles says over a change of several files which of them have letters that are not what they look like: one of
// sixty is easy to pass by.
function OddFiles({ files, odd, onGo }: { files: DiffFile[]; odd: number[]; onGo: (file: number) => void }) {
  const more = odd.length - SOME
  return (
    <p className="m-0 flex items-start gap-2 border-b border-rule px-3 py-1.5 text-body text-warn-ink">
      <Icon name="eye" size={14} className="mt-[3px] flex-none" />
      <span>
        Letters that do not show, or look like others, are in{' '}
        {odd.slice(0, SOME).map((i, n) => (
          <Fragment key={i}>
            {n > 0 && (more <= 0 && n === odd.length - 1 ? ' and ' : ', ')}
            <WordKey onClick={() => onGo(i)} title={spelled(pathOf(files[i]))} className="mono-code">
              {spelled(pathOf(files[i]).split('/').at(-1) ?? '')}
            </WordKey>
          </Fragment>
        ))}
        {more > 0 && ` and ${more} more`}.
      </span>
    </p>
  )
}

// FileHead is a file's name over its lines, which it folds; the first stands at the top edge.
function FileHead({ file, authors, count, current, first, folded, onFold }: { file: DiffFile; authors: Authors | null; count: number; current: boolean; first: boolean; folded: boolean; onFold: (on: boolean) => void }) {
  const renamed = file.status === 'renamed' && file.old && file.new && file.old !== file.new
  const path = pathOf(file)
  const name = (
    <span className="min-w-0 [overflow-wrap:anywhere]">
      <Shown text={renamed ? `${file.old} → ${file.new}` : path} />
    </span>
  )
  const tasks = authors?.of(path) ?? []
  const words = fileWords(file)
  return (
    <div
      data-file={path}
      className={cn(
        'flex flex-wrap items-center gap-x-3 gap-y-0.5 border-b border-rule bg-panel-head py-1.5 pr-3 pl-1.5',
        !first && 'mt-1 border-t',
        current && 'shadow-[inset_0_0_0_1px_var(--fd-tile-line)]',
      )}
    >
      <h2 className="m-0 flex min-w-0 flex-[1_1_160px] font-mono text-[13px] font-semibold text-ink-strong">
        {file.hunks.length ? (
          <button
            type="button"
            aria-expanded={!folded}
            onClick={() => onFold(!folded)}
            className="-ml-1 flex min-w-0 cursor-pointer items-start gap-1 rounded-small border-0 bg-transparent px-1 py-0 text-left outline-none hover:bg-key-hover focus-visible:ring-2 focus-visible:ring-route"
          >
            <Icon name={folded ? 'chev-r' : 'chev-d'} size={13} className="mt-[3px] flex-none text-muted-foreground" />
            {name}
          </button>
        ) : (
          <span className="flex min-w-0 pl-[17px]">{name}</span>
        )}
      </h2>
      {tasks.length > 0 && (
        <span className="flex min-w-0 flex-wrap items-center gap-x-1.5 mono-meta text-muted-foreground">
          <span className="sr-only">Changed by</span>
          {tasks.map((task) => (
            <WordKey key={task} title={`Show only what ${task} changed`} onClick={() => authors?.onOpen(task, path)} className="mono-code">
              {task}
            </WordKey>
          ))}
        </span>
      )}
      {words && <span className="mono-meta text-muted-foreground">{upper(words)}</span>}
      {count > 0 && <span className="mono-meta text-muted-foreground">{count === 1 ? '1 finding' : `${count} findings`}</span>}
      <Counts additions={file.additions} deletions={file.deletions} />
    </div>
  )
}

function FindingBox({ finding, current, loose }: { finding: DiffFinding; current: boolean; loose: boolean }) {
  const words = said(finding)
  const all = allSaid(finding)
  const where = loose ? [finding.location ?? 'no location', finding.off_diff].filter(Boolean).join(' · ') : null
  const reach = finding.review.kind === 'final' ? reachOf(finding) : undefined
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
        <Severity p={finding.severity ? SEVERITY_INDEX[finding.severity] : null} className="mt-px flex-none" />
        <span className="text-[14px] leading-snug font-semibold text-ink-strong">
          <Said text={words} />
        </span>
      </div>
      {all !== words && (
        <details>
          <summary className="cursor-pointer mono-meta text-muted-foreground">Details</summary>
          <Markdown text={begun(all)} className="mt-1 text-[13px] leading-[19px] text-ink-2" />
        </details>
      )}
      <div className="mono-meta text-muted-foreground">
        {[reviewWords(finding.review), sureWord(finding.status), where].filter(Boolean).join(' · ')}
        {reach && <span title={reach.about}> · {reach.word}</span>}
      </div>
    </div>
  )
}
