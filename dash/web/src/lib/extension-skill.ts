// The skill that an extension brings for the person's agents outside the app (manifest skills): what it says, the folders it
// would go into and for which harnesses, what holds each now, and the copies that are there. forge says all of it (GET
// /app/extensions/skills, `forge skills install --extension … --dry-run`) and changes it, through the app's commands.
import type { CommandRequest, CommandState, LibraryRequest } from './commands'
import { outputJSON, whyFailed } from './commands'
import type { Extension } from './extensions'
import { useFresh } from './fresh'
import { arr, bool, literal, nullable, obj, optional, str, unknown, type Infer } from './shape'
import { listed } from './words'

// What holds a folder: nothing, the extension's skill as it is now or as it was before, a copy of it that somebody changed, or
// what is not the extension's at all: a skill put there by hand, from the marketplace or of another extension, or a link.
const Holder = literal('none', 'current', 'stale', 'changed', 'hand', 'market', 'other', 'link')

const Target = obj('a folder for the skill', {
  skill: str,
  folder: str,
  for: arr(str),
  holder: Holder,
  detail: optional(unknown),
  difference: optional(nullable(str)),
})
export type SkillTarget = Infer<typeof Target>

const Brought = obj('a skill of an extension', {
  name: str,
  description: str,
  text: str,
  files: arr(str),
  allows: arr(str), // what Claude Code does without asking while it uses the skill
  runs: arr(str), // commands that run as it loads
})

export const SkillPlan = obj('the skill of an extension', {
  digest: str,
  home: optional(str),
  skills: arr(Brought),
  targets: arr(Target),
  // brought is false for a copy of a skill that the extension had once and brings no more.
  copies: arr(obj('a copy of the skill', { skill: str, folder: str, changed: arr(str), brought: bool })),
  notes: arr(str),
})
export type SkillPlan = Infer<typeof SkillPlan>

const pathOf = (e: Extension, scope: string) => `/app/extensions/skills?key=${encodeURIComponent(e.key)}${scope ? `&project=${encodeURIComponent(scope)}` : ''}`

export const bringsSkill = (e: Extension) => (e.manifest?.skills ?? []).length > 0

// useSkillPlan reads it anew when the extension's files changed, when the person comes back, and after each change of the app's.
// One that brings no skill may have left one behind, from before an update.
export function useSkillPlan(e: Extension, scope: string) {
  const [plan] = useFresh(pathOf(e, scope), SkillPlan, e.hash)
  return plan
}

export const planPath = pathOf

// SkillStand is what a person has to know of it at a glance.
export interface SkillStand {
  fresh: SkillTarget[] // would be new
  stale: SkillTarget[] // the extension's of before: an update brings them along
  current: SkillTarget[]
  changed: SkillTarget[] // somebody changed it since: theirs now
  taken: SkillTarget[] // holds something else of that name
  there: boolean // any copy of it, in whatever folder
  left: SkillPlan['copies'] // copies of a skill that it brings no more
}

export function standOf(plan: SkillPlan): SkillStand {
  const held = (...holders: SkillTarget['holder'][]) => plan.targets.filter((t) => holders.includes(t.holder))
  return { fresh: held('none'), stale: held('stale'), current: held('current'), changed: held('changed'), taken: held('hand', 'market', 'other', 'link'), there: plan.copies.some((c) => c.brought), left: plan.copies.filter((c) => !c.brought) }
}

// holdsWords says of a folder what is in it, and so what becomes of it.
export function holdsWords({ holder, detail }: Pick<SkillTarget, 'holder' | 'detail'>): string {
  switch (holder) {
    case 'none':
      return 'not there yet'
    case 'current':
      return 'up to date'
    case 'stale':
      return 'as it was before an update'
    case 'changed':
      return `changed by hand since${Array.isArray(detail) && detail.length ? ` (${listed(detail.slice(0, 3).map(String))})` : ''}: it stays as it is`
    case 'hand':
      return 'holds a skill of that name that was put there by hand: it stays'
    case 'market':
      return 'holds a skill of that name from the marketplace: it stays'
    case 'other':
      return `holds the skill of another extension${typeof detail === 'string' ? `, ${detail}` : ''}: it stays`
    case 'link':
      return 'is a link to another folder: it stays'
  }
}

export const shortPath = (path: string, home?: string): string => {
  const at = home?.replace(/[\\/]+$/, '')
  return at && (path.startsWith(`${at}/`) || path.startsWith(`${at}\\`)) ? `~${path.slice(at.length)}` : path
}

// The commands for it. expect is the digest of what was shown, so that nothing else is put there.
export function skillRequest(kind: 'install' | 'update', e: Extension, scope: string, expect: string, force = false): LibraryRequest {
  if (kind === 'update') return { kind: 'skills.update', extension: e.key, root: scope, expect }
  return { kind: 'skills.install', extension: e.key, root: scope, expect, ...(force ? { force } : {}) }
}

export function skillRemoval(e: Extension, scope: string, force = false): LibraryRequest {
  return { kind: 'skills.remove', extension: e.key, root: scope, ...(force ? { force } : {}) }
}

// wishOf is what the card's key does with the skill, besides what it allows: put it there the first time, and bring along what
// is there when the extension changed. Nothing when there is nothing to do, or not yet known what.
export function wishOf(e: Extension, scope: string, plan: SkillPlan | undefined): CommandRequest | undefined {
  if (!plan) return undefined
  const { fresh, stale } = standOf(plan)
  if (e.state === 'changed') return stale.length ? skillRequest('update', e, scope, plan.digest) : undefined
  return fresh.length || stale.length ? skillRequest('install', e, scope, plan.digest) : undefined
}

export interface SkillOutcome {
  done: string[] // written, or removed
  kept: { folder: string; why: string }[]
}

// outcomeOf is what one of these commands did, in its own answer; null when it failed before it did anything.
export function outcomeOf(state: CommandState): SkillOutcome | null {
  const answer = outputJSON(state)[0] as { done?: unknown; removed?: unknown; skipped?: unknown } | undefined
  if (!answer || typeof answer !== 'object') return null
  const texts = (value: unknown) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === 'string') : [])
  const kept = (Array.isArray(answer.skipped) ? answer.skipped : []).filter((s): s is { folder: string; why: string } => typeof (s as { folder?: unknown })?.folder === 'string')
  return { done: [...texts(answer.done), ...texts(answer.removed)], kept: kept.map(({ folder, why }) => ({ folder, why: String(why) })) }
}

// failureOf is why one of them came to nothing, or undefined when it did what it said.
export function failureOf(state: CommandState): string | undefined {
  return outcomeOf(state) ? undefined : (whyFailed(state) ?? state.detail ?? 'forge did not say why')
}
