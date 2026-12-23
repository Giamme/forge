// forge's setup, as the first-launch page shows it (GET /app/setup): what `forge setup show --json`
// prints, the models this machine can run (`forge models --json`), and forge's model profiles (`forge config profile list --json`, each with its body from
// `forge config profile show NAME --json`). The page only reads it; choosing a profile is a command
// (profile.use) that the confirm dialog shows first.
import { useCallback, useEffect, useState } from 'react'
import { api } from './api'
import { useAsk } from './ask'
import type { ModelScan } from './profile-draft'

// Routing: the models of each role by difficulty, as forge model specs ("sonnet:high").
export interface Routing {
  dwarf?: Record<string, string[]>
  qa?: Record<string, string[]>
  planner?: string
  final_reviewer?: string
  escalate_after?: number
}

export interface Profile {
  name: string
  level: string // builtin, user...
  shadowed?: string[]
  default: boolean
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
  }
  models?: ModelScan | null // forge models --json: null from a forge without it
  models_error?: string
}

// The setting that says the first-launch page was seen: it is shown once, and again from Settings.
export const SETUP_DONE_KEY = 'setup.done'

export function isDone(value: unknown): value is boolean {
  return typeof value === 'boolean'
}

// useSetup reads forge's setup once; again() reads it again (after a profile was chosen).
export function useSetup(): { value?: Setup; error?: string; again: () => void } {
  const [state, setState] = useState<{ value?: Setup; error?: string }>({})
  const [round, setRound] = useState(0)
  useEffect(() => {
    let current = true
    api.get<Setup>('/app/setup').then(
      (value) => current && setState({ value }),
      (error: unknown) => current && setState({ error: error instanceof Error ? error.message : String(error) }),
    )
    return () => {
      current = false
    }
  }, [round])
  const again = useCallback(() => setRound((n) => n + 1), [])
  return { ...state, again }
}

// The difficulties, in forge's order.
export const TIERS = ['low', 'medium', 'high'] as const

// useProfileUse makes a profile the default, or none (null), through `forge config profile use`, shown first.
export function useProfileUse(again: () => void) {
  const ask = useAsk()
  return (profile: Profile | null) =>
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
