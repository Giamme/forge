// NotSeen says what a run will not see, for it starts from the last commit of the branch that is checked out: what is not
// committed, first of all what its goal names, as a board that was drawn a minute ago; what is on another branch, where
// the goal is about that one; and what the server's branch has beyond it, as a pull request that was merged on GitHub. The
// keys open a terminal with the line typed, and once it is done the words go by themselves (lib/checkout.ts).
import { useMemo, type ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { finderOf, useCheckout } from '@/lib/checkout'
import { useExtensions } from '@/lib/extensions'
import { useAppStatus } from '@/lib/live'
import type { Newest } from '@/lib/plans'
import { ownNames } from '@/lib/run-repos'
import { cn } from '@/lib/utils'
import { counted, listed } from '@/lib/words'
import { pullByHand, saveByHand, switchByHand } from '@/workbench/by-hand'
import { useCommands } from '@/workbench/context'

const SHOWN = 3
const NONE: string[] = []

interface Dirty {
  total: number
  paths: string[]
}

interface NotSeenProps {
  folder: string // that the run starts in
  names: readonly string[] // what the goal names, or its tasks are to change (pathsIn)
  branch?: string // that the goal is about; '': none it is known of
  newest?: Newest | null // the commit that has it, likewise, which counts while its branch is the one checked out
  all?: boolean // speaks of the other files too, when none of them is named
  fetched?: boolean // speaks of all that the server's branch has beyond the one here, as git last fetched it
  inside?: boolean // the folder is one inside its repository
  first?: readonly { repo: string; path: string; files: number }[] // what the run commits itself as it starts
  along?: boolean // no plan says so yet: the files of an extension that is on go along, once the goal names them
  repo?: string // its name, where the run changes other repositories too
  className?: string
}

export function NotSeen({ folder, names, branch = '', newest, all, fetched, inside, first, along, repo, className }: NotSeenProps) {
  const store = useCommands()
  const files = !!all || !!branch || names.length > 0
  const found = useCheckout(folder && (files || newest || fetched) ? folder : null, { files, commit: newest?.commit })
  const dirty = useMemo(() => without(found?.dirty, first, repo), [found?.dirty, first, repo])
  const find = useMemo(() => finderOf(dirty?.paths ?? NONE), [dirty])
  const own = useOwnFolders(!!along)
  const mentioned = useMemo(() => find(repo ? ownNames(names, repo) : names), [find, names, repo])
  const goes = mentioned.filter((path) => own.some((folder) => path === folder || path.startsWith(`${folder}/`)))
  const named = mentioned.filter((path) => !goes.includes(path))
  const total = named.length || (all && dirty?.total) || 0
  const elsewhere = !!found?.dirty && !!branch && found.branch !== branch
  const here = found?.branch
  const remote = found?.remote
  const lacks = !!found?.lacks && here === newest?.branch
  const behind = fetched && remote?.behind ? remote.behind : 0
  const older = !!here && !elsewhere && (lacks || behind > 0)
  if (!total && !elsewhere && !older && !goes.length) return null
  const where = repo ? ` in ${repo}` : ''
  return (
    <div data-slot="not-seen" role="status" className={cn('flex flex-col gap-2', className)}>
      {elsewhere && (
        <Said
          warns
          title={found.branch ? `This is about ${branch}, and ${found.branch} is checked out${where}` : `This is about ${branch}, which is not checked out${where}`}
          text="A run starts from the branch that is checked out, so it will not see what is on the other."
          act="Switch to it"
          onAct={() => switchByHand(store, folder, branch)}
        />
      )}
      {older && (
        <Said
          warns={lacks}
          title={behind ? `${here}${where} is ${counted(behind, 'commit')} behind ${remote!.branch}` : `Newer commits of ${here}${where} are not on this computer yet`}
          text={`A run starts from your last commit, so it will not see ${behind === 1 ? 'this one' : 'them'}.`}
          act={`Bring ${here}${where} up to date`}
          onAct={() => pullByHand(store, folder, here, remote)}
        />
      )}
      {goes.length > 0 && !elsewhere && (
        <Said
          title={`${listed(goes)}${where} ${goes.length === 1 ? 'goes' : 'go'} into your branch first`}
          text={`The run commits ${goes.length === 1 ? 'it' : 'them'} as it starts, because the goal names ${goes.length === 1 ? 'it' : 'them'}.`}
        />
      )}
      {total > 0 && (
        <Said
          warns={named.length > 0}
          title={
            named.length
              ? `Not committed yet${where}: ${listed([...named.slice(0, SHOWN), ...(total > SHOWN ? [`${total - SHOWN} more`] : [])])}`
              : total === 1
                ? `One file${where || ' in this project'} is not committed`
                : `${total.toLocaleString('en')} files${where || ' in this project'} are not committed`
          }
          about={(named.length ? named : dirty!.paths).slice(0, 20).join('\n')}
          text={`A run starts from your last commit, so it will not see ${total === 1 ? 'this' : 'these'}.`}
          act={total === 1 ? 'Commit it' : 'Commit them'}
          onAct={() => saveByHand(store, folder, named, inside)}
        />
      )}
    </div>
  )
}

// without leaves out what the run commits by itself. Not all files are named, so those are counted as the plan has them.
function without(dirty: Dirty | null | undefined, first: NotSeenProps['first'], repo = ''): Dirty | null | undefined {
  const mine = first?.filter((one) => one.repo === repo)
  if (!dirty || !mine?.length) return dirty
  const paths = dirty.paths.filter((path) => !mine.some((one) => path === one.path || path.startsWith(`${one.path}/`)))
  return { paths, total: Math.max(paths.length, dirty.total - mine.reduce((sum, one) => sum + one.files, 0)) }
}

// useOwnFolders are the folders of the extensions that are on which hold nothing else: design/boards, and not models, which
// may be anything in a project (its_own in scripts/forge_extensions.py).
function useOwnFolders(wanted: boolean): readonly string[] {
  const list = useExtensions()?.extensions
  return useMemo(
    () => (wanted ? (list ?? []).flatMap((e) => (e.state === 'on' && !e.project ? (e.manifest?.permissions?.folders ?? []) : [])).filter((folder) => folder.includes('/')) : NONE),
    [list, wanted],
  )
}

interface SaidProps {
  warns?: boolean
  title: string
  about?: string // the whole of what the title names a part of
  text: ReactNode
  act?: string
  onAct?: () => void
}

function Said({ warns, title, about, text, act, onAct }: SaidProps) {
  const readOnly = useAppStatus()?.read_only ?? false
  return (
    <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      <div className="flex min-w-0 flex-[1_1_260px] items-start gap-2.5">
        <Lamp state={warns ? 'amber' : 'off'} decorative className="mt-[5px]" />
        <div className="min-w-0 flex-1">
          <p className="m-0 text-body wrap-anywhere text-ink-strong" title={about}>
            {title}
          </p>
          <p className="m-0 text-[12px] text-muted-foreground">{text}</p>
        </div>
      </div>
      {act && (
        <Button size="sm" variant="outline" disabled={readOnly} title="Opens a terminal with the line typed: read it, and press Enter" onClick={onAct}>
          {act}
        </Button>
      )}
    </div>
  )
}
