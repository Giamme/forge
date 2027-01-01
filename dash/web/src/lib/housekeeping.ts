// Housekeeping (H5, H6: #344, #345, board 18): the worktrees forge's runs left behind and what forge takes
// on disk, as forge-ui's Worktrees and Disk screens read them (/api/worktrees, /api/storage). The
// counting, the rules for what can be removed and the wording are forge-ui's own: worktreesview.js and
// storageview.js, loaded as they are (lib/forge-ui.ts); this file types what the panels call.
import { useState } from 'react'
import { useForgeUI } from './forge-ui'
import { useFollow, useForgeData } from './live'
import { usePref } from './prefs'
import { arr, bool, nullable, num, obj, optional, rec, str, unknown, type Infer } from './shape'

// ------------------------------------------------------------------ worktrees (/api/worktrees)

export const RowCommand = obj('command', { label: str, command: str })
export type RowCommand = Infer<typeof RowCommand>

export const WorktreeRow = obj('worktree', {
  path: str,
  repo: nullable(str),
  run: nullable(str), // forge-ui's run key, when the run list shows the run
  run_id: nullable(str),
  task: nullable(str),
  branch: nullable(str),
  kind: nullable(str), // task, integration, candidate, attribute
  status: str, // worktreesview.js STATUSES
  merged: optional(nullable(bool)),
  head: optional(nullable(str)),
  commit: optional(nullable(obj('commit', { sha: str, time: optional(nullable(num)), subject: optional(nullable(str)) }))),
  created: optional(nullable(num)),
  removed: optional(nullable(num)),
  derived: optional(bool),
  locked: optional(unknown),
  size: optional(nullable(num)), // bytes, once measured
  commands: arr(RowCommand),
  note: optional(nullable(str)),
  leftover: optional(bool),
})
export type WorktreeRow = Infer<typeof WorktreeRow>

export const WorktreesAnswer = obj('worktrees', {
  rows: arr(WorktreeRow),
  truncated: optional(bool),
  repos: optional(arr(str)),
  notes: optional(arr(str)),
  computed: optional(num),
  totals: optional(obj('totals', { count: num, on_disk: num, bytes: num, by_status: rec(num) })),
  sizes_pending: optional(num),
})
export type WorktreesAnswer = Infer<typeof WorktreesAnswer>

// What `forge worktrees rm --json` prints: one row per path it was given.
export interface RemovalLine {
  path: string
  status: string // removed, skipped, failed, would-remove
  reason: string
}

// worktreesview.js, as far as the panel calls it.
export interface WorktreesView {
  STATUSES: string[]
  LABEL: Record<string, string>
  filterRows(rows: WorktreeRow[], filter: { repo?: string; run?: string; status?: string; kind?: string }): WorktreeRow[]
  totals(rows: WorktreeRow[]): { count: number; onDisk: number; bytes: number; pending: number }
  humanBytes(n: number | null | undefined): string
  repoName(path: string | null | undefined): string
  shortPath(path: string): string
  label(status: string): string
  removable(row: WorktreeRow): boolean
  blockReason(row: WorktreeRow): string | null
  selectable(rows: WorktreeRow[], filter: { repo?: string; status?: string }): string[]
  summaryText(answer: unknown): string
  confirmQuestion(n: number): string
  resultLines(answer: unknown): RemovalLine[]
}

export function useWorktreesView() {
  const { module, failure } = useForgeUI<WorktreesView>('worktrees')
  return { view: module, failure }
}

// forge-ui reads the worktrees again once a minute, and every 3 s while sizes are being measured.
const POLL_MS = 60_000
const SIZE_POLL_MS = 3_000

// useWorktrees is /api/worktrees, read again now and then; again() asks forge-ui to read git and the run
// dirs again (?refresh=1) rather than answer from its cache.
export function useWorktrees(version: unknown) {
  const data = useForgeData()
  const [pending, setPending] = useState(false)
  const live = useFollow('/api/worktrees', WorktreesAnswer, pending ? SIZE_POLL_MS : POLL_MS, version)
  // Sizes come in after the rows: follow them faster until none is pending. Derived during render.
  const sizing = (live.value?.sizes_pending ?? 0) > 0
  if (live.value && sizing !== pending) setPending(sizing)
  const again = async () => {
    await data.read('/api/worktrees?refresh=1', WorktreesAnswer, {}, true)
    await data.read('/api/worktrees', WorktreesAnswer, {}, true)
  }
  return { live, again }
}

