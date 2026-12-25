// forge's setup, as the first-launch page shows it (GET /app/setup): what `forge setup show --json`
// prints, the models this machine can run (`forge models --json`), and forge's model profiles (`forge config profile list --json`, each with its body from
// `forge config profile show NAME --json`). The page only reads it; choosing a profile is a command
// (profile.use) that the confirm dialog shows first.
import { useMemo } from 'react'
import { useAsk } from './ask'
import { useFresh } from './fresh'
import type { ModelScan } from './profile-draft'
import { arr, bool, nullable, obj, optional, str, unknown } from './shape'

// Routing: the models of each role by difficulty, as forge model specs ("sonnet:high").
export interface Routing {
  dwarf?: Record<string, string[]>
  qa?: Record<string, string[]>
  planner?: string
  final_reviewer?: string
  escalate_after?: number
  escalate_effort?: boolean
}

export interface Profile {
  name: string
  level: string // builtin, user...
  shadowed?: string[]
  default: boolean
  problems?: string[] // why forge refuses a run with it, in its own words
  body?: { source?: string; routing?: Routing; policy?: Record<string, unknown> }
}

export interface Setup {
  setup: {
    agents?: string[]
    answers: Record<string, unknown>
    done: boolean
    file?: string
    where?: Record<string, { change: string; stored: string }>
  }
  profiles: {
    default: { name: string | null; level: string | null } | null
    profiles: Profile[]
    errors?: string[] // what forge left out of its settings files, and why
  }
  models?: ModelScan | null // forge models --json: null from a forge without it
  models_error?: string
}

// The setting that says the first-launch page was seen: it is shown once, and again from Settings.
export const SETUP_DONE_KEY = 'setup.done'

export function isDone(value: unknown): value is boolean {
  return typeof value === 'boolean'
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value)
const isSpec = (value: unknown): value is string => typeof value === 'string' && value !== ''

// without is a value less what a path of keys leads to, or less what stands in its way.
function without(value: Record<string, unknown>, [key, ...rest]: string[]): Record<string, unknown> {
  const { [key]: inner, ...others } = value
  return rest.length && isRecord(inner) ? { ...others, [key]: without(inner, rest) } : others
}

// readable is a profile that the pages can show, and save again. Its body is what the file holds, and one written by hand
// can hold anything: what forge names as a problem ("routing.qa.low: not a list…") and what is not as it writes it are
// left out.
export function readable(profile: Profile): Profile {
  if (!isRecord(profile.body)) return { ...profile, body: undefined }
  const body = (profile.problems ?? []).reduce((left, problem) => without(left, problem.split(': ')[0].split('.')), { ...profile.body } as Record<string, unknown>)
  if ('routing' in body) {
    const routing: Record<string, unknown> = isRecord(body.routing) ? { ...body.routing } : {}
    for (const role of ['dwarf', 'qa']) {
      const tiers = isRecord(routing[role]) ? Object.entries(routing[role]).filter(([, specs]) => Array.isArray(specs) && specs.every(isSpec)) : []
      if (tiers.length) routing[role] = Object.fromEntries(tiers)
      else delete routing[role]
    }
    for (const role of ['planner', 'final_reviewer']) if (!isSpec(routing[role])) delete routing[role]
    body.routing = routing
  }
  if (!isRecord(body.policy)) delete body.policy
  return { ...profile, body }
}

// What every page needs of the answer. They all read the same one (New run's in lib/plans.ts): a profile made on one is
// there on the next.
const SetupAnswer = obj('setup', {
  profiles: obj('profiles', {
    default: nullable(obj('default profile', { name: nullable(str) })),
    profiles: arr(obj('profile', { name: str, default: bool, body: optional(unknown) })),
  }),
  setup: optional(obj('setup answers', { answers: optional(obj('answers', { routing: optional(unknown) })) })),
})

// useSetup is forge's setup; again() reads it again (after a profile was chosen).
export function useSetup(): { value?: Setup; error?: string; again: () => void } {
  const [{ value: answer, error }, again] = useFresh('/app/setup', SetupAnswer)
  const value = useMemo(() => {
    if (!answer) return undefined
    const setup = answer as unknown as Setup
    return { ...setup, profiles: { ...setup.profiles, profiles: setup.profiles.profiles.map(readable) } }
  }, [answer])
  return { value, error: value ? undefined : error, again }
}

// The difficulties, in forge's order.
export const TIERS = ['low', 'medium', 'high'] as const

// useProfileUse makes a profile the default, or none (null), through `forge config profile use`, shown first.
export function useProfileUse(again: () => void) {
  const ask = useAsk()
  return (profile: Pick<Profile, 'name'> | null) =>
    ask(
      profile
        ? {
            title: `Route forge's runs by ${profile.name}?`,
            text: 'It becomes the default profile: every run uses it unless it names another. Runs at work keep theirs.',
            action: `Use ${profile.name}`,
            request: { kind: 'profile.use', name: profile.name },
            closeOnDone: true,
            onDone: again,
          }
        : {
            title: 'Go without a default profile?',
            text: 'Each run names its profile or its models then. Runs at work keep theirs.',
            action: 'Use none',
            request: { kind: 'profile.use', none: true },
            closeOnDone: true,
            onDone: again,
          },
    )
}
