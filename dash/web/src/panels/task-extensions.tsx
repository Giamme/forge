// The extensions that the tasks of a plan work with (scripts/forge_extensions.py): a task's agent gets their skill, and
// their tools while the app is open. TaskExtensions shows a task's, each with a key that takes it away, and gives it
// another one; ExtensionSigns are the same as signs, for a list. CommittedFirst says which files of theirs the run commits
// as it starts, for the goal names them and a run begins from the last commit.
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import type { IconName } from '@/components/icon-paths'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useAsk } from '@/lib/ask'
import { extensionIcon } from '@/lib/extension-icons'
import { useExtensions } from '@/lib/extensions'
import type { RunExtensions } from '@/lib/forge'
import { useAppStatus } from '@/lib/live'
import { ownName } from '@/lib/parts'
import { cn } from '@/lib/utils'
import { counted, listed } from '@/lib/words'

type Offered = RunExtensions['extensions'][number]

const MOST = 4 // that one task works with (MOST in scripts/forge_extensions.py)

// usesOf are those that a task works with. task: its path, a part's being cart/cart-code.
function usesOf(all: RunExtensions | null | undefined, task: string): Offered[] {
  return (all?.tasks[task] ?? []).flatMap((id) => all!.extensions.find((one) => one.id === id) ?? [])
}

// The icon of one by its id. A plan may name one that is gone since.
function useIcons(): (id: string) => IconName {
  const list = useExtensions()?.extensions
  return (id) => {
    const found = list?.find((e) => e.id === id && e.state === 'on') ?? list?.find((e) => e.id === id)
    return found ? extensionIcon(found) : 'blocks'
  }
}

const brings = (one: Offered) =>
  [one.skill && 'its skill', one.tools > 0 && `${counted(one.tools, 'tool')} while the app is open`].filter((part): part is string => !!part)

export function ExtensionSigns({ all, task, className }: { all?: RunExtensions | null; task: string; className?: string }) {
  const icon = useIcons()
  const uses = usesOf(all, task)
  if (!uses.length) return null
  return (
    <span className={cn('inline-flex max-w-full items-center gap-1.5 mono-meta text-muted-foreground', className)} title={`Works with ${listed(uses.map((one) => one.name))}`}>
      {uses.map((one) => (
        <span key={one.id} className="inline-flex min-w-0 items-center gap-1">
          <Icon name={icon(one.id)} size={12} className="flex-none" />
          <span className="truncate">{one.name}</span>
        </span>
      ))}
    </span>
  )
}

interface TaskExtensionsProps {
  all: RunExtensions
  run: string // the key of the run, or of the plan that waits
  task: string // its path in the run
  at?: string // its id in the plan that `all` speaks of, where that is not the run's
  fixed?: boolean // nothing changes it now
  onChanged: () => void
}

export function TaskExtensions({ all, run, task, at = task, fixed, onChanged }: TaskExtensionsProps) {
  const ask = useAsk()
  const icon = useIcons()
  const readOnly = useAppStatus()?.read_only ?? false
  const uses = usesOf(all, at)
  const others = all.extensions.filter((one) => !uses.includes(one))
  const name = ownName(task)
  const take = (one: Offered) =>
    ask({
      title: `Take ${one.name} away from ${name}?`,
      text: `Its dwarf then works without the skill and the tools of ${one.name}. Files that the task names stay part of it.`,
      action: 'Take it away',
      closeOnDone: true,
      request: { kind: 'control.extensions', run, task, take: [one.id] },
      onDone: onChanged,
    })
  const give = (one: Offered) =>
    ask({
      title: `Let ${name} work with ${one.name}?`,
      text: `Its dwarf gets ${listed(brings(one))}. What it makes with them is part of its work, in the task's own copy of the project.`,
      action: 'Let it',
      closeOnDone: true,
      request: { kind: 'control.extensions', run, task, give: [one.id] },
      onDone: onChanged,
    })
  return (
    <ul aria-label={`The extensions that ${name} works with`} className="m-0 flex list-none flex-wrap items-baseline gap-1.5 p-0">
      {uses.map((one) => (
        <li key={one.id} title={`${one.about}\nIts dwarf gets ${listed(brings(one))}.`} className="inline-flex items-center gap-1.5 rounded-small border border-rule-2 bg-module-2 pr-0.5 pl-1.5 text-[12.5px] text-ink-strong">
          {/* The line it stands on is that of its first child: a letter's here, not the icon's. */}
          <span aria-hidden className="-mr-1.5 w-0 select-none">
            {'\u200b'}
          </span>
          <Icon name={icon(one.id)} size={13} className="flex-none text-ink-2" />
          {one.name}
          {fixed ? (
            <span className="w-1" />
          ) : (
            <Button size="icon-sm" variant="ghost" disabled={readOnly} aria-label={`Take ${one.name} away`} title={`Take ${one.name} away from this task`} onClick={() => take(one)}>
              ×
            </Button>
          )}
        </li>
      ))}
      {!fixed && others.length > 0 && uses.length < MOST && (
        <li className="self-center">
          <DropdownMenu>
            <DropdownMenuTrigger
              render={
                <Button size={uses.length ? 'icon-sm' : 'sm'} variant="ghost" className={uses.length ? undefined : '-ml-2.5'} disabled={readOnly} aria-label="Add an extension" title="Let this task work with an extension">
                  <Icon name="plus" size={12} />
                  {!uses.length && 'Add an extension'}
                </Button>
              }
            />
            <DropdownMenuContent className="w-72">
              {others.map((one) => (
                <DropdownMenuItem key={one.id} onClick={() => give(one)} className="items-start py-1.5">
                  <Icon name={icon(one.id)} size={14} className="mt-0.5" />
                  <span className="flex min-w-0 flex-col">
                    <span>{one.name}</span>
                    <span className="line-clamp-2 text-[12px] leading-4 text-muted-foreground">{one.about}</span>
                  </span>
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>
        </li>
      )}
    </ul>
  )
}

export function CommittedFirst({ all, className }: { all?: RunExtensions | null; className?: string }) {
  if (!all?.first.length) return null
  const files = all.first.reduce((sum, one) => sum + one.files, 0)
  const one = all.first.length === 1
  return (
    <div role="status" className={cn('flex items-start gap-2.5', className)}>
      <Lamp state="off" decorative className="mt-[5px]" />
      <div className="min-w-0 flex-1">
        <p className="m-0 text-body wrap-anywhere text-ink-strong">
          Goes into your branch first: {listed(all.first.map(({ repo, path }) => (repo ? `${path} in ${repo}` : path)))}
        </p>
        <p className="m-0 text-[12px] text-muted-foreground">
          {`The goal names ${one ? 'it' : 'them'}, and a run starts from your last commit. Approving commits ${files === 1 ? 'this one file' : `these ${files.toLocaleString('en')} files`} and nothing else.`}
        </p>
      </div>
    </div>
  )
}
