// The agent harnesses on this machine (internal/harness): where each was found, its version, how it was
// installed, whether forge is linked into it, the newest version its channel offers, and what the
// panel's keys run. The "harnesses" topic carries the report; every change (install, update, link
// forge) is a command the confirm dialog shows first (lib/commands.ts).
import { useEffect, useMemo, useState, useSyncExternalStore, type RefObject } from 'react'
import { api } from './api'
import { useLookAgain } from './fresh'
import { useTopic } from './live'
import { useOnScreen } from './onscreen'
import { usePrefsStore } from './prefs'
import type { TerminalInfo } from './terminals'

// forge's eleven harnesses, in forge's order (forge doctor's).
export const HARNESS_IDS = ['codex', 'claude', 'openclaude', 'opencode', 'antigravity', 'grok', 'pi', 'kimi', 'copilot', 'qwen', 'vibe'] as const

// ready: forge finds it (forge doctor's "found"); off-path: installed in a known folder, not on PATH.
export type FoundState = 'ready' | 'off-path' | 'missing'

export type SkillWord =
  | 'linked'
  | 'copied'
  | 'plugin'
  | 'stale'
  | 'reads-claude'
  | 'not-linked'
  | 'no-folder'
  | 'other-forge'
  | 'in-the-way'

export interface Install {
  id: string // installer, npm, brew, winget or other
  name: string // "npm under nvm", "Homebrew cask codex"
  package?: string
  moved_to?: string
  prefix?: string
  brew?: { kind: string; name: string }
  detail?: string
}

export interface SkillState {
  state?: SkillWord
  text?: string
  path?: string
}

// A row of forge's registry: an alias and the model it runs on the harness.
export interface RegistryModel {
  alias: string
  model: string
}

export interface Found {
  id: string
  binary: string
  state: FoundState
  path?: string
  real?: string
  version?: string
  broken?: string // why there is no version: it did not start, or printed none
  doctor?: string // forge doctor's word on it
  channel: Install
  skill: SkillState
  models: RegistryModel[] | null
}

// ready: the channel offers a newer version; unknown: it says nothing the app can read; offline: it
// could not be reached (asked again later); error: it answered something else.
export type NewestState = 'ready' | 'current' | 'unknown' | 'offline' | 'error'

export interface Newest {
  version?: string
  state: NewestState
  detail?: string
  checked: number // epoch ms
  source?: string
}

export interface Manual {
  copy?: string // a line to run in a terminal, when there is one
  runs?: boolean // it runs here as it is: a terminal can open with it
  note: string
}

// Action is what a key runs: its lines (forge's steps as "forge …"), or a line to copy and why.
export interface Action {
  channel?: string
  name?: string
  lines?: string[]
  manual?: Manual
  source?: string
}

// Self is Forge itself: forge, and this app, which came with one of its releases.
export interface Self {
  version?: string // of forge; none where it was not found
  app: string
  channel: Install
  next?: string // the version of the app that took this one's place while it runs
  comes?: 'install' | 'build' // the command of forge dash that brings the next app; none for one from elsewhere
}

export interface Report {
  at: number
  self?: Self // what is out for it stands under forge in newest and update
  looked: string[] // the folders searched besides PATH
  doctor?: string // why forge doctor's answer is missing, when it is
  harnesses: Found[]
  scanning: boolean
  checking: boolean
  checks: 'daily' | 'off'
  updates: 'ask' | 'idle'
  last_check?: number
  no_answer?: boolean // the last check reached nobody: what newest has is from before
  newest: Record<string, Newest>
  update: Record<string, Action | null>
  install: Record<string, Action[] | null>
  link?: Action
  platform: string
  read_only: boolean
  forge: boolean
}

// A use of a harness now: a terminal session running it, or a forge agent (a dwarf, a reviewer).
export interface Use {
  harness: string
  kind: 'session' | 'agent'
  title: string
  detail?: string
  model?: string
  since?: number // epoch ms
  session?: string
  run?: string
  task?: string
}

export interface HistoryRecord {
  at: number
  harness: string
  action: 'update' | 'install' | 'link'
  from?: string
  to?: string
  result: string // the command's end: done, failed, timeout, stopped, error
  detail?: string
  line?: string
}

export interface Claim {
  text: string
  source: string
}

export interface Offer {
  value: string // yes, no, additive, attached, as-files
  source: string
}

export interface Offers {
  fast_tier: Offer
  live_steering: Offer
  dwarf_session: Offer
  reviewer_session: Offer
  isolated_agents: Offer
  screenshots: Offer
  bounds_runtime: Offer
}

