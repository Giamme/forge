// A model profile in plain words: who writes, who checks and who plans, by how hard a task is. And what a profile
// lacks on this machine: the models that do not run here, and the harnesses that run them.
import { harnessOf, hereOf, poolOf, usableHere, type ModelScan, type Pool } from './profile-draft'
import { TIERS, type Profile } from './setup'
import { listed } from './words'

const HARD: Record<(typeof TIERS)[number], string> = { low: 'easy', medium: 'medium', high: 'hard' }

// modelName is the model of a spec as one says it: its alias, or the end of an id that names a provider.
export function modelName(spec: string): string {
  const alias = spec.split(':')[0]
  return alias.slice(alias.lastIndexOf('/') + 1)
}

// alone is the model that has a role to itself, however hard a task is.
function alone(pool: Pool): string | undefined {
  const who = TIERS.map((tier) => [...new Set(pool[tier].map(modelName))])
  return who.every((names) => names.length === 1 && names[0] === who[0][0]) ? who[0][0] : undefined
}

// byHardness says who does what of a role: "haiku writes the easy tasks, sonnet the medium ones and opus the hard ones".
function byHardness(pool: Pool, does: string): string {
  const parts: { who: string; tiers: (typeof TIERS)[number][] }[] = []
  for (const tier of TIERS) {
    const who = listed([...new Set(pool[tier].map(modelName))], 'or')
    if (!who) continue
    const same = parts.find((part) => part.who === who)
    if (same) same.tiers.push(tier)
    else parts.push({ who, tiers: [tier] })
  }
  if (parts.length === 1 && parts[0].tiers.length === TIERS.length) return `${parts[0].who} ${does} every task`
  return listed(parts.map(({ who, tiers }, n) => `${who} ${n === 0 ? `${does} ` : ''}the ${listed(tiers.map((tier) => HARD[tier]))} ${n === 0 ? 'tasks' : 'ones'}`))
}

// repairsFindings says whether the reviewer of a profile repairs the small findings it confirms.
export function repairsFindings(profile: Pick<Profile, 'body'> | undefined): boolean {
  return profile?.body?.policy?.review_fixes === true
}

// profileWords are a profile's roles in words: who writes on its own, then who checks, plans and reads the whole run.
export function profileWords(profile: Profile): { writes: string; rest: string } {
  const routing = profile.body?.routing
  const [writes, checks] = [poolOf(routing?.dwarf), poolOf(routing?.qa)]
  const planner = routing?.planner ? modelName(routing.planner) : ''
  const last = [repairsFindings(profile) && 'the reviewer repairs small findings itself', routing?.final_reviewer && `${modelName(routing.final_reviewer)} reads the whole run at its end`].filter(Boolean).join('; ')
  const checker = alone(checks)
  if (checker && checker === planner && alone(writes) === checker) return { writes: `${checker} does everything: it writes, checks and plans`, rest: last }
  const others = checker && checker === planner ? [`${checker} checks every task and plans`] : [byHardness(checks, 'checks'), planner && `${planner} plans`]
  return { writes: byHardness(writes, 'writes'), rest: [...others, last].filter(Boolean).join('; ') }
}

// standingOf says what a run goes by when it names no profile: the default, nothing, or a default that forge cannot take.
// Such a one stops the run.
export function standingOf(name: string | null | undefined, profiles: Pick<Profile, 'name' | 'problems'>[]): { text: string; stops: boolean } {
  if (!name) return { text: 'No default profile: each run names its models.', stops: false }
  const profile = profiles.find((p) => p.name === name)
  if (!profile) return { text: `The default profile, ${name}, is not here. Until another is, a run that names none stops.`, stops: true }
  if (profile.problems?.length) return { text: `forge cannot use the default profile, ${name}. Until it is mended, a run that names none stops.`, stops: true }
  return { text: `Every run uses ${name} unless it names another.`, stops: false }
}

function specsOf(profile: Profile): string[] {
  const routing = profile.body?.routing
  const pools = [poolOf(routing?.dwarf), poolOf(routing?.qa)].flatMap((pool) => TIERS.flatMap((tier) => pool[tier]))
  return [...pools, routing?.planner, routing?.final_reviewer].filter((spec): spec is string => !!spec)
}

// harnessFor is the harness that runs all of these profiles alone, when one does.
export function harnessFor(profiles: Profile[], scan: ModelScan | null | undefined): string | undefined {
  if (!scan) return undefined
  const all = new Set(profiles.flatMap(specsOf).map((spec) => harnessOf(spec, scan)))
  return all.size === 1 ? [...all][0] : undefined
}

export interface Lack {
  models: string[] // its models that do not run here
  harnesses: string[] // what forge runs them on, none of it here
  elsewhere: boolean // each of them runs on another harness that is here: a copy of the profile can say so
}

// lackOf is what a profile lacks on this machine, or null when all of it runs here (or nothing is known yet).
export function lackOf(profile: Profile, scan: ModelScan | null | undefined): Lack | null {
  if (!scan) return null
  const specs = specsOf(profile).filter((spec) => !usableHere(spec, scan))
  if (!specs.length) return null
  return {
    models: [...new Set(specs.map(modelName))],
    harnesses: [...new Set(specs.flatMap((spec) => harnessOf(spec, scan) ?? []))],
    elsewhere: specs.every((spec) => hereOf(spec, scan)),
  }
}
