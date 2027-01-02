// The repositories that a run is to change, in a composer's bar: a chip that picks the first, which the run starts in and is
// named after, a chip for each further one, that comes off, and a key that adds one. A run that changes several is planned,
// reviewed and taken in as one. What is picked from are those that runs worked in, the projects, and any folder.
import { useId, useRef, useState, type ReactNode } from 'react'
import { ChipOff } from '@/components/chip-off'
import { FolderPicker } from '@/components/folder-picker'
import { Icon } from '@/components/icons'
import { PickField, PickRows, type PickRow } from '@/components/pick-rows'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverDescription, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { repoAt, wholePath } from '@/lib/folders'
import { repoName } from '@/lib/forge'
import { useOptionKeys } from '@/lib/option-keys'
import { usePlaces } from '@/lib/places'
import { sameFolder } from '@/lib/projects'
import { useRepos, type Repo } from '@/lib/repos'
import { namesOf } from '@/lib/run-repos'
import { cn } from '@/lib/utils'
import { useReadyForRuns } from '@/workbench/ready-for-runs'
import { chip } from './chip'

const MOST = 12 // repositories that one run works in (scripts/forge_repos.py)

const NONE: readonly string[] = []

const MOST_ROWS = 9.5 // of the list at once: where there are more, half of the tenth shows, which says that the list goes on

// ROW_HEIGHT is a row's, in the page's own spacing (components/pick-rows.tsx).
const ROW_HEIGHT = 7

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
  onPick: (path: string, folder?: string) => void // folder: the one in it that was picked, where inside says that one can be
  inside?: boolean
  within?: string // the folder in it that is picked now
  children: ReactNode // on the key
}

// useRepoRows are the rows for what is written: the repositories that have its words in their path, those that are called so
// first, and the folder itself where a path is written. Behind the name of one ("shop/") they are the folders in it.
function useRepoRows({ repos, repo, text, inside, folder, onPick, onUse, onText }: {
  repos: Repo[]
  repo: string
  text: string
  inside: boolean
  folder: string
  onPick: (repo: Repo, folder?: string) => void
  onUse: () => void // the folder that is written
  onText: (text: string) => void
}): { rows: PickRow[]; into: Repo | null; late: boolean } {
  const written = text.trim()
  const whole = wholePath(written)
  const slash = inside && !whole ? written.indexOf('/') : -1
  const into = slash > 0 ? (repos.find(({ path, plain }) => !plain && repoName(path).toLowerCase() === written.slice(0, slash).toLowerCase()) ?? null) : null
  const { places, late } = usePlaces(into ? [into.path] : NONE, into ? written.slice(slash + 1) : '', true)
  if (into) {
    const picked = sameFolder(into.path, repo)
    const all: PickRow = { id: 'all', icon: 'folder', name: `All of ${into.label}`, picked: picked && !folder, pick: () => onPick(into) }
    const folders = (places[0] ?? []).map(({ path }): PickRow => ({
      id: path,
      icon: 'folder',
      name: path,
      picked: picked && folder === path,
      into: { label: `Look inside ${path}`, go: () => onText(`${repoName(into.path)}/${path}/`) },
      pick: () => onPick(into, path),
    }))
    return { rows: written.length > slash + 1 ? folders : [all, ...folders], into, late }
  }
  const words = written.toLowerCase().split(/\s+/).filter(Boolean)
  const rank = (path: string) => {
    const name = repoName(path).toLowerCase()
    return name === written.toLowerCase() ? 0 : name.startsWith(written.toLowerCase()) ? 1 : 2
  }
  const rows = repos
    .filter(({ path }) => words.every((word) => path.toLowerCase().includes(word)) && !(whole && sameFolder(path, written)))
    .sort((a, b) => rank(a.path) - rank(b.path))
    .map((one): PickRow => ({
      id: one.path,
      icon: 'folder',
      name: one.label,
      end: one.plain ? 'no repository yet' : undefined,
      title: one.path,
      picked: sameFolder(one.path, repo),
      ...(inside && !one.plain ? { into: { label: `Pick a folder in ${one.label}`, go: () => onText(`${repoName(one.path)}/`) } } : {}),
      pick: () => onPick(one),
    }))
  return { rows: whole ? [{ id: 'written', icon: 'folder', name: 'Use this folder', title: written, pick: onUse }, ...rows] : rows, into: null, late: false }
}

