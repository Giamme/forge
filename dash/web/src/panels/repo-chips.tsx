// The repositories that a run is to change, in a composer's bar: a chip that picks the first, which the run starts in and is
// named after, a chip for each further one, that comes off, and a key that adds one. A run that changes several is planned,
// reviewed and taken in as one. What is picked from are those that runs worked in, the projects, and any folder.
import { useId, useRef, useState, type ReactNode } from 'react'
import { ChipOff } from '@/components/chip-off'
import { FolderPicker } from '@/components/folder-picker'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { repoAt, wholePath } from '@/lib/folders'
import { repoName } from '@/lib/forge'
import { useOptionKeys } from '@/lib/option-keys'
import { sameFolder } from '@/lib/projects'
import { useRepos, type Repo } from '@/lib/repos'
import { namesOf } from '@/lib/run-repos'
import { cn } from '@/lib/utils'
import { useReadyForRuns } from '@/workbench/ready-for-runs'
import { chip } from './chip'

const MOST = 12 // repositories that one run works in (scripts/forge_repos.py)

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

interface RepoPickProps {
  repo: string // the one that is picked now; '': none
  taken?: readonly string[] // those that the run has already, which are not picked twice
  title: string // what is picked
  bare: string // the same where there is only a folder to name
  about?: string
  className: string
  label?: string
  tip?: string
  disabled?: boolean
  onPick: (path: string) => void
  children: ReactNode // on the key
}

const NONE: readonly string[] = []

// RepoPick is a key that opens the list of the repositories to pick one from.
function RepoPick({ repo, taken = NONE, title, bare, about, className, label, tip, disabled, onPick, children }: RepoPickProps) {
  const [open, setOpen] = useState(false)
  const [typed, setTyped] = useState('')
  const [problem, setProblem] = useState('')
  const asked = useRef('') // the folder being looked at: what is typed or closed meanwhile gives it up
  const field = useRef<HTMLInputElement>(null)
  const [browsing, setBrowsing] = useState(false)
  const has = (path: string) => taken.some((one) => sameFolder(one, path))
  const repos = useRepos(repo).filter(({ path }) => !has(path))
  const makeReady = useReadyForRuns()
  const id = useId()
  const type = (text: string) => {
    asked.current = ''
    setTyped(text)
    setProblem('')
  }
  const refuse = (path: string, why: string) => {
    setTyped(path)
    setProblem(why)
    setOpen(true)
  }
  const pick = (path: string) => {
    if (has(path)) return refuse(path, `The run changes ${repoName(path)} already.`)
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
    refuse(path, found.problem)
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
        <PopoverTrigger className={className} title={tip} aria-label={label} disabled={disabled}>
          {children}
        </PopoverTrigger>
        <PopoverContent align="start" side="top" initialFocus={problem ? field : undefined} className="w-72 gap-1 p-2">
          <PopoverTitle className={cn('px-1', !about && 'pb-1')}>{repos.length ? title : bare}</PopoverTitle>
          {about && <PopoverDescription className="px-1 pb-1 text-[12px]">{about}</PopoverDescription>}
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
      <FolderPicker open={browsing} onOpenChange={setBrowsing} current={repo || (taken[0] ?? '')} onPick={(path) => void use(path)} />
    </>
  )
}

// Still is a chip that opens nothing.
const still = cn(chip, 'hover:bg-transparent hover:text-ink-2')

// RepoChip shows the repository that a run starts in, and picks another. fixed: the talk began in it.
export function RepoChip({ repo, name = repo ? repoName(repo) : '', onPick, fixed = false }: { repo: string; name?: string; onPick?: (path: string) => void; fixed?: boolean }) {
  const label = name || 'Pick a repository'
  if (fixed || !onPick) {
    return (
      <span className={still} title={repo}>
        <Icon name="folder" size={12} />
        <span className="truncate">{label}</span>
      </span>
    )
  }
  return (
    <RepoPick repo={repo} title="In the repository" bare="The folder of your repository" className={chip} tip={repo || undefined} onPick={onPick}>
      <Icon name="folder" size={12} />
      {repo && <span className="sr-only">Repository </span>}
      <span className={cn('truncate', !repo && 'text-muted-foreground')}>{label}</span>
      <Icon name="chev-d" size={11} />
    </RepoPick>
  )
}

interface RepoChipsProps {
  repo: string // the first
  also: readonly string[] // the others that the run is to change
  onPick?: (repo: string) => void // none: the first stays what it is
  onAlso: (also: string[]) => void
  disabled?: boolean // the others stay as they are for now
}

// RepoChips shows all of them. What the first is changed to is not among the others any more: the draft sees to that.
export function RepoChips({ repo, also, onPick, onAlso, disabled }: RepoChipsProps) {
  const all = [repo, ...also]
  const names = namesOf(all)
  return (
    <>
      <RepoChip repo={repo} name={repo && names[0]} onPick={onPick} fixed={!onPick} />
      {also.map((path, n) => (
        <span key={path} data-slot="also" className={cn(still, 'pr-0')} title={path}>
          <Icon name="folder" size={12} />
          <span className="sr-only">Also in </span>
          <span className="truncate">{names[n + 1]}</span>
          <ChipOff label={`Leave out ${names[n + 1]}`} disabled={disabled} onPress={() => onAlso(also.filter((one) => one !== path))} />
        </span>
      ))}
      {repo && all.length < MOST && (
        <RepoPick
          repo=""
          taken={all}
          title="Another repository to change"
          bare="The folder of another repository"
          about="One run can change several: they are planned, reviewed and taken in together."
          className={cn(chip, 'justify-center px-0 aspect-square')}
          label="Another repository"
          tip="Another repository for the same run to change"
          disabled={disabled}
          onPick={(path) => onAlso([...also, path])}
        >
          <Icon name="plus" size={11} />
        </RepoPick>
      )}
    </>
  )
}
