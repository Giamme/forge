// What the setup page's Models step and the Profiles panel share: forge's model profiles with the one in
// use, and New profile, which builds one from the models this machine can run (forge models, the
// harnesses' own lists included) and saves it through `forge config profile create`, shown first.
import { useState, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { Popover, PopoverContent, PopoverTitle, PopoverTrigger } from '@/components/ui/popover'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { useAsk } from '@/lib/ask'
import {
  bodyOf,
  choicesOf,
  DEFAULT_EFFORT,
  draftFrom,
  problemOf,
  specOf,
  usableHere,
  type Choice,
  type Draft,
  type ModelScan,
} from '@/lib/profile-draft'
import { TIERS, type Profile } from '@/lib/setup'
import { cn } from '@/lib/utils'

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
  onUse,
  about,
}: {
  profiles: Profile[]
  current: string | null
  scan: ModelScan | null | undefined
  onUse: (profile: Profile) => void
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
            <span className="sr-only">Use</span>
          </TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        {profiles.map((profile) => {
          const routing = profile.body?.routing
          const isCurrent = profile.name === current
          return (
            <TableRow key={profile.name} aria-selected={isCurrent || undefined} data-profile={profile.name}>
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
              </TableCell>
              <TableCell className="py-2.5 align-top">{routing?.planner ? <Spec spec={routing.planner} scan={scan} about={about} /> : <span className="text-muted-foreground">—</span>}</TableCell>
              <TableCell className="py-2.5 text-right align-top">
                {!isCurrent && (
                  <Button size="sm" variant="outline" aria-label={`Use ${profile.name}`} onClick={() => onUse(profile)}>
                    Use
                  </Button>
                )}
              </TableCell>
            </TableRow>
          )
        })}
      </TableBody>
    </Table>
  )
}

