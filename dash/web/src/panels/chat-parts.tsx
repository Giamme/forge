// A chat's parts: the composer (a box that grows as you write, Enter sends, Shift+Enter starts a new line;
// a picture is pasted, dropped or picked where the chat takes them, a text file too where its words are
// the message), and the chips in it that pick the repository, the profile and the model to talk with.
import { useEffect, useId, useMemo, useRef, useState, type ClipboardEvent, type KeyboardEvent, type ReactNode } from 'react'
import { Spec } from '@/components/forge/spec'
import { FolderPicker } from '@/components/folder-picker'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { fieldVariants, Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { WordKey } from '@/components/word-key'
import { MAX_MESSAGE, validSpec } from '@/lib/chats'
import { repoAt, wholePath } from '@/lib/folders'
import { repoName } from '@/lib/forge'
import { useGrows } from '@/lib/grows'
import { bare, named, unseen } from '@/lib/hidden'
import { messageBox } from '@/lib/message-boxes'
import { useOptionKeys } from '@/lib/option-keys'
import { hasWords } from '@/lib/pastes'
import { specWords, useProfiles } from '@/lib/plans'
import { sameFolder } from '@/lib/projects'
import { useRepos, type Repo } from '@/lib/repos'
import { useFileDrop } from '@/lib/use-file-drop'
import { cn } from '@/lib/utils'
import { useReadyForRuns } from '@/workbench/ready-for-runs'

const PICTURES = 'image/png,image/jpeg,image/webp,image/gif'
const TEXTS = '.md,.markdown,.txt,text/plain,text/markdown'

const picturesIn = (files: Iterable<File> | null) => [...(files ?? [])].filter((f) => PICTURES.split(',').includes(f.type))
const textIn = (files: Iterable<File> | null) => [...(files ?? [])].find((f) => /^text\/(plain|markdown)$/.test(f.type) || /\.(md|markdown|txt)$/i.test(f.name))

export function Composer({
  value,
  onChange,
  onSend,
  onAlt,
  onStop,
  stops = true,
  busy = false,
  disabled = false,
  placeholder,
  label,
  chips,
  extra,
  keys,
  autoFocus = false,
  minRows = 2,
  above,
  attach,
  onPictures,
  onText,
  focus = 0,
}: {
  value: string
  onChange: (text: string) => void
  onSend: () => void
  onAlt?: () => void // Ctrl Enter, where the text has a second way to go
  onStop?: () => void
  stops?: boolean // whether there is an answer to stop yet
  busy?: boolean // the model is answering: the send key stops it
  disabled?: boolean
  placeholder: string
  label: string
  chips?: ReactNode // left of the send key: the repository and the model
  extra?: ReactNode // another action beside the send key
  keys?: ReactNode // in place of the send key: keys with names, where the text can go more than one way
  autoFocus?: boolean
  minRows?: number
  above?: ReactNode // over the text: what the message is about, its pictures
  attach?: ReactNode // beside the picture key: the extensions' keys that attach something
  onPictures?: (files: File[]) => void // the chat takes pictures
  onText?: (file: File) => void // a text file's words are the message: a spec written elsewhere
  focus?: number // the box takes the keys each time this counts up
}) {
  const box = useGrows(value)
  const file = useRef<HTMLInputElement>(null)
  const words = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (focus > 0) box.current?.focus()
  }, [box, focus])
  const ready = value.trim() !== '' && value.length <= MAX_MESSAGE && !disabled && !busy
  const hidden = useMemo(() => unseen(value), [value])
  const keyDown = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key !== 'Enter' || event.shiftKey || event.altKey || event.nativeEvent.isComposing) return
    event.preventDefault()
    if (!ready) return
    if (onAlt && (event.ctrlKey || event.metaKey)) onAlt()
    else onSend()
  }
  const takes = !!(onPictures || onText) && !disabled
  const paste = (event: ClipboardEvent) => {
    const files = takes && onPictures ? picturesIn(event.clipboardData.files) : []
    // The cells of a table bring a picture of themselves along, and words are what this box is for.
    if (!files.length || hasWords(window, event.clipboardData.getData('text/html'))) return
    event.preventDefault()
    onPictures?.(files)
  }
  const { over, place } = useFileDrop(
    (types) => takes && types.includes('Files'),
    (dropped) => {
      const files = onPictures ? picturesIn(dropped) : []
      const text = files.length ? undefined : textIn(dropped)
      if (files.length) onPictures?.(files)
      else if (text) onText?.(text)
    },
  )
  return (
    <div
      ref={messageBox}
      data-slot="composer"
      data-focus-ring="within"
      {...place}
      className={cn(
        '@container/composer flex flex-col rounded-panel border border-rule-2 bg-field has-[textarea:disabled]:opacity-70 has-[textarea:focus-visible]:border-route has-[textarea:focus-visible]:ring-2 has-[textarea:focus-visible]:ring-route/30',
        over && 'border-route bg-key-hover',
      )}
    >
      {above}
      <textarea
        ref={box}
        aria-label={label}
        rows={minRows}
        autoFocus={autoFocus}
        disabled={disabled}
        placeholder={placeholder}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        onKeyDown={keyDown}
        onPaste={paste}
        className="max-h-[240px] min-h-0 w-full resize-none border-0 bg-transparent px-3 pt-2.5 pb-1 text-[14px] leading-[1.45] text-ink outline-none placeholder:text-muted-foreground"
      />
      {hidden.length > 0 && (
        <p role="status" className="m-0 flex items-start gap-2 px-3 pb-2 text-body text-warn-ink">
          <Icon name="eye" size={14} className="mt-[3px] flex-none" />
          <span>
            Some letters in this text do not show: {named(hidden)}. A model reads them all the same.{' '}
            <WordKey
              onClick={() => {
                box.current?.focus()
                onChange(bare(value))
              }}
            >
              Take them out
            </WordKey>
          </span>
        </p>
      )}
      {/* Keys with names go below the chips where one line has no room for both; the chips break into lines beside the
          round one, which stays in its corner. */}
      <div className={cn('flex min-w-0 items-end gap-1.5 px-2 pb-2', keys && 'flex-wrap justify-end')}>
        <div className={cn('flex min-w-0 flex-wrap items-center gap-1', keys ? 'flex-auto' : 'flex-1')}>
          {/* What attaches something: one row of keys, the app's and those of extensions. */}
          <span className="inline-flex flex-none items-center empty:hidden">
            {onPictures && (
              <>
                <Button size="icon-sm" variant="ghost" aria-label="Attach pictures" title="Attach pictures (or paste them)" disabled={disabled} onClick={() => file.current?.click()}>
                  <Icon name="kit:image-plus" size={15} />
                </Button>
                <input
                  ref={file}
                  type="file"
                  accept={PICTURES}
                  multiple
                  hidden
                  aria-label="Pictures"
                  onChange={(event) => {
                    const files = picturesIn(event.target.files)
                    event.target.value = ''
                    if (files.length) onPictures(files)
                  }}
                />
              </>
            )}
            {onText && (
              <>
                <Button size="icon-sm" variant="ghost" aria-label="The text from a file" title="Take the text from a file (or drop one here)" disabled={disabled} onClick={() => words.current?.click()}>
                  <Icon name="kit:file-text" size={15} />
                </Button>
                <input
                  ref={words}
                  type="file"
                  accept={TEXTS}
                  hidden
                  aria-label="The goal from a file"
                  onChange={(event) => {
                    const chosen = event.target.files?.[0]
                    event.target.value = ''
                    if (chosen) onText(chosen)
                  }}
                />
              </>
            )}
            {attach}
          </span>
          {chips}
        </div>
        {value.length > MAX_MESSAGE && <span className="self-center mono-meta text-alert-ink">{value.length - MAX_MESSAGE} over</span>}
        {extra}
        {keys ?? (busy && onStop ? (
          <Button
            size="icon"
            variant="outline"
            aria-label="Stop the answer"
            title="Stop the answer"
            disabled={!stops}
            onClick={() => {
              // The key gives way to Send: the keys go to what is written next.
              box.current?.focus()
              onStop()
            }}
            className="rounded-full"
          >
            <span aria-hidden="true" className="size-2.5 rounded-[2px] bg-ink" />
          </Button>
        ) : (
          <Button
            size="icon"
            aria-label="Send"
            title="Send (Enter)"
            disabled={!ready}
            onClick={() => {
              // And to Stop, which one press too many must not reach.
              box.current?.focus()
              onSend()
            }}
            className="rounded-full"
          >
            <Icon name="arrow" size={14} className="-rotate-90" />
          </Button>
        ))}
      </div>
    </div>
  )
}

