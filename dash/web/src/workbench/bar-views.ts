// The user's own views on the bar (Z25, contract 7): a name, an icon from a fixed list of the app's own,
// and an address. Kept in the setting bar.views, in bar order. The first two take Ctrl 8 and Ctrl 9.
// Removing a view never deletes what it opens.
import type { IconName } from '@/components/icons'
import { isDay, NO_FILTER, type RunFilter } from '@/lib/runfilter'
import type { RunState } from '@/lib/status'
import { at, parse } from './address'
import { resolve } from './pages'

export const BAR_VIEWS_KEY = 'bar.views'
export const BAR_LABELS_KEY = 'bar.labels' // names under the bar's icons
export const MAX_VIEW_NAME = 40
export const MAX_BAR_VIEWS = 12

export interface BarView {
  id: string
  name: string
  icon: IconName
  address: string // a location hash: #/workspaces/u-…, #/projects/…, #/runs/all/table?show=waiting
}

// VIEW_ICONS are the icons a view can take: 28 of the app's own. An extension cannot add to them.
export const VIEW_ICONS: IconName[] = [
  'inbox',
  'pulse',
  'folder',
  'term',
  'chipset',
  'blocks',
  'book',
  'person',
  'branch',
  'disk',
  'home',
  'pin',
  'lock',
  'pull-request',
  'check',
  'pen',
  'filter',
  'save',
  'layers',
  'plug',
  'bell',
  'search',
  'star',
  'eye',
  'moon',
  'flag',
  'gear',
  'layout',
]

// RUN_FILTERS are the run filters a view can open: All runs with a filter its address names (?show=),
// laid over the page's own while the address is shown, so a pinned filter opens the same list every time.
export const RUN_FILTERS: { show: string; name: string; icon: IconName; states?: RunState[]; age?: RunFilter['age'] }[] = [
  { show: 'waiting', name: 'Runs that need me', icon: 'inbox', states: ['needs-you'] },
  { show: 'working', name: 'Runs at work', icon: 'pulse', states: ['running'] },
  { show: 'failed', name: 'Runs that failed', icon: 'flag', states: ['failed'] },
  { show: 'today', name: 'Runs started today', icon: 'star', age: 'today' },
]

const ALL_STATES: RunState[] = ['running', 'needs-you', 'planned', 'finished', 'failed', 'stopped']

// runFilterAt is the run filter an address of All runs names, by its query: one of RUN_FILTERS (?show=),
// a model's runs (?model=), the runs that ended on a day (?ended=2026-12-14); null when it names none.
export function runFilterAt({ show, model, ended }: Record<string, string>): RunFilter | null {
  const preset = RUN_FILTERS.find((f) => f.show === show)
  const day = isDay(ended) ? ended : null
  if (!preset && !model && !day) return null
  return {
    ...NO_FILTER,
    hiddenStates: preset?.states ? ALL_STATES.filter((s) => !preset.states!.includes(s)) : [],
    age: preset?.age ?? NO_FILTER.age,
    model: model ?? null,
    ended: day,
  }
}

export function runFilterAddress(show: string): string {
  return at(['runs', 'all', 'table'], { show })
}

// modelRunsAddress is All runs with the runs a model worked on: an alias (any effort) or a spec.
export function modelRunsAddress(model: string): string {
  return at(['runs', 'all', 'table'], { model })
}

// endedRunsAddress is All runs with the runs that ended on a day.
export function endedRunsAddress(day: string): string {
  return at(['runs', 'all', 'table'], { ended: day })
}

function isView(value: unknown): value is BarView {
  if (typeof value !== 'object' || value === null) return false
  const v = value as Partial<BarView>
  return (
    typeof v.id === 'string' &&
    /^[a-z0-9-]{1,40}$/.test(v.id) &&
    typeof v.name === 'string' &&
    v.name.trim().length > 0 &&
    typeof v.icon === 'string' &&
    VIEW_ICONS.includes(v.icon as IconName) &&
    typeof v.address === 'string' &&
    isViewAddress(v.address)
  )
}

// isViewAddress: an address the app has a page for (the item it names may be gone since).
export function isViewAddress(text: string): boolean {
  const a = text.startsWith('#/') ? parse(text) : null
  return !!a && !!resolve(a)
}

// barViewsOf is the views the setting holds, the ones that are not views left out.
export function barViewsOf(value: unknown): BarView[] {
  if (!Array.isArray(value)) return []
  const seen = new Set<string>()
  return value.filter((v): v is BarView => isView(v) && !seen.has(v.id) && !!seen.add(v.id)).slice(0, MAX_BAR_VIEWS)
}

export function viewNameProblem(name: string): string | null {
  const clean = name.replace(/\s+/g, ' ').trim()
  if (!clean) return 'Give the view a name.'
  if ([...clean].length > MAX_VIEW_NAME) return `A view's name is ${MAX_VIEW_NAME} characters at most.`
  return null
}

export function newViewId(): string {
  const letters = 'abcdefghijklmnopqrstuvwxyz0123456789'
  const bytes = crypto.getRandomValues(new Uint8Array(8))
  return 'v-' + Array.from(bytes, (b) => letters[b % letters.length]).join('')
}

// isShowing says whether the address shown is the view's: the same page and item, and each part of
// the view's query the same (a workspace's ?run= aside, which the workspace adds itself).
export function isShowing(view: BarView, shown: { path: string[]; query: Record<string, string> }): boolean {
  const a = parse(view.address)
  if (!a) return false
  const r = resolve(a)
  const s = resolve(shown)
  if (!r || !s || r.page.id !== s.page.id) return false
  for (const [key, value] of Object.entries(r.params)) if (key !== 'tab' && value !== undefined && s.params[key] !== value) return false
  return Object.entries(a.query).every(([key, value]) => shown.query[key] === value)
}