function Tiers({ routing, scan, about }: { routing?: Record<string, string[]>; scan: ModelScan | null | undefined; about?: AboutModels }) {
  if (!routing) return <span className="text-muted-foreground">—</span>
  return (
    <span className="grid grid-cols-[52px_minmax(0,max-content)_minmax(0,1fr)] items-baseline gap-x-3 gap-y-0.5">
      {TIERS.map((tier) =>
        (routing[tier]?.length ? routing[tier] : [null]).map((spec, i) => (
          <span key={`${tier}:${spec}`} className="contents">
            <span className="text-[12px] text-muted-foreground">{i === 0 && `${TIER_WORD[tier]} `}</span>
            {spec ? <Spec spec={spec} scan={scan} about={about} /> : <span className="text-muted-foreground">—</span>}
            <span>{spec && about?.record(spec.split(':')[0], tier)}</span>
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
  const title = usable ? undefined : `${spec} does not run on this machine: none of its harnesses is on PATH`
  const look = cn('min-h-6 truncate text-left font-mono text-[12px] leading-6', usable ? 'text-ink' : 'text-warn-ink')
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
      className={cn(look, '-mx-1.5 cursor-pointer rounded-small px-1.5 hover:bg-key-hover', about.picked === alias && 'bg-key shadow-[inset_0_0_0_1px_var(--fd-rule-2)]')}
    >
      {text}
    </button>
  )
}

// ---- New profile

const ROLES = [
  { key: 'dwarf', label: 'Implementer', hint: 'writes the change' },
  { key: 'qa', label: 'Reviewer', hint: 'checks it' },
] as const

// NewProfile is the New profile key and its sheet: a name, the profile it starts from, and the models
// of each role by difficulty, picked from those this machine can run. Create shows the command first.
export function NewProfile({
  profiles,
  current,
  scan,
  onCreated,
  variant = 'outline',
}: {
  profiles: Profile[]
  current: string | null
  scan: ModelScan | null | undefined
  onCreated: () => void
  variant?: 'outline' | 'default'
}) {
  const ask = useAsk()
  const [open, setOpen] = useState(false)
  const start = () => profiles.find((p) => p.name === current) ?? profiles[0] ?? null
  const [draft, setDraft] = useState<Draft>(() => draftFrom(start()))
  const choices = choicesOf(scan)
  const base = profiles.find((p) => p.name === draft.from) ?? null
  const problem = problemOf(
    draft,
    profiles.map((p) => p.name),
  )
  const create = () => {
    setOpen(false)
    ask({
      title: `Create the profile ${draft.name}?`,
      text: 'forge checks every model in it, and keeps it with your profiles. Use makes it the default afterwards.',
      action: 'Create',
      request: { kind: 'profile.create', name: draft.name, body: bodyOf(draft, base) },
      closeOnDone: true,
      onDone: () => {
        setDraft(draftFrom(start()))
        onCreated()
      },
    })
  }
  return (
    <>
      <Button size="sm" variant={variant} onClick={() => setOpen(true)}>
        <Icon name="plus" size={13} />
        New profile
      </Button>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="w-[min(820px,100%)]">
          <div className="flex flex-col gap-1 border-b border-rule px-4 pt-3.5 pb-3">
            <DialogTitle>New profile</DialogTitle>
            <DialogDescription>
              Which model writes and which reviews a task, by how hard the task is. The picks are the models this machine can run.
            </DialogDescription>
          </div>
          <div className="flex min-h-0 flex-col gap-4 overflow-auto px-4 py-3.5">
            <div className="flex flex-wrap items-end gap-4">
              <label className="flex flex-col gap-1">
                <span className="label-small text-muted-foreground">Name</span>
                <Input
                  size="sm"
                  value={draft.name}
                  placeholder="my-profile"
                  onChange={(e) => setDraft({ ...draft, name: e.target.value.trim() })}
                  className="w-56 font-mono"
                  autoFocus
                />
              </label>
              <label className="flex flex-col gap-1">
                <span className="label-small text-muted-foreground">Start from</span>
                <NativeSelect
                  size="sm"
                  value={draft.from}
                  onChange={(e) => setDraft(draftFrom(profiles.find((p) => p.name === e.target.value) ?? null, draft.name))}
                >
                  <NativeSelectOption value="">Nothing</NativeSelectOption>
                  {profiles.map((p) => (
                    <NativeSelectOption key={p.name} value={p.name}>
                      {p.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              </label>
              {base && <span className="pb-1 text-[12px] text-muted-foreground">Its retries, gates and budget come along.</span>}
            </div>
            <table className="w-full border-collapse text-left">
              <caption className="sr-only">Models by role and difficulty</caption>
              <thead>
                <tr>
                  <th scope="col" className="w-36 pb-1.5" />
                  {TIERS.map((tier) => (
                    <th key={tier} scope="col" className="pb-1.5 label-small font-normal text-muted-foreground">
                      {`${tier[0].toUpperCase()}${tier.slice(1)} tasks`}
                    </th>
                  ))}
                </tr>
              </thead>
              <tbody>
                {ROLES.map((role) => (
                  <tr key={role.key} className="border-t border-rule align-top">
                    <th scope="row" className="py-2 pr-3 font-normal">
                      <span className="block text-[13px] font-semibold text-ink-strong">{role.label}</span>
                      <span className="mono-meta text-muted-foreground">{role.hint}</span>
                    </th>
                    {TIERS.map((tier) => (
                      <td key={tier} className="py-2 pr-2">
                        <SpecList
                          label={`${role.label}, ${tier} tasks`}
                          specs={draft[role.key][tier]}
                          scan={scan}
                          choices={choices}
                          onChange={(next) => setDraft({ ...draft, [role.key]: { ...draft[role.key], [tier]: next } })}
                        />
                      </td>
                    ))}
                  </tr>
                ))}
                <tr className="border-t border-rule align-top">
                  <th scope="row" className="py-2 pr-3 font-normal">
                    <span className="block text-[13px] font-semibold text-ink-strong">Planner</span>
                    <span className="mono-meta text-muted-foreground">splits the goal</span>
                  </th>
                  <td colSpan={3} className="py-2">
                    <SpecList
                      label="Planner"
                      one
                      specs={draft.planner ? [draft.planner] : []}
                      scan={scan}
                      choices={choices}
                      onChange={(next) => setDraft({ ...draft, planner: next[0] ?? '' })}
                    />
                  </td>
                </tr>
              </tbody>
            </table>
            {choices.length === 0 && <p className="m-0 text-[12px] text-warn-ink">No model runs on this machine yet, so there is nothing to pick: install a harness first.</p>}
            <p className="m-0 text-[12px] text-muted-foreground">
              Two models in one place share the tasks between them. A model marked <span className="text-warn-ink">*</span> does not run on this machine.
            </p>
          </div>
          <DialogFooter>
            <span className={cn('min-w-0 flex-1 text-[12px]', problem ? 'text-muted-foreground' : 'text-ink-2')}>{problem ?? `forge config profile create ${draft.name} --file -`}</span>
            <Button size="sm" variant="ghost" onClick={() => setOpen(false)}>
              Cancel
            </Button>
            <Button size="sm" disabled={!!problem} onClick={create}>
              Create profile
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  )
}

function SpecList({
  label,
  specs,
  scan,
  choices,
  onChange,
  one,
}: {
  label: string
  specs: string[]
  scan: ModelScan | null | undefined
  choices: Choice[]
  onChange: (next: string[]) => void
  one?: boolean
}) {
  return (
    <div role="group" aria-label={label} className="flex flex-wrap items-center gap-1">
      {specs.map((spec) => {
        const here = usableHere(spec, scan)
        return (
          <span
            key={spec}
            className={cn('inline-flex items-center gap-0.5 rounded-small border py-px pr-0.5 pl-1.5 font-mono text-[12px]', here ? 'border-rule-2 text-ink' : 'border-warn-ink/50 text-warn-ink')}
            title={here ? spec : `${spec} does not run on this machine`}
          >
            {spec}
            {!here && <span aria-hidden="true">*</span>}
            <button
              type="button"
              aria-label={`Remove ${spec} from ${label}`}
              onClick={() => onChange(specs.filter((s) => s !== spec))}
              className="grid size-4 cursor-pointer place-items-center rounded-small text-muted-foreground outline-none hover:bg-key-hover hover:text-ink focus-visible:ring-2 focus-visible:ring-route"
            >
              <Icon name="close" size={11} />
            </button>
          </span>
        )
      })}
      {(!one || specs.length === 0) && (
        <ModelPicker label={label} choices={choices} onPick={(spec) => onChange(one ? [spec] : specs.includes(spec) ? specs : [...specs, spec])}>
          {specs.length ? 'Add' : 'Pick'}
        </ModelPicker>
      )}
    </div>
  )
}

function ModelPicker({ label, choices, onPick, children }: { label: string; choices: Choice[]; onPick: (spec: string) => void; children: ReactNode }) {
  const [open, setOpen] = useState(false)
  const [picked, setPicked] = useState<Choice | null>(null)
  const [effort, setEffort] = useState(DEFAULT_EFFORT)
  const [text, setText] = useState('')
  const [latest, setLatest] = useState(true)
  const efforts = picked?.efforts ?? []
  const pick = (choice: Choice) => {
    setPicked(choice)
    setEffort(choice.efforts.includes(DEFAULT_EFFORT) ? DEFAULT_EFFORT : (choice.efforts[choice.efforts.length - 1] ?? ''))
  }
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  const matched = choices.filter((c) => {
    const hay = [c.alias, c.model, c.name, c.family, c.harness].filter(Boolean).join(' ').toLowerCase()
    return words.every((w) => hay.includes(w))
  })
  const shown = latest ? matched.filter((c) => !c.older) : matched
  const olderHidden = matched.length - shown.length
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger
        disabled={choices.length === 0}
        aria-label={`${children === 'Add' ? 'Add a model to' : 'Pick a model for'} ${label}`}
        className="inline-flex h-[22px] cursor-pointer items-center gap-1 rounded-small border border-dashed border-rule-2 px-1.5 text-[12px] text-ink-2 outline-none hover:border-rule hover:text-ink-strong focus-visible:ring-2 focus-visible:ring-route disabled:cursor-not-allowed disabled:opacity-50"
      >
        <Icon name="plus" size={11} />
        {children}
      </PopoverTrigger>
      <PopoverContent align="start" className="w-96 gap-2 p-2">
        <PopoverTitle className="px-1">{label}</PopoverTitle>
        <div className="flex items-center gap-2 px-1">
          <span className="relative flex min-w-0 flex-1 items-center">
            <Icon name="search" size={12} className="pointer-events-none absolute left-2 text-muted-foreground" />
            <Input size="sm" aria-label="Filter models" placeholder="Filter" value={text} onChange={(e) => setText(e.target.value)} className="w-full pl-6" />
          </span>
          <label className="flex flex-none items-center gap-1.5 text-[12px] text-ink-2">
            <input type="checkbox" checked={latest} onChange={(e) => setLatest(e.target.checked)} className="accent-route" />
            Latest only
          </label>
        </div>
        <div role="listbox" aria-label="Models on this machine" className="flex max-h-72 flex-col overflow-auto">
          {shown.map((choice) => (
            <button
              key={choice.key}
              type="button"
              role="option"
              aria-selected={picked?.key === choice.key}
              onClick={() => pick(choice)}
              className={cn(
                'flex min-h-7 cursor-pointer items-center gap-2 rounded-small px-1.5 py-1 text-left outline-none hover:bg-key-hover focus-visible:ring-2 focus-visible:ring-route',
                picked?.key === choice.key && 'bg-key-hover',
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[12px] text-ink-strong">{choice.alias}</span>
                <span className="block truncate mono-meta text-muted-foreground">
                  {choice.alias === choice.model ? (choice.name ?? choice.family ?? '') : choice.model}
                  {` on ${choice.harness}`}
                  {choice.older ? ' · older' : ''}
                </span>
              </span>
            </button>
          ))}
        </div>
        {shown.length === 0 && <p className="m-0 px-1.5 text-[12px] text-muted-foreground">No model matches.</p>}
        {olderHidden > 0 && (
          <button type="button" onClick={() => setLatest(false)} className="min-h-7 cursor-pointer self-start rounded-small px-1.5 py-1 text-left text-[12px] text-ink-2 outline-none hover:bg-key-hover focus-visible:ring-2 focus-visible:ring-route">
            {`Show ${olderHidden} older ${olderHidden === 1 ? 'version' : 'versions'}`}
          </button>
        )}
        {picked && efforts.length > 0 && (
          <div role="radiogroup" aria-label="Effort" className="flex flex-wrap items-center gap-1 px-1">
            <span className="mr-1 label-small text-muted-foreground">Effort</span>
            {efforts.map((e) => (
              <button
                key={e}
                type="button"
                role="radio"
                aria-checked={effort === e}
                onClick={() => setEffort(e)}
                className={cn(
                  'cursor-pointer rounded-small px-1.5 py-px font-mono text-[11px] outline-none focus-visible:ring-2 focus-visible:ring-route',
                  effort === e ? 'bg-key text-ink-strong shadow-[inset_0_0_0_1px_var(--fd-rule-2)]' : 'text-ink-2 hover:text-ink-strong',
                )}
              >
                {e}
              </button>
            ))}
          </div>
        )}
        <div className="flex items-center gap-2 border-t border-rule px-1 pt-2">
          <span className="min-w-0 flex-1 truncate font-mono text-[12px] text-ink-2">{picked ? specOf(picked, effort) : 'Pick a model'}</span>
          <Button
            size="sm"
            disabled={!picked}
            onClick={() => {
              if (!picked) return
              onPick(specOf(picked, effort))
              setOpen(false)
              setPicked(null)
            }}
          >
            {children}
          </Button>
        </div>
      </PopoverContent>
    </Popover>
  )
}
