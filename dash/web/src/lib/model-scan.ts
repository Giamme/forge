// The models this machine can run, as the Available models panel, the setup page and New profile read
// them: `forge models --json` (GET /app/models), and a scan that first asks the harnesses here for their
// own model lists (POST /app/models/scan, `forge models --scan`; {refresh: true} has opencode update its
// list from models.dev too). The newest answer is shared, so a scan in one panel shows in the others.
import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'
import { api, RequestError } from './api'
import { useLookAgain } from './fresh'
import { compareRows, type CatalogRow, type ModelScan } from './profile-draft'
import { agoSaid } from './time'

// ---- what is shown

export interface ModelFilter {
  text: string // words, all of which a row must contain (id, name, alias, family, harness)
  harness: string // '' for any
  latest: boolean // only the newest version of each family
  every: boolean // the models no harness here runs, and those their harness did not list, too
}

export const DEFAULT_FILTER: ModelFilter = { text: '', harness: '', latest: true, every: false }

export function filterCatalog(rows: CatalogRow[], filter: ModelFilter): CatalogRow[] {
  const words = filter.text.toLowerCase().split(/\s+/).filter(Boolean)
  return rows
    .filter((r) => {
      if (!filter.every && !r.live) return false
      if (filter.latest && !r.latest) return false
      if (filter.harness && r.harness !== filter.harness) return false
      if (!words.length) return true
      const hay = [r.model, r.name, r.alias, r.family, r.harness, r.spec].filter(Boolean).join(' ').toLowerCase()
      return words.every((w) => hay.includes(w))
    })
    .sort(compareRows)
}

export interface Family {
  family: string
  rows: CatalogRow[]
}

// byFamily groups sorted rows by family, in their order.
export function byFamily(rows: CatalogRow[]): Family[] {
  const out: Family[] = []
  for (const row of rows) {
    const last = out[out.length - 1]
    if (last && last.family === row.family) last.rows.push(row)
    else out.push({ family: row.family, rows: [row] })
  }
  return out
}

// sourceOf says where a row comes from, in a few words.
export function sourceOf(row: CatalogRow): string {
  const listed = row.sources.filter((s) => s !== 'registry' && s !== 'opencode.json')
  const parts: string[] = []
  if (row.sources.includes('registry')) parts.push('forge')
  if (listed.length) parts.push(`${listed.join(', ')}'s list`)
  if (row.sources.includes('opencode.json')) parts.push("opencode's config")
  return parts.join(' · ')
}

// countedAs is the name forge counts a model's work by: its alias, or its id when forge has none for it.
export const countedAs = (row: CatalogRow): string => row.alias ?? row.model

// noteOf is why a row is dimmed, or null.
export function noteOf(row: CatalogRow): string | null {
  if (!row.here) return `${row.harness} is not on this machine`
  if (row.listed === false) return `not in ${row.harness}'s own list`
  if (!row.spec) return 'its id has a colon: a profile cannot name it'
  return null
}

// scannedAgo says how long ago a scan was, for "Scanned 5 min ago"; null when never.
export function scannedAgo(when: string | null | undefined, now = Date.now()): string | null {
  if (!when) return null
  const then = Date.parse(when)
  return Number.isNaN(then) ? null : agoSaid(now - then)
}

// ---- the newest answer, shared

let shared: ModelScan | null = null
let asked = -Infinity // when it was last asked for, epoch ms
let asking: Promise<void> | undefined // until the answer that is on its way is there
const listeners = new Set<() => void>()

function publish(scan: ModelScan) {
  shared = scan
  for (const listener of listeners) listener()
}

// ask has the shared answer be one that was asked for at since (epoch ms) or later. One question is on its way at a time,
// whatever panels come and go: forge takes seconds on a slow computer, and each would hold one of the browser's few
// connections as long.
function ask(since: number): Promise<void> {
  if (asking) return asked >= since ? asking : asking.catch(() => {}).then(() => ask(since))
  asked = Date.now()
  const mine: Promise<void> = api
    .get<ModelScan>('/app/models')
    .then((scan) => {
      if (asking === mine) publish(scan)
    })
    .finally(() => {
      if (asking === mine) asking = undefined
    })
  asking = mine
  return mine
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

// useSharedScan is the newest scan this page has, else the one given (from forge's setup).
export function useSharedScan(fallback: ModelScan | null | undefined): ModelScan | null | undefined {
  const scan = useSyncExternalStore(subscribe, () => shared)
  return scan ?? fallback
}

export type ScanWay = 'scan' | 'refresh'

// One scan runs at a time, whichever window asked. A window that asks while one runs waits for that one: it
// looks every THEIRS_EVERY ms whether the answer is there, for THEIRS_FOR ms at most.
const THEIRS_EVERY = 1500
const THEIRS_FOR = 90_000

async function theirScan(before: string | null | undefined): Promise<ModelScan> {
  for (const end = Date.now() + THEIRS_FOR; Date.now() < end; ) {
    await new Promise((resolve) => setTimeout(resolve, THEIRS_EVERY))
    const now = await api.get<ModelScan>('/app/models')
    if (now.scanned_at && now.scanned_at !== before) return now
  }
  throw new Error('another scan is running, and it takes long: try again later')
}

export interface ModelsState {
  scan?: ModelScan | null
  error?: string // GET /app/models failed
  busy: ScanWay | null
  failed?: string // the last scan failed
  scanNow: (way?: ScanWay) => Promise<void>
  again: () => void
}

// useModels reads forge models (when what uses it opens, when the person comes back to it, and on again()), and scans on
// scanNow().
export function useModels({ read = true }: { read?: boolean } = {}): ModelsState {
  const scan = useSyncExternalStore(subscribe, () => shared)
  const [error, setError] = useState<string>()
  const [busy, setBusy] = useState<ScanWay | null>(null)
  const [failed, setFailed] = useState<string>()
  const [since, setSince] = useState(-Infinity) // what is on its way will do as it opens
  useEffect(() => {
    if (!read) return
    let current = true
    ask(since).then(
      () => current && setError(undefined),
      (e: unknown) => current && setError(e instanceof Error ? e.message : String(e)),
    )
    return () => {
      current = false
    }
  }, [read, since])
  useLookAgain((since) => {
    if (read && asked < since) setSince(since)
  })
  const scanNow = useCallback(async (way: ScanWay = 'scan') => {
    setBusy(way)
    setFailed(undefined)
    const before = shared?.scanned_at
    try {
      publish(
        await api.post<ModelScan>('/app/models/scan', way === 'refresh' ? { refresh: true } : {}).catch((e: unknown) => {
          if (e instanceof RequestError && e.code === 'busy') return theirScan(before)
          throw e
        }),
      )
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e))
    } finally {
      setBusy(null)
    }
  }, [])
  const again = useCallback(() => setSince(Date.now()), [])
  return { scan, error, busy, failed, scanNow, again }
}

// claimAutoScan lets a scan start by itself once a page load (when the harnesses were never asked).
let autoScanned = false
export function claimAutoScan(): boolean {
  if (autoScanned) return false
  autoScanned = true
  return true
}

// forgetSharedScan forgets the shared answer and the scan made by itself, between tests.
export function forgetSharedScan() {
  shared = null
  asking = undefined
  asked = -Infinity
  autoScanned = false
}
