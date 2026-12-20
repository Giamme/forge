// forge's configuration (H7, #346, board 20 right): every key `forge config show --json` prints, for you
// or for a project's repository (GET /app/config[?project=ID], which runs it), with its value and where
// it comes from, and what an edit of it runs: `forge config set KEY VALUE [--repo DIR]`, or `unset`.
// Values that come from the environment the app started with are shown and never edited here.
import { usePref } from './prefs'
import { useRead } from './live'
import { arr, bool, nullable, obj, optional, rec, str, unknown, type Infer } from './shape'

const Gate = obj('gate', {
  mode: str,
  source: optional(nullable(str)),
  provider: optional(nullable(str)),
  model: optional(nullable(str)),
  skip: optional(nullable(str)),
  forced: optional(bool),
})

const RepoFile = obj('repo file', { exists: bool, content: nullable(str), note: optional(str) })

export const ConfigShow = obj('forge config', {
  registry: optional(obj('registry', { path: str, overridden: optional(bool), rows: arr(unknown) })),
  decide: optional(obj('decide', { gates: rec(Gate), user_path: optional(nullable(str)), repo_path: optional(nullable(str)) })),
  features: optional(rec(nullable(str))),
  profiles: optional(
    obj('profiles', {
      default: optional(nullable(obj('default profile', { name: nullable(str), level: nullable(str) }))),
      profiles: arr(obj('profile', { name: str, level: str, shadowed: optional(arr(str)), default: optional(bool) })),
    }),
  ),
  repo: optional(obj('repo', { path: str, files: rec(RepoFile) })),
  dataset: optional(obj('dataset', { path: str, enabled: bool })),
  env: optional(rec(str)),
})
export type ConfigShow = Infer<typeof ConfigShow>

// useConfig is `forge config show --json`, for a project's repository or (no project) yours only.
export function useConfig(project: string, version: unknown) {
  return useRead(project ? `/app/config?project=${encodeURIComponent(project)}` : '/app/config', ConfigShow, version)
}

export function useConfigProject() {
  return usePref<string>('config.project', '', (v): v is string => typeof v === 'string')
}

// The keys `forge config set` takes (scripts/forge-config.py KEYS, forge_side FEATURE_KEYS and their
// values, forge_decide GATES and MODES).
export const REPO_FILES = ['verify', 'setup', 'verify-subset'] as const
export const FEATURES: Record<string, { options?: string[]; fallback: string | null; hint: string }> = {
  retro: { options: ['off', 'on', 'deep'], fallback: 'off', hint: 'a look back over each run when it ends' },
  brief: { options: ['off', 'advisory', 'gated', 'strict'], fallback: 'off', hint: 'how much a brief of the plan binds the tasks' },
  'brief.scope': { options: ['task', 'wave', 'plan'], fallback: 'task', hint: 'what one brief covers' },
  'brief.model': { fallback: null, hint: 'a model spec, as a profile routes one: opus:high' },
  summaries: { options: ['off', 'on'], fallback: 'off', hint: 'a summary of each task as it ends' },
  'summaries.model': { fallback: null, hint: 'a model spec: haiku:medium' },
  'storage.compact': { options: ['auto', 'off'], fallback: 'auto', hint: "whether a run's start compacts the repository's idle runs" },
  'storage.warn-gb': { fallback: '20', hint: "gigabytes of a repository's forge files past which a run's start warns, or off" },
}
export const GATES = [
  'drift',
  'forward',
  'prompt',
  'memory-curate',
  'memory-slice',
  'memory-stale',
  'verify-discover',
  'coverage',
  'retry-addressed',
  'dwarf-message',
  'attribution',
  'findings',
] as const
export const MODES = ['off', 'shadow', 'on']

// An edit is one key `forge config set` (or unset) takes, as the editor shows it.
export interface Edit {
  key: string
  label: string // what the editor calls it: Mode, Provider, Model, Command…
  options?: string[] // a choice; otherwise text
  multiline?: boolean
  current: string
  unset: boolean // `forge config unset KEY` is allowed
  hint?: string
}

