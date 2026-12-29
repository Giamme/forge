// forge configuration (H7, #346, board 20 right): every key `forge config show` prints, for you or for a
// project's repository, in words: what it does, how it is set and where that comes from. A choice is a bank, a text
// opens in place; either asks first, with the exact command it runs (`forge config set KEY VALUE [--repo DIR]`, or
// `unset`), and the page is read again after it, so it shows what forge itself now reads. Values from the
// environment and the registry are shown, never edited.
import { useId, useMemo, useState, type ReactNode } from 'react'
import { CommandLine } from '@/components/command-line'
import { AgainKey } from '@/components/again-key'
import { Icon } from '@/components/icons'
import { PathKeys } from '@/components/path-keys'
import { Reading, Say } from '@/components/say'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Textarea } from '@/components/ui/textarea'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useAsk } from '@/lib/ask'
import { isModelKey, isProviderKey, isSet, knownOf, problemOf, REPO_SETTINGS, rowsOf, useConfig, useConfigProject, type ConfigRow, type ConfigShow, type Edit, type Group, type Known } from '@/lib/config'
import { useKept } from '@/lib/kept'
import { standingOf } from '@/lib/profile-words'
import { useProjectScreens } from '@/lib/project-screens'
import { useProjects, type ProjectRow } from '@/lib/projects'
import { useProfileUse } from '@/lib/setup'
import { useTyped } from '@/lib/typed'
import { cn, shellWord } from '@/lib/utils'
import { ByHandKey } from './harness-parts'
import { TextLink } from './home-parts'
import { Choices } from './library-parts'
import { PagesRow } from './pages-row'
import { SettingRow, SettingsColumn, SettingsGroup, SettingsNote } from './setting-parts'
import { UnreadConfig } from './unread-config'

type Which = 'all' | 'set'

// The groups after the repository's own, in the order they show.
const GROUPS: { id: Exclude<Group, 'repo'>; title: string; about: string }[] = [
  { id: 'runs', title: 'Every run', about: 'What a new plan starts with. A plan keeps what it was made with, so a change reaches later plans only.' },
  {
    id: 'gate',
    title: 'Checks by a small model',
    about: 'A small hosted model answers narrow questions while a run is planned and worked on. Shadow asks and only records. On acts on the answer, once a replay of recorded questions has passed. None ever changes a verdict or makes work pass.',
  },
  { id: 'storage', title: 'Disk', about: 'What forge keeps of its runs. How much that is stands under Storage.' },
  { id: 'env', title: 'From the environment', about: 'Set where the app was started. They win over the settings above, and change only there.' },
  { id: 'fixed', title: 'Read here only', about: 'Where forge has its models, and what it learns from.' },
]