// As high as the keys at the end of the composer's bar.
const chip =
  'inline-flex h-key max-w-[min(260px,100%)] min-w-0 items-center gap-1.5 rounded-full border border-rule bg-transparent px-2 text-[12px] text-ink-2 hover:bg-key-hover hover:text-ink data-popup-open:bg-key-hover'

// ProfileChip shows the profile a goal is planned with, which says what model plans, writes and reviews,
// and picks another. With no default one and no routing in forge's own settings, forge would stop before
// the plan's table: the chip asks for one.
export function ProfileChip({ profile, onPick, disabled }: { profile: string; onPick: (name: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  const profiles = useProfiles()
  const rows = profiles.value ?? []
  const standard = rows.find((p) => p.default)
  const missing = profiles.value !== undefined && !profile && (!!profiles.stops || (!standard && !profiles.routed))
  const label = profile || (missing ? 'Pick a profile' : standard?.name || (profiles.routed ? 'forge config' : 'Default'))
  const pick = (name: string) => {
    onPick(name)
    setOpen(false)
  }
  const row = 'flex min-h-7 items-center gap-2 rounded-small px-1.5 py-1 text-left text-[13px] text-ink hover:bg-key-hover aria-pressed:bg-key-hover'
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger className={cn(chip, missing && 'border-warn-ink text-warn-ink')} disabled={disabled} title="The profile: which model plans, writes and reviews">
        <Icon name="sliders" size={12} />
        {!missing && <span className="sr-only">Profile </span>}
        <span className="truncate">{label}</span>
        <Icon name="chev-d" size={11} />
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-72 gap-1 p-2">
        <PopoverTitle className="px-1 pb-1">Plan with the profile</PopoverTitle>
        {rows.length === 0 && (
          <p className="m-0 px-1 pb-1 text-[12px] text-muted-foreground">
            {profiles.error ? "forge's profiles could not be read." : 'forge has no profile yet: one says which model plans, writes and reviews.'}
          </p>
        )}
        {profiles.stops && <p className="m-0 px-1 pb-1 text-[12px] text-warn-ink">{profiles.stops}</p>}
        {profiles.routed && !standard && (
          <button type="button" aria-pressed={profile === ''} onClick={() => pick('')} className={row}>
            <span className="truncate">None: forge config routes the models</span>
            <span className="flex-1" />
            {profile === '' && <Icon name="check" size={12} />}
          </button>
        )}
        {rows.map((p) => {
          const picked = p.name === (profile || standard?.name)
          return (
            <button key={p.name} type="button" disabled={p.odd} aria-pressed={picked} onClick={() => pick(p.default ? '' : p.name)} className={cn(row, p.odd && 'pointer-events-none text-muted-foreground')}>
              <span className="min-w-0 truncate">{p.odd ? `${p.name} (cannot be used)` : p.name}</span>
              {p.default && <span className="mono-meta text-muted-foreground">default</span>}
              <span className="flex-1" />
              {p.routing?.planner && <Spec spec={p.routing.planner} />}
              <span className="inline-flex w-3 flex-none">{picked && <Icon name="check" size={12} />}</span>
            </button>
          )
        })}
        <a href="#/library/models/profiles" onClick={() => setOpen(false)} className="mt-1 border-t border-rule px-1.5 pt-2 text-[12px] text-ink-2 no-underline hover:text-ink-strong hover:underline">
          {rows.length ? 'See and change the profiles' : 'Make a profile'}
        </a>
      </PopoverContent>
    </Popover>
  )
}

// SpecChoices are the models a popup offers: those forge's profiles route, and any other spec, typed.
function SpecChoices({ picked, models, none, onPick }: { picked: string; models: string[]; none?: ReactNode; onPick: (spec: string) => void }) {
  const [typed, setTyped] = useState('')
  const id = useId()
  const row = 'flex min-h-7 items-center gap-2 rounded-small px-1.5 py-1 text-left hover:bg-key-hover aria-pressed:bg-key-hover'
  return (
    <>
      {none && (
        <button type="button" aria-pressed={picked === ''} onClick={() => onPick('')} className={row}>
          {none}
          <span className="flex-1" />
          {picked === '' && <Icon name="check" size={12} />}
        </button>
      )}
      {models.length === 0 && !none && <p className="m-0 px-1 text-[12px] text-muted-foreground">forge&apos;s profiles name no model: type one below.</p>}
      {models.map((spec) => (
        <button key={spec} type="button" aria-pressed={spec === picked} onClick={() => onPick(spec)} className={row}>
          <Spec spec={spec} />
          <span className="flex-1" />
          {spec === picked && <Icon name="check" size={12} />}
        </button>
      ))}
      <form
        className="mt-1 flex items-center gap-1.5 border-t border-rule pt-2"
        onSubmit={(event) => {
          event.preventDefault()
          if (!validSpec(typed)) return
          onPick(typed.trim())
          setTyped('')
        }}
      >
        <label htmlFor={`${id}-spec`} className="sr-only">
          Another model
        </label>
        <Input id={`${id}-spec`} code size="sm" className="flex-1" placeholder="alias:effort:harness" value={typed} onChange={(event) => setTyped(event.target.value)} />
        <Button type="submit" size="sm" variant="outline" disabled={!validSpec(typed)}>
          Use
        </Button>
      </form>
    </>
  )
}

// ModelChip shows the model the chat talks with, and picks another: one forge's profiles route, or any spec. reading: the
// profiles, and with them the model that stands in, are on their way.
export function ModelChip({ model, models, reading, onPick, disabled }: { model: string; models: string[]; reading?: boolean; onPick: (spec: string) => void; disabled?: boolean }) {
  const [open, setOpen] = useState(false)
  return (
    <Popover open={open} onOpenChange={setOpen}>
      {/* While the profiles are read it is as wide as with a model's name in it, so that the keys beside it stay. */}
      <PopoverTrigger className={cn(chip, reading && !model && 'w-[117px]')} disabled={disabled} title={model ? `The model you talk with: ${model}` : undefined}>
        <Icon name="sparkle" size={12} />
        {model ? (
          <>
            <span className="sr-only">Model </span>
            <span className="inline-flex min-w-0 overflow-hidden">
              <Spec spec={model} />
            </span>
          </>
        ) : (
          <span>{reading ? 'Model' : 'Pick a model'}</span>
        )}
        <Icon name="chev-d" size={11} className={cn(reading && !model && 'ml-auto')} />
      </PopoverTrigger>
      <PopoverContent align="start" side="top" className="w-64 gap-1 p-2">
        <PopoverTitle className="px-1 pb-1">Talk with</PopoverTitle>
        <SpecChoices
          picked={model}
          models={models}
          onPick={(spec) => {
            onPick(spec)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

// SpecField is a setting that names a model: the one that stands in until another is picked (''), a
// profile's, whose says which. With required, nothing stands in when that one is not known: pick one.
export function SpecField({
  id,
  label,
  value,
  standard,
  whose = "the profile's",
  required = false,
  models,
  onPick,
}: {
  id?: string
  label: string
  value: string
  standard: string
  whose?: string
  required?: boolean
  models: string[]
  onPick: (spec: string) => void
}) {
  const [open, setOpen] = useState(false)
  const Whose = whose.charAt(0).toUpperCase() + whose.slice(1)
  const nothing = required ? 'Pick a model' : whose
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        id={id}
        aria-label={`${label}: ${value ? specWords(value) : standard ? `${specWords(standard)}, ${whose}` : nothing}`}
        title={value || !standard ? undefined : `${Whose}, until you pick another`}
        className={cn(fieldVariants(), 'flex w-full min-w-0 cursor-pointer items-center gap-2 pr-2 text-left transition-[border-color,box-shadow,background-color] not-disabled:hover:bg-key-hover data-popup-open:bg-key-hover')}
      >
        {value || standard ? <Spec spec={value || standard} /> : <span className="text-muted-foreground">{nothing}</span>}
        <span className="flex-1" />
        <Icon name="chev-d" size={12} className="flex-none text-muted-foreground" />
      </PopoverTrigger>
      <PopoverContent align="start" className="w-64 gap-1 p-2">
        <PopoverTitle className="px-1 pb-1">{label}</PopoverTitle>
        <SpecChoices
          picked={value}
          models={models}
          none={
            required && !standard ? undefined : (
              <>
                <span className="text-[13px] text-ink">{Whose}</span>
                {standard && <Spec spec={standard} />}
              </>
            )
          }
          onPick={(spec) => {
            onPick(spec)
            setOpen(false)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}

const FIND_FROM = 9 // repositories: fewer are read at a glance
const CHOICE = 'flex min-h-7 flex-none cursor-pointer items-center gap-2 rounded-small px-1.5 py-1 text-left text-[13px] text-ink hover:bg-key-hover'

function RepoName({ path, label, plain, repo }: Repo & { repo: string }) {
  return (
    <>
      <span className="truncate">{label}</span>
      <span className="flex-1" />
      {plain && <span className="flex-none mono-meta text-muted-foreground">no repository yet</span>}
      {sameFolder(path, repo) && <Icon name="check" size={12} />}
    </>
  )
}

// RepoFinder is what many repositories are picked from: a field that finds one by its name or its folder, and takes the
// path of any other folder too. The list scrolls on its own, so that the way to browse stays in sight under it.
function RepoFinder({
  repos,
  repo,
  text,
  problem,
  onText,
  onPick,
  onFolder,
}: {
  repos: Repo[]
  repo: string
  text: string
  problem: string // what is wrong with the folder that was written
  onText: (text: string) => void
  onPick: (repo: Repo) => void
  onFolder: () => void // take the folder that is written
}) {
  const id = useId()
  const written = text.trim()
  const folder = wholePath(written)
  const words = written.toLowerCase().split(/\s+/).filter(Boolean)
  // One that is called what is written comes first, then those whose name begins like it, then all others that have it.
  const rank = (path: string) => {
    const name = repoName(path).toLowerCase()
    return name === written.toLowerCase() ? 0 : name.startsWith(written.toLowerCase()) ? 1 : 2
  }
  const shown = repos
    .filter(({ path }) => words.every((word) => path.toLowerCase().includes(word)) && !(folder && sameFolder(path, written)))
    .sort((a, b) => rank(a.path) - rank(b.path))
  const lead = folder ? 1 : 0 // the option of the folder itself comes before what else has these letters
  const keys = useOptionKeys({ count: lead + shown.length, first: words.length > 0, onPick: (at) => (at < lead ? onFolder() : onPick(shown[at - lead])) })
  return (
    <>
      <div className="relative flex flex-none items-center">
        <Icon name="search" size={13} className="pointer-events-none absolute left-2 text-muted-foreground" />
        <Input
          size="sm"
          spellCheck={false}
          aria-label="Find a repository"
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? `${id}-problem` : undefined}
          placeholder="Find by name, or write a path"
          value={text}
          onChange={(event) => {
            onText(event.target.value)
            keys.again()
          }}
          className="w-full pl-7"
          {...keys.field}
        />
      </div>
      {/* As high as with all of them in it: a list that got shorter would move the field away from under the keys. Where there
          are more, half of the tenth shows, which says that the list goes on. */}
      <div data-slot="found" className="flex flex-col gap-1" style={{ height: `calc(${7 * Math.min(repos.length, 9.5)} * var(--spacing))` }}>
        {lead + shown.length > 0 ? (
          <div {...keys.list} aria-label="Repositories" className="flex min-h-0 flex-col overflow-y-auto">
            {folder && (
              <div {...keys.option(0)} title={written} className={cn(CHOICE, 'aria-selected:bg-key-hover')}>
                <Icon name="folder" size={12} className="flex-none" />
                Use this folder
              </div>
            )}
            {shown.map((r, n) => (
              <div key={r.path} {...keys.option(lead + n)} title={r.path} className={cn(CHOICE, 'aria-selected:bg-key-hover')}>
                <RepoName {...r} repo={repo} />
                {sameFolder(r.path, repo) && <span className="sr-only">, picked now</span>}
              </div>
            ))}
          </div>
        ) : (
          <p className="m-0 px-1.5 py-1 text-[12px] text-muted-foreground">No repository here is called that. The whole path of a folder works too.</p>
        )}
        <Problem small id={`${id}-problem`} text={problem} className="flex-none px-1.5 leading-[1.4]" />
      </div>
    </>
  )
}

// RepoChip shows the repository the chat is about, and picks another: one a run worked in, or any folder.
export function RepoChip({ repo, onPick, fixed = false }: { repo: string; onPick?: (path: string) => void; fixed?: boolean }) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState('')
  const asked = useRef('') // the folder being looked at: what is typed or closed meanwhile gives it up
  const field = useRef<HTMLInputElement>(null)
  const [browsing, setBrowsing] = useState(false)
  const repos = useRepos(repo)
  const makeReady = useReadyForRuns()
  const id = useId()
  const label = repo ? repoName(repo) : 'Pick a repository'
  if (fixed || !onPick) {
    return (
      <span className={cn(chip, 'hover:bg-transparent hover:text-ink-2')} title={repo}>
        <Icon name="folder" size={12} />
        <span className="truncate">{label}</span>
      </span>
    )
  }
  const type = (text: string) => {
    asked.current = ''
    setTyped(text)
    setProblem('')
  }
  const pick = (path: string) => {
    onPick(path)
    setOpen(false)
    type('')
  }
  // A plain folder is made a repository first, and picked once it is one.
  const make = (folder: string) => {
    setOpen(false)
    makeReady(folder, { goOn: pick })
  }
  const pickOne = ({ path, plain }: Repo) => (plain ? make(path) : pick(path))
  const use = async (path = typed.trim()) => {
    if (!path) return
    asked.current = path
    const found = await repoAt(path)
    if (asked.current !== path) return
    if ('repo' in found) return pick(found.repo)
    if ('plain' in found) return make(found.plain)
    setTyped(path)
    setProblem(found.problem)
    setOpen(true)
  }
  return (
    <>
    <Popover
      open={open}
      onOpenChange={(to) => {
        asked.current = ''
        // A folder that could not be used stays with the words on it, to be tried again once it is a repository.
        if (to && !problem) type('')
        setOpen(to)
      }}
    >
      <PopoverTrigger className={chip} title={repo || undefined}>
        <Icon name="folder" size={12} />
        {repo && <span className="sr-only">Repository </span>}
        <span className={cn('truncate', !repo && 'text-muted-foreground')}>{label}</span>
        <Icon name="chev-d" size={11} />
      </PopoverTrigger>
      <PopoverContent align="start" side="top" initialFocus={problem ? field : undefined} className="w-72 gap-1 p-2">
        <PopoverTitle className="px-1 pb-1">{repos.length ? 'In the repository' : 'The folder of your repository'}</PopoverTitle>
        {repos.length < FIND_FROM ? (
          <>
            {repos.map((r) => (
              <button key={r.path} type="button" aria-pressed={sameFolder(r.path, repo)} onClick={() => pickOne(r)} title={r.path} className={cn(CHOICE, 'aria-pressed:bg-key-hover')}>
                <RepoName {...r} repo={repo} />
              </button>
            ))}
            <form
              className={cn('flex items-center gap-1.5', repos.length > 0 && 'mt-1 border-t border-rule pt-2')}
              onSubmit={(event) => {
                event.preventDefault()
                void use()
              }}
            >
              <label htmlFor={`${id}-folder`} className="sr-only">
                Another folder
              </label>
              <Input
                ref={field}
                id={`${id}-folder`}
                code
                size="sm"
                className="flex-1"
                placeholder="/home/you/src/shop"
                value={typed}
                aria-invalid={problem ? true : undefined}
                aria-describedby={problem ? `${id}-problem` : undefined}
                onChange={(event) => type(event.target.value)}
              />
              <Button type="submit" size="sm" variant="outline" disabled={!typed.trim()}>
                Use
              </Button>
            </form>
            <Problem small id={`${id}-problem`} text={problem} className="px-1 leading-[1.4]" />
          </>
        ) : (
          <RepoFinder repos={repos} repo={repo} text={typed} problem={problem} onText={type} onPick={pickOne} onFolder={() => void use()} />
        )}
        <Button
          type="button"
          size="sm"
          variant="ghost"
          className="justify-start"
          onClick={() => {
            setOpen(false)
            setBrowsing(true)
          }}
        >
          <Icon name="folder" size={12} />
          Browse folders…
        </Button>
      </PopoverContent>
    </Popover>
    <FolderPicker open={browsing} onOpenChange={setBrowsing} current={repo} onPick={(path) => void use(path)} />
    </>
  )
}