export type WorktreeShow = 'disk' | 'all'

export function useWorktreeFilter() {
  const [show, setShow] = usePref<WorktreeShow>('worktrees.show', 'disk', (v): v is WorktreeShow => v === 'disk' || v === 'all')
  const [repo, setRepo] = usePref<string>('worktrees.repo', '', (v): v is string => typeof v === 'string')
  return { show, setShow, repo, setRepo }
}

// ------------------------------------------------------------------ disk (/api/storage)

export const StorageRun = obj('run dir', {
  path: str,
  run_id: nullable(str),
  repo: nullable(str),
  repos: optional(arr(str)), // all of them, of a run in several: what it takes counts for the first
  updated: optional(nullable(num)),
  total: num,
  snapshots: num,
  snapshot_count: optional(num),
  logs: num,
  gz: num,
  compressible: optional(num),
  strays: num,
  other: num,
  reclaimable: num,
  held: optional(nullable(str)), // active, recent: compacting many runs leaves this one for later
  complete: optional(bool),
  commands: arr(RowCommand),
  key: optional(nullable(str)),
})
export type StorageRun = Infer<typeof StorageRun>

const Sized = obj('folder', { path: str, bytes: num, repo: optional(nullable(str)) })

export const StorageData = obj('disk report', {
  repo: optional(nullable(str)),
  computed: num,
  complete: bool,
  runs: arr(StorageRun),
  strays: arr(Sized),
  worktrees: arr(Sized),
  data_home: nullable(obj('data home', { path: str, bytes: num, parts: rec(num) })),
  totals: obj('totals', {
    runs: num,
    worktrees: num,
    data_home: num,
    reclaimable: num, // by the runs that are not held
    later: optional(num), // by those that are
    snapshots: optional(num),
    logs: optional(num),
    strays: optional(num),
  }),
  commands: arr(RowCommand),
})
export type StorageData = Infer<typeof StorageData>

export const StorageAnswer = obj('disk', {
  state: str, // measuring, ready, error, unavailable
  error: optional(nullable(str)),
  started: optional(nullable(num)),
  progress: optional(nullable(obj('progress', { done: num, of: num }))),
  data: nullable(StorageData),
})
export type StorageAnswer = Infer<typeof StorageAnswer>

export interface DiskPart {
  key: string
  label: string
  note: string
  color: string
  bytes: number
  share: number
}

export interface RepoUse {
  repo: string | null
  name: string
  total: number
  parts: Record<string, number>
}

// storageview.js, as far as the panel calls it.
export interface StorageView {
  humanBytes(n: number | null | undefined): string
  summary(data: StorageData): { total: number; text: string; reclaimable: number; later: number }
  homeParts(home: StorageData['data_home']): { key: string; label: string; bytes: number }[]
  repoName(path: string | null | undefined): string
  breakdown(data: StorageData): DiskPart[]
  byRepo(data: StorageData): RepoUse[]
  pct(share: number): string
  compactSummary(answer: unknown): string
}

export function useStorageView() {
  const { module, failure } = useForgeUI<StorageView>('storage')
  return { view: module, failure }
}

// Measuring visits every file, so forge-ui measures in the background; the page asks again every 2 s
// while it measures, as forge-ui's page does.
const MEASURE_POLL_MS = 2_000

// useStorage is /api/storage; measure() asks forge-ui to measure again (?refresh=1). The report is read once it was
// asked to, not beside that: read sooner, it is the old one, and nothing says that a new one comes.
export function useStorage() {
  const data = useForgeData()
  const [asked, setAsked] = useState(0)
  const [measuring, setMeasuring] = useState(false)
  const live = useFollow('/api/storage', StorageAnswer, measuring ? MEASURE_POLL_MS : null, asked)
  const now = live.value?.state === 'measuring'
  if (live.value && now !== measuring) setMeasuring(now)
  const measure = async () => {
    await data.read('/api/storage?refresh=1', StorageAnswer, {}, true)
    setAsked((n) => n + 1)
  }
  return { live, measure }
}