export default function ForgeConfigPanel() {
  const [project, setProject] = useConfigProject()
  const [version, setVersion] = useState(0)
  const [projects] = useProjects()
  const choices = (projects.value?.projects ?? []).filter((p) => p.exists)
  // The repository of the last time is asked about at once, and shown when the list says that it is still there.
  const known = choices.some((p) => p.id === project) || (!projects.value && !projects.error)
  const asked = known ? project : ''
  const [show, again] = useConfig(asked, version)
  const [which, setWhich] = useKept<Which>('config.which', 'all')
  const [pages, pagesChanged] = useProjectScreens(asked || null)
  const rows = useMemo(() => (show.value ? rowsOf(show.value, !!asked) : []), [show.value, asked])
  const root = choices.find((p) => p.id === asked)
  const set = rows.filter(isSet)
  const shown = which === 'set' ? set : rows
  // The default profile is a row too: it counts as one, and as set when there is one.
  const profiles = show.value?.profiles?.profiles.length ? show.value.profiles : null
  const named = !!profiles?.default?.name
  // So is how the repository's pages are seen, which git keeps.
  const seen = root && pages.value
  const seenSet = !!seen && seen.setting !== 'auto'
  const changed = () => {
    setVersion((n) => n + 1)
    again()
    pagesChanged()
  }

  if (!show.value || (asked && !root)) return <Reading what="the configuration" error={show.value ? null : show.error} />
  const change = { project: root, known: knownOf(show.value), onChanged: changed }
  const own = shown.filter((row) => row.group === 'repo')
  return (
    <SettingsColumn slot="forge-config" data-scroll-key="forge-config" onMissing={() => setWhich('all')}>
      <div className="-mb-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        <p className="m-0 min-w-0 flex-1 basis-[300px] text-body text-muted-foreground">
          What <span className="mono-code text-ink-2">forge config show</span> prints, in words.
        </p>
        <Choices
          label="Show"
          value={which}
          options={[
            { value: 'all', label: 'All', count: rows.length + (profiles ? 1 : 0) + (seen ? 1 : 0) },
            { value: 'set', label: 'Set', count: set.length + (named ? 1 : 0) + (seenSet ? 1 : 0) },
          ]}
          onChange={setWhich}
        />
        <AgainKey label="Read the configuration again" tip="Read the configuration again (forge config show)" onAgain={changed} />
      </div>
      <UnreadConfig errors={[...(show.value.decide?.errors ?? []), ...(show.value.profiles?.errors ?? [])]} onAgain={changed} />
      <SettingsGroup
        id="config-repo"
        title="A repository’s own"
        about="Kept in its .forge folder, so everybody who works on it has them."
        action={
          <NativeSelect size="sm" aria-label="Repository" value={asked} onChange={(e) => setProject(e.target.value)} className="max-w-[240px]">
            <NativeSelectOption value="">Pick a repository</NativeSelectOption>
            {choices.map((p) => (
              <NativeSelectOption key={p.id} value={p.id}>
                {p.name}
              </NativeSelectOption>
            ))}
          </NativeSelect>
        }
      >
        {own.map((row) => (
          <KeyRow key={`${asked}:${row.id}`} row={row} {...change} />
        ))}
        {seen && (which === 'all' || seenSet) && <PagesRow key={asked} project={root} now={seen} onChanged={pagesChanged} />}
        {own.length === 0 && !seenSet && (
          <SettingsNote instead={REPO_SETTINGS}>
            {asked ? 'It sets none of them.' : choices.length ? 'Pick one to read and change its commands, and how its reviewers see its pages.' : 'A repository forge ran in shows here.'}
          </SettingsNote>
        )}
      </SettingsGroup>
      {GROUPS.map((group) => {
        const mine = shown.filter((row) => row.group === group.id)
        const profile = group.id === 'runs' && !!profiles && (which === 'all' || named)
        if (!mine.length && !profile) return null
        return (
          <SettingsGroup key={group.id} id={`config-${group.id}`} title={group.title} about={group.about}>
            {profile && <DefaultProfile profiles={profiles} onChanged={changed} />}
            {mine.map((row) => (group.id === 'env' || group.id === 'fixed' ? <Read key={row.id} row={row} /> : <KeyRow key={row.id} row={row} {...change} />))}
          </SettingsGroup>
        )
      })}
      {which === 'set' && set.length === 0 && !named && !seenSet && <Say>Nothing is set: forge runs as it comes.</Say>}
    </SettingsColumn>
  )
}

interface Change {
  project: ProjectRow | undefined
  known: Known
  onChanged(): void
}

// KeyRow is a key that can be set: a bank for a choice, else its value and a key that opens its text in place. A gate
// has both: its mode, and the provider and the model it asks.
function KeyRow({ row, ...change }: { row: ConfigRow } & Change) {
  const [first, ...more] = row.edits
  const [open, setOpen] = useKept(`config.open:${change.project?.id ?? ''}:${row.id}`, false)
  const { set, unset } = useChange(change)
  const choice = !!first.options
  const texts = choice ? more : row.edits
  const via = more.map((edit) => edit.current).filter(Boolean).join('/')
  const label = `config-${row.id}`
  return (
    <div data-key={row.key} className="border-b border-rule last:border-b-0">
      <SettingRow
        id={label}
        label={row.title}
        about={
          <>
            {row.about}
            {row.note && <span className="block text-warn-ink">{row.note}</span>}
          </>
        }
        code={row.key}
        from={fromWords(row)}
        state={first.unset ? { changed: true, reset: () => unset(first) } : undefined}
        was={row.group === 'repo' ? 'none' : 'what forge does by default'}
      >
        {choice ? (
          <ToggleGroup aria-labelledby={label} value={[first.current]} onValueChange={(next) => next[0] && next[0] !== first.current && set(first, next[0])}>
            {first.options?.map((option) => (
              <ToggleGroupItem key={option.value} value={option.value}>
                {option.label}
              </ToggleGroupItem>
            ))}
          </ToggleGroup>
        ) : (
          <span className={cn('max-w-[260px] min-w-0 truncate', row.value ? 'mono-value text-ink' : 'text-[13px] text-muted-foreground')} title={row.value ?? undefined}>
            {row.value?.split('\n')[0] ?? 'Not set'}
          </span>
        )}
        {texts.length > 0 && (
          <Button variant={choice ? 'ghost' : 'outline'} size="sm" aria-expanded={open} aria-label={choice ? `The model that ${row.title.toLowerCase()} asks` : `Edit ${row.title}`} onClick={() => setOpen(!open)}>
            {choice ? via || 'Model' : 'Edit'}
            <Icon name="chev-d" size={12} className={cn('transition-transform', open && 'rotate-180')} />
          </Button>
        )}
      </SettingRow>
      {open && texts.length > 0 && (
        <div className="mb-3 grid gap-x-4 gap-y-3 rounded-key bg-module-2 px-3.5 py-3 @min-[640px]/settings:grid-cols-[repeat(auto-fit,minmax(260px,1fr))]">
          {texts.map((edit) => (
            <TextEdit key={edit.key} edit={edit} named={choice} {...change} onSet={(value) => set(edit, value, () => setOpen(false))} />
          ))}
        </div>
      )}
    </div>
  )
}

