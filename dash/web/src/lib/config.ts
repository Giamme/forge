// forge's configuration (H7, #346, board 20 right): every key `forge config show --json` prints, for you
// or for a project's repository (GET /app/config[?project=ID], which runs it), with its value and where
// it comes from, and what an edit of it runs: `forge config set KEY VALUE [--repo DIR]`, or `unset`.
// Values that come from the environment the app started with are shown and never edited here.
import { useFresh } from './fresh'
import { usePref } from './prefs'
import { arr, bool, nullable, obj, optional, rec, str, unknown, type Infer } from './shape'
import { upper } from './words'

const Gate = obj('gate', {
  mode: str,
  source: optional(nullable(str)),
  provider: optional(nullable(str)),
  model: optional(nullable(str)),
  skip: optional(nullable(str)),
  forced: optional(bool),
  ready: optional(bool), // on or in shadow, with a provider that can be asked
})

const RepoFile = obj('repo file', { exists: bool, content: nullable(str), note: optional(str) })

export const ConfigShow = obj('forge config', {
  registry: optional(obj('registry', { path: str, overridden: optional(bool), rows: arr(unknown) })),
  decide: optional(
    obj('decide', { gates: rec(Gate), providers: optional(rec(unknown)), user_path: optional(nullable(str)), repo_path: optional(nullable(str)), errors: optional(arr(str)) }),
  ),
  features: optional(rec(nullable(str))),
  profiles: optional(
    obj('profiles', {
      default: optional(nullable(obj('default profile', { name: nullable(str), level: nullable(str) }))),
      profiles: arr(obj('profile', { name: str, level: str, shadowed: optional(arr(str)), default: optional(bool), problems: optional(arr(str)) })),
      errors: optional(arr(str)),
    }),
  ),
  repo: optional(obj('repo', { path: str, files: rec(RepoFile) })),
  dataset: optional(obj('dataset', { path: str, enabled: bool })),
  env: optional(rec(str)),
})
export type ConfigShow = Infer<typeof ConfigShow>

// Unread is what forge could not take: a whole file, which then counts as empty, or a part of one.
export interface Unread {
  file: string | null
  why: string
  whole: boolean
}