export interface Channel {
  id: string
  name: string
  platforms: string[]
  source: string
}

export interface CatalogueEntry {
  id: string
  binary: string
  pitch: Claim
  maker: Claim
  licence: Claim
  efforts: Claim
  model_flag: Claim
  resume?: Claim // the word before the id of a session that it goes on with
  skill: { how: string; folder: string; text: string; source: string }
  offers: Offers
  docs: { title: string; url: string }
  channels: Channel[]
}

export interface Catalogue {
  about: string
  checked: string
  harnesses: CatalogueEntry[]
}

// The rows of the side-by-side table, in the board's order.
export const OFFER_ROWS: { key: keyof Offers; label: string }[] = [
  { key: 'fast_tier', label: 'Fast tier' },
  { key: 'live_steering', label: 'Live steering' },
  { key: 'dwarf_session', label: 'Dwarf keeps its session' },
  { key: 'reviewer_session', label: 'Reviewer keeps its session' },
  { key: 'isolated_agents', label: 'Isolated agents' },
  { key: 'screenshots', label: 'Screenshots to the reviewer' },
  { key: 'bounds_runtime', label: 'Bounds its own runtime' },
]

// The settings the app reads (internal/harness): update checks, and when updates run.
export const CHECKS_KEY = 'harnesses.checks' // "daily" (the default) or "off"
export const UPDATES_KEY = 'harnesses.updates' // "ask" (the default: when I say so) or "idle"
// The harness the Harnesses panels show in detail: one for the whole app, like the selected run.
export const PICKED_KEY = 'harness.picked'
// A version the user skipped, per harness: "update ready" is not shown again until a newer one.
export const skipKey = (id: string) => `harness.skip.${id}`

export function isChecks(value: unknown): value is 'daily' | 'off' {
  return value === 'daily' || value === 'off'
}

export function isUpdates(value: unknown): value is 'ask' | 'idle' {
  return value === 'ask' || value === 'idle'
}

export function isHarnessId(value: unknown): value is string {
  return typeof value === 'string' && (HARNESS_IDS as readonly string[]).includes(value)
}

export function isVersion(value: unknown): value is string {
  return typeof value === 'string'
}

// useHarnesses is the last look at the harnesses, as the "harnesses" topic carries it.
export function useHarnesses(): Report | undefined {
  return useTopic<Report>('harnesses')
}

export function scanHarnesses(): Promise<unknown> {
  return api.post('/app/harnesses/scan', {})
}

// useScanAgain looks at this machine again once the person comes to what shows the harnesses, or back to it from a
// terminal, where they may have installed one; not when the last look is newer than young, in ms.
export function useScanAgain(report: Report | undefined, young: number) {
  useLookAgain(() => {
    if (!report || report.scanning || Date.now() - report.at < young) return
    scanHarnesses().catch(() => {}) // the page has a key that scans, and says why it could not
  }, report !== undefined)
}

export function checkHarnesses(): Promise<unknown> {
  return api.post('/app/harnesses/check', {})
}

export interface OpenHarness {
  dir?: string
  model?: string // a registry alias; none: the harness's own default
  typed?: string // a first message typed in once it started, for the user to send (one line)
  session?: string // one that it goes on with, by its id
  home?: string // the harness's own folder, where that session is kept in another than the usual one
  cols?: number
  rows?: number
}

// openHarness starts a harness in a terminal of the app, in dir, with the model an alias names, or has it go on with one of
// its sessions.
export function openHarness(id: string, request: OpenHarness): Promise<TerminalInfo> {
  return api.post<TerminalInfo>(`/app/harnesses/${encodeURIComponent(id)}/sessions`, request)
}

// The catalogue is built into the app: it is read once per page.
let catalogue: Promise<Catalogue> | null = null

export function useCatalogue(): { value?: Catalogue; error?: string } {
  const [state, setState] = useState<{ value?: Catalogue; error?: string }>({})
  useEffect(() => {
    let current = true
    catalogue ??= api.get<Catalogue>('/app/harnesses/catalogue')
    catalogue.then(
      (value) => current && setState({ value }),
      (error: unknown) => {
        catalogue = null // asked again next time
        if (current) setState({ error: error instanceof Error ? error.message : String(error) })
      },
    )
    return () => {
      current = false
    }
  }, [])
  return state
}

// forgetCatalogue drops the page's copy (tests).
export function forgetCatalogue() {
  catalogue = null
}