function fromWords(row: ConfigRow): string | undefined {
  return isSet(row) && row.group !== 'repo' ? setBy(row.from) : undefined
}

// setBy says whose a setting is: where forge found it.
function setBy(from: string): string {
  if (from === 'user') return 'set by you'
  if (from === 'repo') return 'set by the repository'
  return `set by ${from}`
}

// TextEdit is a value written out, with the command it will run under it, or what forge would not take of it. named says
// what it is over the field, for the values that the row's own name does not say.
function TextEdit({ edit, named, project, known, onSet }: { edit: Edit; named: boolean; onSet(value: string): void } & Change) {
  const id = useId()
  const [typed, setTyped] = useKept(`config:${project?.id ?? ''}:${edit.key}`, edit.current)
  const value = typed.trim() // forge takes no space around it
  const changed = !!value && value !== edit.current
  const problem = changed ? problemOf(edit.key, value, known) : null
  const provider = isProviderKey(edit.key)
  const model = isModelKey(edit.key)
  const field = {
    id,
    'aria-label': named ? undefined : edit.label,
    'aria-invalid': problem ? true : undefined,
    'aria-describedby': problem || edit.hint ? `${id}-says` : undefined,
    value: typed,
    onChange: (e: { target: { value: string } }) => setTyped(e.target.value),
  }
  if (provider && known.providers.length === 0) return <NoProvider />
  return (
    <form
      aria-label={`Edit ${edit.label}`}
      className="flex min-w-0 flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault()
        if (!changed || problem) return
        setTyped(value)
        onSet(value)
      }}
    >
      {named && <Label htmlFor={id}>{edit.label}</Label>}
      {provider ? (
        <NativeSelect size="sm" {...field}>
          {!edit.current && <NativeSelectOption value="">Pick one</NativeSelectOption>}
          {[...new Set([edit.current, ...known.providers].filter(Boolean))].map((name) => (
            <NativeSelectOption key={name} value={name}>
              {name}
            </NativeSelectOption>
          ))}
        </NativeSelect>
      ) : edit.multiline ? (
        <Textarea code {...field} rows={2} />
      ) : (
        <Input code size="sm" {...field} list={model ? 'config-models' : undefined} />
      )}
      {model && (
        <datalist id="config-models">
          {known.aliases.map((alias) => (
            <option key={alias} value={alias} />
          ))}
        </datalist>
      )}
      {(problem || edit.hint) && (
        <span id={`${id}-says`} className={cn('text-[12px]', problem ? 'text-alert-ink' : 'text-muted-foreground')}>
          {problem ?? edit.hint}
        </span>
      )}
      {changed && !problem && <CommandLine command={setLine(edit.key, value, project)} />}
      <span className="flex gap-1.5">
        <Button type="submit" size="sm" disabled={!changed || !!problem}>
          Set
        </Button>
        {typed !== edit.current && (
          <Button variant="ghost" size="sm" onClick={() => setTyped(edit.current)}>
            Undo
          </Button>
        )}
      </span>
    </form>
  )
}

// NoProvider says how to add one. Its key goes straight from the person to forge, which asks for it and shows nothing of it. (With
// --key-stdin it would wait without a word, and the key would stand on the screen.)
function NoProvider() {
  const line = useTyped('forge decide provider add jev --name typesafe')
  return (
    <div className="flex min-w-0 flex-col gap-2">
      <span className="label-small text-muted-foreground">Provider</span>
      <span className="text-[12px] text-muted-foreground">None is set up. In a terminal, this adds one and asks for its key:</span>
      <CommandLine command={line} />
      <span>
        <ByHandKey manual={{ note: '', copy: line, runs: true }} title="Add a provider" size="sm" />
      </span>
    </div>
  )
}

