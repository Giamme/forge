// Skills (H3, #342): the skills on this machine, which harness loads each (forge's catalogue, GET
// /api/skills: `forge skills list --json --as-saved`), and what the marketplace offers (GET
// /api/skills/market: the Giamme/forge-skills index). Worded and matched by forge-ui's own skillsview.js
// helpers. An install runs only after its dry run was shown (internal/command/library.go).
import { useCallback } from 'react'
import type { Ask } from './ask'
import { useForgeUI } from './forge-ui'
import { useFresh } from './fresh'
import { useKept } from './kept'
import { usePref } from './prefs'
import { arr, bool, nullable, num, obj, optional, rec, str, unknown, type Infer } from './shape'

export const Skill = obj('skill', {
  id: optional(str),
  name: str,
  description: optional(nullable(str)),
  version: optional(nullable(str)),
  license: optional(nullable(str)),
  harnesses: optional(rec(unknown)),
  skipped: optional(rec(unknown)),
  clash: optional(arr(unknown)),
  clash_in: optional(rec(unknown)),
  installs: optional(arr(unknown)),
  source: optional(nullable(unknown)),
  problem: optional(nullable(str)),
  yaml_problems: optional(arr(unknown)),
})
export type Skill = Infer<typeof Skill>

export const Catalogue = obj('the skills catalogue', {
  skills: arr(Skill),
  installed: optional(rec(bool)),
  evidence: optional(rec(nullable(str))),
  broken: optional(arr(unknown)),
  roots: optional(arr(unknown)),
  scanned_at: optional(nullable(num)),
  repo: optional(nullable(str)),
  home: optional(nullable(str)),
})
export type Catalogue = Infer<typeof Catalogue>

export const MarketEntry = obj('marketplace skill', {
  name: str,
  description: optional(nullable(str)),
  repo: optional(nullable(str)),
  path: optional(nullable(str)),
  commit: optional(nullable(str)),
  version: optional(nullable(str)),
  license: optional(nullable(str)),
  harnesses: optional(arr(str)),
  tags: optional(arr(str)),
  file_count: optional(nullable(num)),
  size: optional(nullable(num)),
  updated: optional(nullable(str)),
  installed: optional(arr(unknown)),
})
export type MarketEntry = Infer<typeof MarketEntry>

export const Market = obj('the skills marketplace', {
  skills: arr(MarketEntry),
  index: optional(nullable(str)),
  fetched: optional(nullable(num)),
  cached: optional(bool),
  error: optional(nullable(str)),
  problems: optional(arr(str)),
  home: optional(nullable(str)),
})
export type Market = Infer<typeof Market>

export interface Cell {
  state: 'yes' | 'skip' | 'none'
  text: string
  clash: boolean
  title: string
}

export interface TargetLine {
  folder: string
  for: string[]
  readers: string[]
  holder: string
  text: string
  keep: boolean // left as it is unless forced
}

export interface OutcomeLine {
  folder: string | null
  text: string
  ok: boolean
}

// What the app calls in forge-ui's skillsview.js (ui/forge_ui/static/skillsview.js documents each).
export interface SkillsView {
  HARNESSES: string[]
  short(path: string, home?: string | null): string
  sourceText(source: unknown, home?: string | null): string
  cellOf(entry: Skill, harness: string, home?: string | null): Cell
  clashes(entry: Skill): boolean
  updateOf(entry: Skill, market: Market | null): { name: string; version: string; from: string } | null
  marketName(entry: Skill): string | null
  filterSkills(skills: Skill[], filter: { text?: string; harness?: string; source?: string }): Skill[]
  filterMarket(entries: MarketEntry[], text: string): MarketEntry[]
  marketState(entry: MarketEntry): { state: 'none' | 'installed' | 'outdated'; text: string }
  humanBytes(n: unknown): string
  targetLines(plan: unknown, home?: string | null): TargetLine[]
  needsForce(plan: unknown, home?: string | null): boolean
  installLines(answer: unknown, home?: string | null): OutcomeLine[]
  removeLines(answer: unknown, home?: string | null): OutcomeLine[]
  updateLines(answer: unknown, home?: string | null): { name: string; ok: boolean; text: string; skipped: string[] }[]
}

export function useSkillsView(): { view: SkillsView | null; failure: string | null } {
  const { module, failure } = useForgeUI<SkillsView>('skills')
  return { view: module, failure }
}

// useCatalogue is the skills forge finds on this machine, and with a project those in its repository too. forge looks at
// their folders again each time it is asked.
export function useCatalogue(version: unknown, project = '') {
  return useFresh(project ? `/api/skills?project=${encodeURIComponent(project)}` : '/api/skills', Catalogue, version)
}

const inRepo = (install: unknown) => {
  const kinds = (install as { kinds?: unknown } | null)?.kinds
  return Array.isArray(kinds) && kinds.length > 0 && kinds.every((kind) => kind === 'project')
}

// withoutRepo leaves out the skills that only a repository has: an agent of yours works in every repository.
export function withoutRepo(catalogue: Catalogue): Catalogue {
  return { ...catalogue, skills: catalogue.skills.filter(({ installs }) => !installs?.length || !installs.every(inRepo)) }
}

// whyUnread is why the marketplace could not be read: what forge said, without its name and what it was about in front.
export const whyUnread = (error: string) => error.replace(/^forge skills: (could not read the marketplace index: )?/, '')

