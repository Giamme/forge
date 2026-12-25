// The installed skills as the Skills panel lists them: grouped by the folder they sit in (a harness's
// skills folder or a plugin's), each folder with the harnesses that read it, and what needs a look
// (a clash, a problem, a skill no harness loads, a skill a harness skips). Pure: the panel and its
// tests share it.
import type { Catalogue, Skill, SkillsView } from './skills'
import { listed } from './words'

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

// skillKey names a skill among the installed ones: two can have one name.
export const skillKey = (entry: Skill): string => entry.id ?? entry.name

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

// harnessesHere: the harnesses on PATH, in forge's order; every one where forge does not say.
export function harnessesHere(catalogue: Catalogue, view: SkillsView): string[] {
  const here = view.HARNESSES.filter((h) => catalogue.installed?.[h])
  return here.length ? here : view.HARNESSES
}

export interface Look {
  kind: 'problem' | 'clash' | 'not loaded' | 'skipped'
  why: string
}

// needsLook says why a skill wants a look, or null: a problem forge found, a clash, no harness here loads
// it, or one here reads its folder and skips it. What a harness that is not on PATH would do is no reason.
export function needsLook(entry: Skill, view: SkillsView, here: string[]): Look | null {
  if (entry.problem) return { kind: 'problem', why: entry.problem }
  if (view.clashes(entry)) return { kind: 'clash', why: 'Another skill answers to the same name.' }
  if (!here.some((h) => entry.harnesses?.[h])) return { kind: 'not loaded', why: 'No harness on this machine loads it.' }
  const skipped = here.filter((h) => entry.skipped?.[h])
  return skipped.length ? { kind: 'skipped', why: `${listed(skipped)} ${skipped.length === 1 ? 'skips' : 'skip'} it.` } : null
}

// whySkipped is why a harness leaves a skill out, said of it: forge's reason often names the harness itself ("codex skips a
// frontmatter that is not valid YAML").
export function whySkipped(title: string, harness: string): string {
  const why = title.replace(`${harness} skips it: `, '')
  return why.startsWith(`${harness} `) ? why.slice(harness.length + 1) : `skips it: ${why}`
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