// unreadOf reads what forge says it left out: "/home/me/.config/forge/decide.json: not valid JSON (…)".
export function unreadOf(errors: string[]): Unread[] {
  return [...new Set(errors)].map((error) => {
    const [, file, said] = /^(.+?\.json): (.+)$/s.exec(error) ?? []
    if (!file) return { file: null, why: upper(error), whole: false }
    const slip = /^not valid JSON \((.*): line (\d+) column (\d+) \(char \d+\)\)$/s.exec(said)
    if (slip) return { file, why: `Not valid JSON at line ${slip[2]}, column ${slip[3]}: ${slip[1]}.`, whole: true }
    if (said.startsWith("'utf-8' codec")) return { file, why: 'It is not UTF-8 text.', whole: true }
    // The rest names a key of the file first: "gates.drift.mode 'maybe' is not one of off, shadow, on".
    if (!/^(not valid JSON|not a JSON object|\[Errno)/.test(said)) return { file, why: said, whole: false }
    return { file, why: `${upper(said.replace(/^\[Errno \d+\] ([^:]+): .*$/s, '$1'))}.`, whole: true }
  })
}

// useConfig is `forge config show --json`, for a project's repository or (no project) yours only.
export function useConfig(project: string, version: unknown) {
  return useFresh(project ? `/app/config?project=${encodeURIComponent(project)}` : '/app/config', ConfigShow, version)
}

export function useConfigProject() {
  return usePref<string>('config.project', '', (v): v is string => typeof v === 'string')
}

// The keys `forge config set` takes (scripts/forge-config.py KEYS, forge_side FEATURE_KEYS and their
// values, forge_decide GATES and MODES), each with a name and what it does, in the words of forge's reference
// (references/decompose-opt-in.md, references/decision-models.md).
interface Said {
  title: string
  about: string
}

export const REPO_FILES = ['verify', 'setup', 'verify-subset'] as const
const REPO_SAID: Record<(typeof REPO_FILES)[number], Said> = {
  verify: { title: 'Verify command', about: 'What proves the work: forge runs it on the combined result. Of several lines, each has to pass.' },
  setup: { title: 'Setup command', about: 'Runs once in each new worktree, before an agent starts: installs, builds, copies.' },
  'verify-subset': { title: 'Command for some tests', about: 'Runs only the test files it is given: the quick checks before a review use it.' },
}

export type Group = 'repo' | 'runs' | 'storage' | 'gate' | 'fixed' | 'env'

interface Feature extends Said {
  group: 'runs' | 'storage'
  options?: { value: string; label: string }[]
  fallback: string | null
  hint?: string
}

export const FEATURES: Record<string, Feature> = {
  retro: {
    group: 'runs',
    title: 'Retro notes',
    about: 'Agents note what got in their way, and a report closes the run. Deep also looks for warning signs in the run’s records.',
    options: [
      { value: 'off', label: 'Off' },
      { value: 'on', label: 'On' },
      { value: 'deep', label: 'Deep' },
    ],
    fallback: 'off',
  },
  brief: {
    group: 'runs',
    title: 'Brief',
    about: 'A model reads each task first and asks what is not clear. Advisory goes on with its defaults, gated holds a task with a question that must be answered, strict starts nothing before you answer.',
    options: [
      { value: 'off', label: 'Off' },
      { value: 'advisory', label: 'Advisory' },
      { value: 'gated', label: 'Gated' },
      { value: 'strict', label: 'Strict' },
    ],
    fallback: 'off',
  },
  'brief.scope': {
    group: 'runs',
    title: 'What an answer may change',
    about: 'The task it is about, the other tasks of its wave, or the whole plan. A change to a wave or a plan waits for your yes.',
    options: [
      { value: 'task', label: 'Task' },
      { value: 'wave', label: 'Wave' },
      { value: 'plan', label: 'Plan' },
    ],
    fallback: 'task',
  },
  'brief.model': { group: 'runs', title: 'Model of the brief', about: 'A plan with a brief needs one.', fallback: null, hint: 'A model as a profile names one: opus:high' },
  summaries: {
    group: 'runs',
    title: 'Task summaries',
    about: 'A few plain sentences on what each task did, kept up to date while the run goes on.',
    options: [
      { value: 'off', label: 'Off' },
      { value: 'on', label: 'On' },
    ],
    fallback: 'off',
  },
  'summaries.model': { group: 'runs', title: 'Model of the summaries', about: 'A plan with summaries needs one. A small model does.', fallback: null, hint: 'A model as a profile names one: haiku:medium' },
  'storage.compact': {
    group: 'storage',
    title: 'Compact by itself',
    about: 'The start of a run packs the idle runs of the same repository, in the background.',
    options: [
      { value: 'auto', label: 'Auto' },
      { value: 'off', label: 'Off' },
    ],
    fallback: 'auto',
  },
  'storage.warn-gb': {
    group: 'storage',
    title: 'Warn past',
    about: 'The start of a run warns when a repository’s forge files take more than this many gigabytes.',
    fallback: '20',
    hint: 'A number of gigabytes, or off',
  },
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
type Gate = (typeof GATES)[number]

// What each gate does once it is on, in the order a run meets them.
const GATE_SAID: Record<Gate, Said> = {
  prompt: { title: 'Unclear tasks', about: 'Sends a task whose prompt no reviewer could judge back to the planner, once.' },
  coverage: { title: 'Missed requirements', about: 'Sends a requirement that no task covers back to the planner, once.' },
  drift: { title: 'Files a task does not name', about: 'Adds a file the task will likely touch, before the waves are worked out.' },
  forward: { title: 'Tasks in the wrong order', about: 'Makes a task wait for a later one it is written against.' },
  'dwarf-message': { title: 'Work that did not finish', about: 'Skips the review of a try that says it did not finish, and stops a task that asks what only you can answer.' },
  'retry-addressed': { title: 'Retries that miss the point', about: 'Sends a retry back without a review when it leaves a blocking finding untouched.' },
  'verify-discover': { title: 'No verify command', about: 'Picks one of the repository’s own commands when none is set.' },
  attribution: { title: 'Which task broke it', about: 'After a failed check of the combined work, looks at the likeliest task first.' },
  findings: { title: 'Findings to file', about: 'Turns a finding that repeats an open issue into a comment on it, and picks the concrete ones to file.' },
  'memory-curate': { title: 'New facts for the memory', about: 'Refiles, merges or holds back a fact before it is kept.' },
  'memory-slice': { title: 'Memory an agent reads', about: 'Leaves out the lines its role does not need.' },
  'memory-stale': { title: 'Old facts in the memory', about: 'Drops a fact that is no longer true, on a deep prune.' },
}
const GATE_ORDER = Object.keys(GATE_SAID) as Gate[]

// PAGES_SETTING is how the reviews of a repository see its web pages (lib/project-screens.ts): git keeps it, and no file.
export const PAGES_SETTING = 'Pages in its reviews'

// REPO_SETTINGS are the names of the settings a repository has of its own.
export const REPO_SETTINGS = [...REPO_FILES.map((file) => REPO_SAID[file].title), PAGES_SETTING]

// CONFIG_SETTINGS are the names the page gives these keys. Each is found by its key too: retro, repo.verify.
export const CONFIG_SETTINGS: { name: string; also: string }[] = [
  ...REPO_FILES.map((file) => ({ name: REPO_SAID[file].title, also: `repo.${file} repository` })),
  { name: PAGES_SETTING, also: 'forge.screens repository screenshots pictures browser dev server preview' },
  { name: 'Profile', also: 'default profile' },
  ...Object.entries(FEATURES).map(([key, { title }]) => ({ name: title, also: key })),
  ...GATE_ORDER.map((gate) => ({ name: GATE_SAID[gate].title, also: `decide.gate.${gate}` })),
  { name: 'Models forge can run', also: 'registry' },
  { name: 'Run dataset', also: 'what forge learns from' },
]

export const MODES = [
  { value: 'off', label: 'Off' },
  { value: 'shadow', label: 'Shadow' },
  { value: 'on', label: 'On' },
]

// An edit is one key `forge config set` (or unset) takes, as the page shows it.
export interface Edit {
  key: string
  label: string // what the page calls it: Mode, Provider, Model, Command…
  options?: { value: string; label: string }[] // a choice; otherwise text
  multiline?: boolean
  current: string
  unset: boolean // `forge config unset KEY` is allowed
  hint?: string
}

export interface ConfigRow extends Said {
  id: string
  key: string
  value: string | null // null: not set
  from: string // default, user, .forge, environment…
  group: Group
  edits: Edit[] // none: read only here
  note?: string // what is off about it, or why it is only read here
}

// rowsOf is every key of a `forge config show` answer, as the page lists them: the repository's
// files first (only when a project is picked), then your features, the decision-model gates, the
// read-only facts and the environment.
export function rowsOf(show: ConfigShow, withRepo: boolean): ConfigRow[] {
  const rows: ConfigRow[] = []
  if (withRepo && show.repo) {
    for (const name of REPO_FILES) {
      const file = show.repo.files[name]
      const content = file?.content?.trim() ?? ''
      rows.push({
        ...REPO_SAID[name],
        id: `repo.${name}`,
        key: `repo.${name}`,
        value: file?.exists ? content || null : null,
        from: file?.exists ? '.forge' : 'default',
        group: 'repo',
        edits: [
          {
            key: `repo.${name}`,
            label: REPO_SAID[name].title,
            multiline: true,
            current: content,
            unset: !!file?.exists,
            hint: name === 'verify-subset' ? 'Holds {files}, the test files picked, or {changed}, the paths changed.' : `Written to .forge/${name} in the repository.`,
          },
        ],
        note: file?.note,
      })
    }
  }
  const features = show.features ?? {}
  for (const [key, { title, about, group, options, fallback, hint }] of Object.entries(FEATURES)) {
    const value = features[key] ?? fallback
    const set = value !== fallback
    rows.push({
      id: key,
      key,
      title,
      about,
      value,
      from: set ? 'user' : 'default',
      group,
      edits: [{ key, label: title, options, current: value ?? '', unset: set, hint }],
      note: missingModel(key, features),
    })
  }
  const gates = show.decide?.gates ?? {}
  for (const gate of GATE_ORDER) {
    const g = gates[gate]
    if (!g) continue
    const key = `decide.gate.${gate}`
    rows.push({
      ...GATE_SAID[gate],
      id: key,
      key,
      value: g.mode,
      from: g.source || 'default',
      group: 'gate',
      edits: [
        { key, label: 'Mode', options: MODES, current: g.mode, unset: false },
        { key: `${key}.provider`, label: 'Provider', current: g.provider ?? '', unset: false },
        { key: `${key}.model`, label: 'Model', current: g.model ?? '', unset: false, hint: 'The provider’s own name for it' },
      ],
      note:
        [
          g.skip ? `Skipped: ${g.skip}` : null,
          g.ready === false && g.mode !== 'off' && !g.skip ? 'It does nothing yet: it has no provider to ask' : null,
          g.forced && g.mode === 'on' ? 'On without a passing replay (forced)' : null,
        ]
          .filter(Boolean)
          .join('. ') || undefined,
    })
  }
  if (show.registry) {
    rows.push({
      id: 'registry',
      key: 'registry',
      title: 'Models forge can run',
      about: 'Edited in registry.tsv, in the checkout forge runs from.',
      value: `${show.registry.rows.length} rows`,
      from: show.registry.overridden ? 'FORGE_REGISTRY' : show.registry.path,
      group: 'fixed',
      edits: [],
    })
  }
  if (show.dataset) {
    rows.push({
      id: 'dataset',
      key: 'dataset',
      title: 'Run dataset',
      about: 'What forge learns from: the facts of each run, kept on this computer. FORGE_DATASET=off turns it off.',
      value: show.dataset.enabled ? 'on' : 'off',
      from: show.dataset.path,
      group: 'fixed',
      edits: [],
    })
  }
  for (const [name, value] of Object.entries(show.env ?? {}).sort(([a], [b]) => a.localeCompare(b))) {
    rows.push({ id: `env:${name}`, key: name, title: name, about: '', value, from: 'environment', group: 'env', edits: [] })
  }
  return rows
}

// missingModel is what a brief or the summaries lack: they are on, and no model writes them.
function missingModel(key: string, features: Record<string, string | null>): string | undefined {
  const of = key === 'brief.model' ? 'brief' : key === 'summaries.model' ? 'summaries' : null
  if (!of || features[key] || (features[of] ?? 'off') === 'off') return undefined
  return of === 'brief' ? 'The brief is on and has no model: forge will not plan with it.' : 'Summaries are on and have no model: forge will not plan with them.'
}

// What a value may name: the models of forge's registry, and the providers a check can ask.
export interface Known {
  aliases: string[]
  providers: string[]
}

export function knownOf(show: ConfigShow): Known {
  const named = (show.registry?.rows ?? []).map((row) => (row as { alias?: unknown } | null)?.alias)
  return {
    aliases: [...new Set(named.filter((alias): alias is string => typeof alias === 'string'))],
    providers: Object.keys(show.decide?.providers ?? {}),
  }
}

export const isModelKey = (key: string) => key === 'brief.model' || key === 'summaries.model'
export const isProviderKey = (key: string) => key.startsWith('decide.gate.') && key.endsWith('.provider')

// problemOf says in a sentence why forge would not take a value, before it is asked; null when nothing is known
// against it. forge itself has the last word.
export function problemOf(key: string, value: string, { aliases }: Known): string | null {
  if (value.startsWith('-')) return key === 'storage.warn-gb' ? 'Write a number of gigabytes over 0, or off.' : 'It cannot start with a dash.'
  if (key === 'storage.warn-gb') {
    const size = Number(value)
    return value === 'off' || (size > 0 && Number.isFinite(size)) ? null : 'Write a number of gigabytes over 0, or off.'
  }
  if (key === 'repo.verify-subset') return /\{(files|changed)\}/.test(value) ? null : 'It has to hold {files} or {changed}.'
  if (isModelKey(key)) {
    const [alias] = value.split(':')
    if (/\s/.test(value)) return 'A model is written without a space: opus:high.'
    return aliases.length === 0 || aliases.includes(alias) ? null : `forge has no model called ${alias}.`
  }
  return null
}

// isSet: a row that is not as forge comes. What is only read (the registry, the dataset) never is.
export function isSet(row: ConfigRow): boolean {
  return row.group !== 'fixed' && row.from !== 'default'
}