// RepoPick is a key that opens the list of the repositories to pick one from: a field that finds one by its name or its
// folder, and takes the path of any other folder too. The list scrolls on its own, so that the way to browse stays in sight.
function RepoPick({ repo, taken = NONE, title, bare, about, className, label, tip, disabled, onPick, inside = false, within = '', children }: RepoPickProps) {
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
  const pick = (path: string, folder?: string) => {
    if (has(path)) return refuse(path, `The run changes ${repoName(path)} already.`)
    if (folder === undefined) onPick(path)
    else onPick(path, folder)
    setOpen(false)
    type('')
  }
  // A plain folder is made a repository first, and picked once it is one.
  const make = (folder: string) => {
    setOpen(false)
    makeReady(folder, { goOn: pick })
  }
  const settle = async (path = typed.trim()) => {
    if (!path) return
    asked.current = path
    const found = await repoAt(path)
    if (asked.current !== path) return
    if ('repo' in found) return pick(found.repo)
    if ('plain' in found) return make(found.plain)
    refuse(path, found.problem)
  }
  const { rows, into, late } = useRepoRows({
    repos,
    repo,
    text: open ? typed : '',
    inside,
    folder: within,
    onPick: ({ path, plain }, folder) => (plain ? make(path) : pick(path, folder)),
    onUse: () => void settle(),
    onText: (text) => {
      type(text)
      field.current?.focus()
    },
  })
  const keys = useOptionKeys({ count: rows.length, first: typed.trim() !== '', onPick: (at) => rows[at].pick() })
  return (
    <>
      <Popover
        open={open}
        onOpenChange={(to) => {
          asked.current = ''
          // A folder that could not be used stays with the words on it, to be tried again once it is a repository.
          if (to && !problem) type('')
          keys.again()
          setOpen(to)
        }}
      >
        <PopoverTrigger className={className} title={tip} aria-label={label} disabled={disabled}>
          {children}
        </PopoverTrigger>
        <PopoverContent align="start" side="top" initialFocus={field} className="w-80 gap-1 p-2">
          <PopoverTitle className={about ? 'px-1' : 'sr-only'}>{repos.length ? title : bare}</PopoverTitle>
          {about && <PopoverDescription className="px-1 pb-1 text-[12px]">{about}</PopoverDescription>}
          <PickField
            ref={field}
            keys={keys}
            label="Find a repository"
            placeholder={repos.length ? 'Find by name, or write a path' : '/home/you/src/shop'}
            value={typed}
            onChange={type}
            onKeyDown={(event) => {
              const row = rows[Math.max(0, keys.at)]
              if (event.key !== 'Tab' || event.shiftKey || !typed.trim() || !row?.into) return
              event.preventDefault()
              row.into.go()
            }}
            aria-invalid={problem ? true : undefined}
            aria-describedby={problem ? `${id}-problem` : undefined}
          />
          {/* As high as with all of them in it: a list that got shorter would move the field away from under the keys. */}
          <div data-slot="found" className="flex flex-col gap-1" style={{ height: `calc(${ROW_HEIGHT * Math.min(Math.max(repos.length, problem || typed ? 2 : 1), MOST_ROWS)} * var(--spacing))` }}>
            {rows.length > 0 ? (
              <PickRows rows={rows} keys={keys} label={into ? `Folders in ${into.label}` : 'Repositories'} />
            ) : (
              !problem && (
                <p className="m-0 px-1.5 py-1 text-[12px] text-muted-foreground">
                  {late ? '' : into ? 'No folder there is called that.' : typed.trim() ? 'No repository here is called that. The whole path of a folder works too.' : 'Write the whole path of its folder, or browse to it.'}
                </p>
              )
            )}
            <Problem small id={`${id}-problem`} text={problem} className="flex-none px-1.5 leading-[1.4]" />
          </div>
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
      <FolderPicker open={browsing} onOpenChange={setBrowsing} current={repo || (taken[0] ?? '')} onPick={(path) => void settle(path)} />
    </>
  )
}

// Still is a chip that opens nothing.
const still = cn(chip, 'hover:bg-transparent hover:text-ink-2')

interface RepoChipProps {
  repo: string
  name?: string
  folder?: string // the one in it that the talk is about
  inside?: boolean // a folder in it can be picked too
  onPick?: (path: string, folder?: string) => void
  fixed?: boolean // the talk began in it
}

// RepoChip shows the repository that a run starts in, and picks another.
export function RepoChip({ repo, name = repo ? repoName(repo) : '', folder = '', inside = false, onPick, fixed = false }: RepoChipProps) {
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
    <RepoPick repo={repo} title="In the repository" bare="The folder of your repository" className={chip} tip={repo && folder ? `${folder} in ${repo}` : repo || undefined} onPick={onPick} inside={inside} within={folder}>
      <Icon name="folder" size={12} />
      {repo && <span className="sr-only">Repository </span>}
      <span className={cn('truncate', !repo && 'text-muted-foreground')}>
        {label}
        {repo && folder && <span className="text-muted-foreground"> / {folder}</span>}
      </span>
      <Icon name="chev-d" size={11} />
    </RepoPick>
  )
}

interface RepoChipsProps {
  repo: string // the first
  also: readonly string[] // the others that the run is to change
  folder?: string // the folder of the first that the talk is about; undefined: none can be picked
  onPick?: (repo: string, folder?: string) => void // none: the first stays what it is
  onAlso: (also: string[]) => void
  disabled?: boolean // the others stay as they are for now
}

// RepoChips shows all of them. What the first is changed to is not among the others any more: the draft sees to that.
export function RepoChips({ repo, also, folder, onPick, onAlso, disabled }: RepoChipsProps) {
  const all = [repo, ...also]
  const names = namesOf(all)
  return (
    <>
      <RepoChip repo={repo} name={repo && names[0]} folder={folder} inside={folder !== undefined} onPick={onPick} fixed={!onPick} />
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
