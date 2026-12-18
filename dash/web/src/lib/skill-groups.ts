// The installed skills as the Skills panel lists them: grouped by the folder they sit in (a harness's
// skills folder or a plugin's), each folder with the harnesses that read it, and what needs a look
// (a clash, a problem, a skill no harness loads, a skill a harness skips). Pure: the panel and its
// tests share it.
import type { Catalogue, Skill, SkillsView } from './skills'

export interface SkillGroup {
  key: string
  label: string // ~/.claude/skills, or "plugin superpowers 7.1.0"
  readers: string[] // the harnesses that read the folder
  skills: Skill[]
}

interface Root {
  path: string
  harness: string
  kind?: string
  active?: boolean
}

function rootsOf(catalogue: Catalogue): Root[] {
  const out: Root[] = []
  for (const raw of catalogue.roots ?? []) {
    const r = raw as Partial<Root> | null
    if (r && typeof r.path === 'string' && typeof r.harness === 'string') out.push({ path: r.path, harness: r.harness, kind: r.kind, active: r.active })
  }
  return out
}

function firstPath(entry: Skill): string {
  for (const raw of entry.installs ?? []) {
    const path = (raw as { path?: unknown } | null)?.path
    if (typeof path === 'string' && path) return path
  }
  return ''
}

function parent(path: string): string {
  const cut = Math.max(path.lastIndexOf('/'), path.lastIndexOf('\\'))
  return cut > 0 ? path.slice(0, cut) : path
}

function under(path: string, root: string): boolean {
  return path.startsWith(root + '/') || path.startsWith(root + '\\')
}

// groupSkills puts each skill under the deepest skills folder that holds it (its first install), in
// the order forge lists the folders; a skill outside every folder goes under its parent folder.
export function groupSkills(skills: Skill[], catalogue: Catalogue, view: SkillsView): SkillGroup[] {
  const home = catalogue.home ?? null
  const roots = rootsOf(catalogue)
  const byPath = new Map<string, Root[]>()
  for (const root of roots) byPath.set(root.path, [...(byPath.get(root.path) ?? []), root])
  const order = [...byPath.keys()]
  const deepest = [...order].sort((a, b) => b.length - a.length)
  const groups = new Map<string, SkillGroup>()
  for (const entry of skills) {
    const path = firstPath(entry)
    const root = deepest.find((r) => under(path, r))
    const key = root ?? parent(path)
    let group = groups.get(key)
    if (!group) {
      const rows = root ? (byPath.get(root) ?? []) : []
      const plugin = (entry.source as { kind?: unknown } | null)?.kind === 'plugin'
      group = {
        key,
        label: plugin ? view.sourceText(entry.source, home) : view.short(key, home) || 'Elsewhere',
        readers: [...new Set(rows.filter((r) => r.active !== false).map((r) => r.harness))],
        skills: [],
      }
      groups.set(key, group)
    }
    group.skills.push(entry)
  }
  const rank = (key: string) => {
    const i = order.indexOf(key)
    return i < 0 ? order.length : i
  }
  const out = [...groups.values()].sort((a, b) => rank(a.key) - rank(b.key) || a.label.localeCompare(b.label))
  for (const group of out) group.skills.sort((a, b) => a.name.localeCompare(b.name))
  return out
}

// needsLook says why a skill wants a look, or null: a problem forge found, a clash, no harness loads
// it, or a harness that reads its folder skips it.
export function needsLook(entry: Skill, view: SkillsView): string | null {
  if (entry.problem) return entry.problem
  if (view.clashes(entry)) return 'another skill answers to the same name'
  if (!entry.harnesses || !Object.keys(entry.harnesses).length) return 'no harness loads it'
  const skipped = Object.keys(entry.skipped ?? {})
  if (skipped.length) return `${skipped.join(' and ')} ${skipped.length === 1 ? 'skips' : 'skip'} it`
  return null
}

// loaders: the harnesses that load a skill or skip it, in forge's order.
export function loaders(entry: Skill, view: SkillsView, home: string | null): { harness: string; state: 'yes' | 'skip'; clash: boolean; title: string }[] {
  const out: { harness: string; state: 'yes' | 'skip'; clash: boolean; title: string }[] = []
  for (const harness of view.HARNESSES) {
    const cell = view.cellOf(entry, harness, home)
    if (cell.state !== 'none') out.push({ harness, state: cell.state, clash: cell.clash, title: cell.title })
  }
  return out
}

// brokenLinks: the links in a skills folder whose target is gone, worded for the panel's foot.
export function brokenLinks(catalogue: Catalogue, view: SkillsView): { path: string; target: string; readers: string[] }[] {
  const home = catalogue.home ?? null
  const out: { path: string; target: string; readers: string[] }[] = []
  for (const raw of catalogue.broken ?? []) {
    const item = raw as { path?: unknown; target?: unknown; readers?: unknown } | null
    if (typeof item?.path !== 'string') continue
    out.push({
      path: view.short(item.path, home),
      target: typeof item.target === 'string' ? item.target : '?',
      readers: Array.isArray(item.readers) ? item.readers.filter((r): r is string => typeof r === 'string') : [],
    })
  }
  return out
}
