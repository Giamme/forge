// forge's model profiles in a list, with the one in use: which model does what in each, a mark on those that do not run
// on this machine, and what can be done to it (use-profiles.ts).
import { Fragment, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { poolOf, usableHere, whyNot, type ModelScan } from '@/lib/profile-draft'
import { repairsFindings } from '@/lib/profile-words'
import { TIERS, type Profile } from '@/lib/setup'
import { cn } from '@/lib/utils'
import type { ProfileActions } from './use-profiles'

// ---- the profiles

const LEVELS: Record<string, string> = { builtin: 'Built in', user: 'Yours', repo: "The repository's" }
const TIER_WORD: Record<(typeof TIERS)[number], string> = { low: 'Low', medium: 'Medium', high: 'High' }

// What a list of profiles adds to a model of one, where it knows more: how the model did here on such tasks,
// and showing it in the Model pane.
export interface AboutModels {
  record: (alias: string, tier: (typeof TIERS)[number]) => ReactNode
  picked: string | null
  onPick: (alias: string) => void
}

export function ProfilesTable({
  profiles,
  current,
  scan,
  actions,
  about,
}: {
  profiles: Profile[]
  current: string | null
  scan: ModelScan | null | undefined
  actions: ProfileActions
  about?: AboutModels
}) {
  return (
    <Table className="min-w-[720px]">
      <TableHeader>
        <TableRow>
          <TableHead className="w-[17%] pl-3.5">Profile</TableHead>
          <TableHead className={about ? 'w-[33%]' : 'w-[30%]'}>Implementer by difficulty</TableHead>
          <TableHead className={about ? 'w-[27%]' : 'w-[30%]'}>Review by difficulty</TableHead>
          <TableHead className="w-[13%]">Planner</TableHead>
          <TableHead className="w-[10%]">
            <span className="sr-only">Use or change</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {profiles.map((profile) => {
          const routing = profile.body?.routing
          const isCurrent = profile.name === current
          const problems = profile.problems ?? []
          return (
            <Fragment key={profile.name}>
              <TableRow aria-selected={isCurrent || undefined} data-profile={profile.name} className={problems.length ? '[&>td]:border-b-0 [&>th]:border-b-0' : undefined}>
                <TableHead scope="row" className="py-2.5 pl-3.5 align-top">
                  <span className="flex flex-col gap-0.5">
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="text-[15px] leading-6 font-semibold text-ink-strong">{profile.name}</span>
                      {isCurrent && <Badge variant="label">default</Badge>}
                    </span>
                    <span className="text-[12px] font-normal text-muted-foreground">{LEVELS[profile.level ?? ''] ?? profile.level}</span>
                  </span>
                </TableHead>
                <TableCell className="py-2.5 align-top">
                  <Tiers routing={routing?.dwarf} scan={scan} about={about} />
                </TableCell>
                <TableCell className="py-2.5 align-top">
                  <Tiers routing={routing?.qa} scan={scan} about={about && { ...about, record: () => null }} />
                  {repairsFindings(profile) && <span className="mt-0.5 block text-[12px] text-muted-foreground">Repairs small findings</span>}
                </TableCell>
                <TableCell className="py-2.5 align-top">{routing?.planner ? <Spec spec={routing.planner} scan={scan} about={about} /> : <span className="text-muted-foreground">—</span>}</TableCell>
                <TableCell className="py-2.5 align-top">
                  <span className="flex items-center justify-end gap-1">
                    {problems.length > 0 ? (
                      profile.level === 'user' && (
                        <Button size="sm" variant="outline" aria-label={`Mend ${profile.name}`} onClick={() => actions.edit(profile)}>
                          Mend
                        </Button>
                      )
                    ) : (
                      !isCurrent && (
                        <Button size="sm" variant="outline" aria-label={`Use ${profile.name}`} onClick={() => actions.use(profile)}>
                          Use
                        </Button>
                      )
                    )}
                    <ProfileMenu profile={profile} isCurrent={isCurrent} actions={actions} />
                  </span>
                </TableCell>
              </TableRow>
              {problems.length > 0 && (
                <TableRow className={isCurrent ? '[&>td]:bg-module-2' : undefined}>
                  <TableCell colSpan={5} className="pt-0 pb-3 pl-3.5 whitespace-normal">
                    <Problems of={problems} />
                  </TableCell>
                </TableRow>
              )}
            </Fragment>
          )
        })}
      </TableBody>
    </Table>
  )
}

// Problems is why forge refuses a run with a profile, in its own words: they name the places in the file.
export function Problems({ of: problems }: { of: string[] }) {
  return (
    <span className="flex flex-col gap-0.5 text-[12.5px] leading-[18px]">
      <span className="text-warn-ink">forge cannot use this one, and a run that takes it stops:</span>
      {problems.map((problem) => (
        <code key={problem} className="mono-code wrap-anywhere text-ink-2">
          {problem}
        </code>
      ))}
    </span>
  )
}

// ProfileMenu is what else can be done to a profile. forge's own cannot be changed: a copy of it can.
function ProfileMenu({ profile, isCurrent, actions }: { profile: Profile; isCurrent: boolean; actions: ProfileActions }) {
  const yours = profile.level === 'user'
  return (
    <DropdownMenu>
      <Tip label={yours ? 'Edit, copy or delete it' : 'Copy it to change it'}>
        <DropdownMenuTrigger render={<Button size="icon-sm" variant="ghost" aria-label={`More for ${profile.name}`} />}>
          <Icon name="more" size={14} />
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end">
        {yours && (
          <DropdownMenuItem onClick={() => actions.edit(profile)}>
            <Icon name="pen" size={14} />
            Edit
          </DropdownMenuItem>
        )}
        <DropdownMenuItem onClick={() => actions.copy(profile)}>
          <Icon name="copy" size={14} />
          {yours ? 'Copy' : 'Copy and change'}
        </DropdownMenuItem>
        {isCurrent && (
          <DropdownMenuItem onClick={() => actions.use(null)}>
            <Icon name="minus" size={14} />
            Go without a default
          </DropdownMenuItem>
        )}
        {yours && (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onClick={() => actions.remove(profile)}>
              <Icon name="kit:trash" size={14} />
              Delete
            </DropdownMenuItem>
          </>
        )}
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

// Tiers are the models of a profile by difficulty. In a narrow panel the count behind a share goes, which its title has
// too, and then a long name is cut: nothing runs into the next column.
function Tiers({ routing: named, scan, about }: { routing?: Record<string, string[]>; scan: ModelScan | null | undefined; about?: AboutModels }) {
  if (!named) return <span className="text-muted-foreground">—</span>
  const routing = poolOf(named)
  return (
    <span className="grid grid-cols-[52px_minmax(0,max-content)_minmax(max-content,1fr)] items-baseline gap-x-3 gap-y-0.5">
      {TIERS.map((tier) =>
        (routing[tier].length ? routing[tier] : [null]).map((spec, i) => (
          <span key={`${tier}:${spec}`} className="contents">
            <span className="text-[12px] text-muted-foreground">{i === 0 && `${TIER_WORD[tier]} `}</span>
            {spec ? <Spec spec={spec} scan={scan} about={about} /> : <span className="text-muted-foreground">—</span>}
            <span className="@max-[920px]/profiles:[&_[data-slot=share-count]]:hidden">{spec && about?.record(spec.split(':')[0], tier)}</span>
          </span>
        )),
      )}
    </span>
  )
}

// Spec is a spec as a profile names it, marked when its model does not run on this machine. Where the page has
// a Model pane beside it, pressing it shows the model there.
function Spec({ spec, scan, about }: { spec: string; scan: ModelScan | null | undefined; about?: AboutModels }) {
  const usable = usableHere(spec, scan)
  const alias = spec.split(':')[0]
  const text = (
    <>
      {spec}
      {!usable && (
        <>
          <span className="sr-only"> (not on this machine)</span>
          <span aria-hidden="true">*</span>
        </>
      )}
    </>
  )
  const title = whyNot(spec, scan)
  const look = cn('min-h-7 truncate text-left font-mono text-[12px] leading-7', usable ? 'text-ink' : 'text-warn-ink')
  if (!about)
    return (
      <span className={look} title={title}>
        {text}
      </span>
    )
  return (
    <button
      type="button"
      title={title ?? `Show ${alias} in the Model pane`}
      aria-pressed={about.picked === alias}
      onClick={() => about.onPick(alias)}
      className={cn(look, '-mx-1.5 cursor-pointer rounded-small px-1.5 hover:bg-key-hover', about.picked === alias && 'tile-on')}
    >
      {text}
    </button>
  )
}