// useHarnessHistory is what the app did to the harnesses, newest first: read once, then followed on
// the "harness-history" topic.
export function useHarnessHistory(): HistoryRecord[] | undefined {
  const live = useTopic<HistoryRecord[]>('harness-history')
  const [read, setRead] = useState<HistoryRecord[]>()
  useEffect(() => {
    let current = true
    api.get<{ records: HistoryRecord[] }>('/app/harnesses/history').then(
      (answer) => current && setRead(answer.records ?? []),
      () => current && setRead([]),
    )
    return () => {
      current = false
    }
  }, [])
  return live ?? read
}

// How often the uses are read again while a panel that shows them can be seen.
export const USAGE_EVERY = 10_000

// useHarnessUsage is what uses each harness now (terminal sessions and forge's agents), read again every
// USAGE_EVERY ms while ref's element can be seen; detail says when forge's agents could not be read.
export function useHarnessUsage(ref: RefObject<Element | null>, every = USAGE_EVERY): { uses?: Use[]; detail?: string } {
  const seen = useOnScreen(ref)
  const [state, setState] = useState<{ uses?: Use[]; detail?: string }>({})
  const sessions = useTopic<{ sessions: TerminalInfo[] }>('terminals')
  // A session opened or ended changes the uses: read them again at once.
  const version = sessionsVersion(sessions?.sessions)
  useEffect(() => {
    if (!seen) return
    const over = new AbortController()
    let timer: ReturnType<typeof setTimeout> | undefined
    const read = () =>
      api.get<{ uses: Use[]; detail?: string }>('/app/harnesses/usage', over.signal).then(
        (answer) => {
          if (over.signal.aborted) return
          setState({ uses: answer.uses ?? [], detail: answer.detail })
          timer = setTimeout(read, every)
        },
        (error: unknown) => {
          if (over.signal.aborted) return
          setState((old) => ({ uses: old.uses, detail: error instanceof Error ? error.message : String(error) }))
          timer = setTimeout(read, every)
        },
      )
    void read()
    return () => {
      over.abort()
      clearTimeout(timer)
    }
  }, [seen, every, version])
  return state
}

function sessionsVersion(sessions: TerminalInfo[] | undefined): string {
  return (sessions ?? []).map((session) => `${session.id}:${session.running ? 1 : 0}`).join(' ')
}

// useSkipped is the version the user skipped, per harness (only those with one).
export function useSkipped(): Record<string, string> {
  const store = usePrefsStore()
  const joined = useSyncExternalStore(store.subscribe, () =>
    HARNESS_IDS.map((id) => {
      const value = store.get(skipKey(id))
      return typeof value === 'string' ? value : ''
    }).join('\n'),
  )
  return useMemo(() => {
    const values = joined.split('\n')
    return Object.fromEntries(HARNESS_IDS.map((id, index) => [id, values[index]]).filter(([, value]) => value))
  }, [joined])
}

// What the Harnesses panel says of a harness's newest version, after the user's skip.
export function newestOf(report: Report | undefined, id: string, skipped?: string): Newest | undefined {
  const newest = report?.newest[id]
  if (!newest) return undefined
  if (newest.state === 'ready' && skipped && newest.version === skipped) return { ...newest, state: 'current', detail: 'skipped' }
  return newest
}

// useHarnessUpdates is the harnesses with an update ready, after the user's skips.
export function useHarnessUpdates(): { id: string; version?: string }[] {
  const report = useHarnesses()
  const skipped = useSkipped()
  return useMemo(
    () =>
      (report?.harnesses ?? [])
        .map((h) => ({ id: h.id, newest: newestOf(report, h.id, skipped[h.id]) }))
        .filter((h) => h.newest?.state === 'ready')
        .map((h) => ({ id: h.id, version: h.newest?.version })),
    [report, skipped],
  )
}

// The words for forge's skill in a harness, short, for a table cell.
export const SKILL_WORDS: Record<SkillWord, string> = {
  linked: 'Linked',
  copied: 'Copied',
  plugin: 'Added as a plugin',
  stale: 'An old copy',
  'reads-claude': 'Reads the claude folder',
  'not-linked': 'Not linked',
  'no-folder': 'No skills folder yet',
  'other-forge': 'Another forge',
  'in-the-way': 'A folder in the way',
}

// skillNeedsLink: forge install would link forge into this harness.
export function skillNeedsLink(skill: SkillState): boolean {
  return skill.state === 'not-linked' || skill.state === 'no-folder' || skill.state === 'stale' || skill.state === 'other-forge'
}