export type Group = 'repo' | 'feature' | 'gate' | 'fixed' | 'env'

export interface ConfigRow {
  id: string
  key: string
  value: string
  from: string
  group: Group
  edits: Edit[] // none: read only here
  note?: string
}

// rowsOf is every key of a `forge config show` answer, as the table lists them: the repository's
// files first (only when a project is picked), then your features, the decision-model gates, the
// read-only facts and the environment.
export function rowsOf(show: ConfigShow, withRepo: boolean): ConfigRow[] {
  const rows: ConfigRow[] = []
  if (withRepo && show.repo) {
    for (const name of REPO_FILES) {
      const file = show.repo.files[name]
      const content = file?.content?.trim() ?? ''
      rows.push({
        id: `repo.${name}`,
        key: `repo.${name}`,
        value: file?.exists ? content || (file.note ? `(${file.note})` : '(empty)') : '—',
        from: file?.exists ? '.forge' : 'not set',
        group: 'repo',
        edits: [
          {
            key: `repo.${name}`,
            label: name === 'setup' ? 'Setup command' : name === 'verify' ? 'Verify command' : 'Per-file verify command',
            multiline: true,
            current: content,
            unset: !!file?.exists,
            hint:
              name === 'verify-subset'
                ? 'holds {files} (the selected test files) or {changed} (the changed paths)'
                : `written to .forge/${name} in the repository`,
          },
        ],
        note: file?.note,
      })
    }
  }
  const features = show.features ?? {}
  for (const [key, spec] of Object.entries(FEATURES)) {
    const value = features[key] ?? spec.fallback
    const set = value !== spec.fallback
    rows.push({
      id: key,
      key,
      value: value ?? '—',
      from: set ? 'user' : 'default',
      group: 'feature',
      edits: [{ key, label: 'Value', options: spec.options, current: value ?? '', unset: set, hint: spec.hint }],
    })
  }
  const gates = show.decide?.gates ?? {}
  for (const gate of GATES) {
    const g = gates[gate]
    if (!g) continue
    const via = [g.provider, g.model].filter(Boolean).join('/')
    const value = [g.mode, via || null, g.forced && g.mode === 'on' ? 'forced' : null, g.skip ? `skipped: ${g.skip}` : null].filter(Boolean).join(' · ')
    const key = `decide.gate.${gate}`
    rows.push({
      id: key,
      key,
      value,
      from: g.source || 'default',
      group: 'gate',
      edits: [
        { key, label: 'Mode', options: MODES, current: g.mode, unset: false, hint: 'a gate is never unset: set it off' },
        { key: `${key}.provider`, label: 'Provider', current: g.provider ?? '', unset: false, hint: 'a provider forge decide knows' },
        { key: `${key}.model`, label: 'Model', current: g.model ?? '', unset: false, hint: "the provider's model name" },
      ],
    })
  }
  if (show.registry) {
    rows.push({
      id: 'registry',
      key: 'registry',
      value: `${show.registry.rows.length} rows`,
      from: show.registry.overridden ? 'FORGE_REGISTRY' : show.registry.path,
      group: 'fixed',
      edits: [],
      note: 'read only: edit registry.tsv in the checkout forge runs from',
    })
  }
  if (show.dataset) {
    rows.push({
      id: 'dataset',
      key: 'dataset',
      value: show.dataset.enabled ? 'on' : 'off',
      from: show.dataset.path,
      group: 'fixed',
      edits: [],
      note: 'FORGE_DATASET=off turns it off',
    })
  }
  for (const [name, value] of Object.entries(show.env ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    rows.push({ id: `env:${name}`, key: name, value, from: 'environment', group: 'env', edits: [], note: 'set in the environment the app started with' })
  }
  return rows
}