function onRepo(key: string, project: ProjectRow | undefined): string {
  return key.startsWith('repo.') && project ? ` --repo ${shellWord(project.root)}` : ''
}

function setLine(key: string, value: string, project: ProjectRow | undefined): string {
  return `forge config set ${key} ${shellWord(value)}${onRepo(key, project)}`
}

// useChange asks for a change of a key: the dialog shows the exact command, and the page is read again after it.
function useChange({ project, onChanged }: Change) {
  const ask = useAsk()
  const where = (key: string) => (key.startsWith('repo.') && project ? { project: project.id } : {})
  const set = (edit: Edit, value: string, done?: () => void) =>
    ask({
      title: `Set ${edit.key}?`,
      text: edit.key.startsWith('repo.')
        ? `Writes .forge/${edit.key.slice(5)} in ${project?.name ?? 'the repository'}: every run there reads it.`
        : 'Writes your forge settings: every run reads them.',
      action: 'Set',
      request: { kind: 'config.set', key: edit.key, value, ...where(edit.key) },
      onDone: () => {
        done?.()
        onChanged()
      },
    })
  const unset = (edit: Edit) => {
    const repoKey = edit.key.startsWith('repo.')
    ask({
      title: `Unset ${edit.key}?`,
      text: repoKey ? `Removes .forge/${edit.key.slice(5)} from ${project?.name ?? 'the repository'}.` : 'forge goes back to its default.',
      action: 'Unset',
      destructive: repoKey,
      request: { kind: 'config.unset', key: edit.key, ...where(edit.key) },
      onDone: onChanged,
    })
  }
  return { set, unset }
}

// DefaultProfile is the profile of every run that names none: which models do what, and what is asked of a review.
function DefaultProfile({ profiles, onChanged }: { profiles: NonNullable<ConfigShow['profiles']>; onChanged: () => void }) {
  const makeDefault = useProfileUse(onChanged)
  const current = profiles.default?.name ?? ''
  const level = profiles.default?.level
  const standing = standingOf(current, profiles.profiles)
  return (
    <SettingRow
      id="config-profile"
      label="Profile"
      about={
        <>
          Which models plan, work and review, unless the run names another. <TextLink href="#/library/models/profiles">What each profile picks</TextLink>
          {standing.stops && <span className="block text-warn-ink">{standing.text}</span>}
        </>
      }
      code="profile"
      from={current && level ? setBy(level) : undefined}
      state={level === 'user' ? { changed: true, reset: () => makeDefault(null) } : undefined}
      was="no default: each run names its models"
    >
      <NativeSelect size="sm" aria-labelledby="config-profile" value={current} onChange={(e) => e.target.value && makeDefault({ name: e.target.value })}>
        {!current && <NativeSelectOption value="">None: each run asks</NativeSelectOption>}
        {current && !profiles.profiles.some((p) => p.name === current) && <NativeSelectOption value={current}>{current} (not here)</NativeSelectOption>}
        {profiles.profiles.map((p) => (
          <NativeSelectOption key={`${p.level}:${p.name}`} value={p.name} disabled={!!p.problems?.length}>
            {p.name}
            {p.problems?.length ? ' (cannot be used)' : p.level === 'builtin' ? ' (built in)' : p.level === 'repo' ? ' (the repository’s)' : ''}
          </NativeSelectOption>
        ))}
      </NativeSelect>
    </SettingRow>
  )
}

// Read is a value that is only read here: a variable of the environment, or where forge has something.
function Read({ row }: { row: ConfigRow }) {
  const fixed = row.group === 'fixed'
  return (
    <div data-key={row.key} className="border-b border-rule last:border-b-0">
      <SettingRow id={`config-${row.id}`} label={row.title} mono={!fixed} about={fixed ? <Where row={row} /> : undefined}>
        <span className="max-w-[420px] min-w-0 text-right mono-value wrap-anywhere text-ink">{row.value}</span>
      </SettingRow>
    </div>
  )
}

function Where({ row }: { row: ConfigRow }): ReactNode {
  const path = /[/\\]/.test(row.from) ? row.from : null
  return (
    <>
      {row.about} {row.id === 'registry' && <TextLink href="#/library/models">Models and what each did</TextLink>}
      <span className="flex items-center gap-1">
        <span className="min-w-0 mono-code wrap-anywhere">{row.from}</span>
        {path && <PathKeys path={path} what={row.id === 'registry' ? 'the registry' : 'the dataset'} />}
      </span>
    </>
  )
}