export function useMarket(version: unknown) {
  return useFresh('/api/skills/market', Market, version)
}

function isName(value: unknown): value is string {
  return typeof value === 'string'
}

// The marketplace skill picked to install, which the Skill pane shows beside the marketplace.
export function usePickedSkill() {
  return usePref('skills.picked', '', isName)
}

// What the Skill pane has ticked for a marketplace skill: the harnesses it is installed for, null for those
// defaultHarnesses names, and whether folders installed by hand are replaced.
export interface InstallChoice {
  harnesses: string[] | null
  force: boolean
}

const UNTOUCHED: InstallChoice = { harnesses: null, force: false }

// useInstallChoice is that choice, for the pane and for the key on the skill's card: both ask for the same install.
// It is of one skill at a time, the last one changed.
export function useInstallChoice(): [(name: string) => InstallChoice, (name: string, next: Partial<InstallChoice>) => void] {
  const [kept, keep] = useKept<{ name: string; choice: InstallChoice } | null>('skills:install', null)
  const of = (name: string) => (kept?.name === name ? kept.choice : UNTOUCHED)
  return [of, (name, next) => keep({ name, choice: { ...of(name), ...next } })]
}

// The installed skill picked (its key in skill-groups.ts), which the Skill pane shows beside the installed
// ones; null before any pick.
export function useInstalledPick() {
  return useKept<string | null>('skills:installed', null)
}

// The version of the catalogue on screen, and how to say that it changed: the list and the pane beside it read
// it again together.
export function useSkillsVersion(): [number, () => void] {
  const [version, setVersion] = useKept('skills:version', 0)
  const changed = useCallback(() => setVersion((n) => n + 1), [setVersion])
  return [version, changed]
}

// rescan asks to read every skills folder again.
export function rescan(onDone: () => void): Ask {
  return {
    title: 'Rescan every skills folder?',
    text: 'forge reads the folders each harness loads skills from again, and saves what it finds as the catalogue.',
    action: 'Rescan',
    request: { kind: 'skills.scan' },
    closeOnDone: true,
    onDone,
  }
}

// The harnesses an install offers ticked first: those the entry is for that are on PATH here, as
// `forge skills install` picks them when none is named.
export function defaultHarnesses(entry: MarketEntry, catalogue: Catalogue | null, all: string[]): string[] {
  const listed = entry.harnesses?.length ? entry.harnesses : all
  return all.filter((h) => listed.includes(h) && catalogue?.installed?.[h] === true)
}

const STALE_DAYS = 7 // scripts/forge_skills.py STALE_DAYS

export interface DoctorLine {
  label: 'skills' | 'no harness' | 'broken link' | 'clash'
  text: string
  ok: boolean
}

// doctorLines is the skills part of `forge doctor` (scripts/forge_skills.py doctor_lines), from the
// catalogue already read: its age, the skills no harness loads, broken links and clashes.
export function doctorLines(catalogue: Catalogue, view: SkillsView, now: number): DoctorLine[] {
  const home = catalogue.home ?? null
  const out: DoctorLine[] = []
  const count = catalogue.skills.length
  if (typeof catalogue.scanned_at === 'number') {
    const age = now - catalogue.scanned_at
    const stale = age > STALE_DAYS * 86400
    out.push({ label: 'skills', text: `catalogue scanned ${ageText(age)}${stale ? ' (stale)' : ''}, ${count} skills`, ok: !stale })
  } else {
    out.push({ label: 'skills', text: `no catalogue saved yet (${count} skills found now): a scan saves one`, ok: false })
  }
  for (const entry of catalogue.skills) {
    if (entry.harnesses && Object.keys(entry.harnesses).length) continue
    const skipped = Object.values(entry.skipped ?? {}).find((why): why is string => typeof why === 'string')
    const install = (entry.installs ?? [])[0] as { path?: unknown; note?: unknown } | undefined
    const note = (entry.installs ?? []).map((i) => (i as { note?: unknown })?.note).find((n): n is string => typeof n === 'string' && !!n)
    const where = typeof install?.path === 'string' ? view.short(install.path, home) : ''
    out.push({ label: 'no harness', text: `${entry.name}  ${where}: ${skipped ?? note ?? 'in no folder a harness reads'}`, ok: false })
  }
  for (const raw of catalogue.broken ?? []) {
    const item = raw as { path?: unknown; target?: unknown; readers?: unknown }
    if (typeof item?.path !== 'string') continue
    const readers = Array.isArray(item.readers) && item.readers.length ? ` (read by ${item.readers.join(', ')})` : ''
    out.push({ label: 'broken link', text: `${view.short(item.path, home)} -> ${typeof item.target === 'string' ? item.target : '?'}${readers}`, ok: false })
  }
  const clashed = [...new Set(catalogue.skills.filter((e) => view.clashes(e)).map((e) => e.name))].sort()
  for (const name of clashed) out.push({ label: 'clash', text: `${name}: more than one skill answers to it`, ok: false })
  return out
}

// ageText: forge_skills.age_text's words: "just now", "5 minutes ago", "1 hour ago", "2 days ago".
function ageText(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds))
  for (const [size, unit] of [
    [86400, 'day'],
    [3600, 'hour'],
    [60, 'minute'],
  ] as const) {
    if (s >= size) {
      const n = Math.floor(s / size)
      return `${n} ${unit}${n === 1 ? '' : 's'} ago`
    }
  }
  return 'just now'
}
