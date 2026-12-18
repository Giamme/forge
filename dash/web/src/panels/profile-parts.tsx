// What the setup page's Models step, the On this machine panel and the Profiles panel share: the models
// this machine can run (forge models), forge's model profiles with the one in use, and New profile, which
// builds one from the models found and saves it through `forge config profile create`, shown first.
import { useState, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { Lamp } from '@/components/forge/lamp'
import { ModelPlate } from '@/components/forge/plate'
import { Tip } from '@/components/tooltip-button'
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
  type MachineModel,
  type ModelScan,
} from '@/lib/profile-draft'
import { TIERS, type Profile } from '@/lib/setup'
import { cn } from '@/lib/utils'

const HARNESS_ORDER = ['claude', 'codex', 'openclaude', 'opencode', 'antigravity', 'grok']

// ---- the models found

export function ModelsFound({ scan, error, compact, onRescan }: { scan: ModelScan | null | undefined; error?: string; compact?: boolean; onRescan?: () => void }) {
  const [all, setAll] = useState(false)
  if (!scan) {
    return <p className="m-0 px-3.5 py-3 text-body text-muted-foreground">{error ? `forge could not list the models: ${error}` : 'This forge cannot list the models yet: update it (forge update).'}</p>
  }
  const here = HARNESS_ORDER.filter((h) => scan.harnesses[h]?.path)
  const usable = scan.models.filter((m) => m.usable)
  const total = usable.length + scan.opencode.filter((m) => m.here && m.spec).length
  const shown = scan.models.filter((m) => (all ? true : m.usable && (!compact || !m.older)))
  const extra = scan.opencode.filter((m) => all || m.here)
  return (
    <div className="flex flex-col">
      <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1 border-b border-rule px-3.5 py-2.5">
        <span className="text-[15px] font-semibold text-ink-strong">
          {total} {total === 1 ? 'model' : 'models'} you can use
        </span>
        <span className="mono-meta text-muted-foreground">{here.length ? `through ${here.join(', ')}` : 'no harness on this machine'}</span>
        <span className="flex-1" />
        <label className="flex items-center gap-1.5 text-[12px] text-ink-2">
          <input type="checkbox" checked={all} onChange={(e) => setAll(e.target.checked)} className="accent-route" />
          Show every model forge knows
        </label>
        {onRescan && (
          <Tip label="Look again">
            <Button variant="ghost" size="icon-sm" aria-label="Look for models again" onClick={onRescan}>
              <Icon name="refresh" size={14} />
            </Button>
          </Tip>
        )}
      </div>
      {shown.length === 0 && extra.length === 0 ? (
        <p className="m-0 px-3.5 py-3 text-body text-muted-foreground">No model forge knows runs on this machine yet: install a harness first (Harnesses, Marketplace).</p>
      ) : (
        <ul aria-label="Models" className="m-0 grid list-none grid-cols-[repeat(auto-fill,minmax(250px,1fr))] gap-px bg-rule p-0">
          {shown.map((m) => (
            <ModelItem key={m.alias} model={m} />
          ))}
          {extra.map((m) => (
            <li key={m.id} className="flex min-w-0 flex-col gap-1 bg-module px-3.5 py-2.5" aria-label={m.id}>
              <span className="truncate font-mono text-[13px] text-ink-strong" title={m.id}>
                {m.id}
              </span>
              <span className="mono-meta text-muted-foreground">
                {m.provider} in opencode&apos;s config{m.spec ? '' : ' · its id has a colon: a profile cannot name it'}
              </span>
            </li>
          ))}
        </ul>
      )}
      {scan.problems.map((p) => (
        <p key={p} className="m-0 border-t border-rule px-3.5 py-2 text-[12px] text-warn-ink">
          {p}
        </p>
      ))}
      <p className="m-0 border-t border-rule px-3.5 py-2 text-[12px] text-muted-foreground">
        Found on PATH, not checked: a harness can be installed and still not signed in. <span className="font-mono">forge doctor --spec SPEC</span> checks one.
      </p>
    </div>
  )
}

function ModelItem({ model }: { model: MachineModel }) {
  return (
    <li className={cn('flex min-w-0 flex-col gap-1 bg-module px-3.5 py-2.5', !model.usable && 'opacity-60')} aria-label={model.alias}>
      <span className="flex items-center gap-2">
        <ModelPlate model={model.alias} />
        <span className="min-w-0 truncate font-mono text-[12px] text-ink-2" title={model.model}>
          {model.model}
        </span>
        {model.older && <span className="label-small text-muted-foreground">older</span>}
      </span>
      <span className="flex flex-wrap gap-x-2.5 gap-y-0.5">
        {model.runs_on.map((r) => (
          <span key={r.harness} className={cn('inline-flex items-center gap-1 font-mono text-[11px]', r.here ? 'text-ink-2' : 'text-muted-foreground')} title={`${r.model} on ${r.harness}${r.here ? '' : ': not on this machine'}`}>
            <Lamp state={r.here ? 'green' : 'off'} decorative />
            {r.harness}
          </span>
        ))}
        {model.efforts.length > 1 && <span className="mono-meta text-muted-foreground">{`${model.efforts[0]} to ${model.efforts[model.efforts.length - 1]}`}</span>}
      </span>
    </li>
  )
}

// ---- the profiles

export function ProfilesTable({
  profiles,
  current,
  scan,
  onUse,
}: {
  profiles: Profile[]
  current: string | null
  scan: ModelScan | null | undefined
  onUse: (profile: Profile) => void
}) {
  return (
    <Table className="min-w-[760px]">
      <TableHeader>
        <TableRow>
          <TableHead className="w-[18%] pl-3.5">Profile</TableHead>
          <TableHead className="w-[30%]">Implementer by difficulty</TableHead>
          <TableHead className="w-[30%]">Review by difficulty</TableHead>
          <TableHead className="w-[12%]">Planner</TableHead>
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
              <TableHead scope="row" className="pl-3.5">
                <span className="flex flex-wrap items-center gap-2">
                  <span className="text-[15px] font-semibold text-ink-strong">{profile.name}</span>
                  <span className="mono-meta text-muted-foreground">{profile.level}</span>
                  {isCurrent && <Badge variant="label">default</Badge>}
                </span>
              </TableHead>
              <TableCell className="mono-meta text-ink">
                <Tiers routing={routing?.dwarf} scan={scan} />
              </TableCell>
              <TableCell className="mono-meta text-ink">
                <Tiers routing={routing?.qa} scan={scan} />
              </TableCell>
              <TableCell className="mono-meta text-ink">{routing?.planner ? <Spec spec={routing.planner} scan={scan} /> : '—'}</TableCell>
              <TableCell className="text-right">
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

function Tiers({ routing, scan }: { routing?: Record<string, string[]>; scan: ModelScan | null | undefined }) {
  if (!routing) return <span className="text-muted-foreground">—</span>
  return (
    <span className="flex flex-col">
      {TIERS.map((tier) => (
        <span key={tier}>
          <span className="text-muted-foreground">{tier} </span>
          {routing[tier]?.length
            ? routing[tier].map((spec, i) => (
                <span key={spec}>
                  {i > 0 && ', '}
                  <Spec spec={spec} scan={scan} />
                </span>
              ))
            : '—'}
        </span>
      ))}
    </span>
  )
}

// Spec is a spec as a profile names it, marked when its model does not run on this machine.
function Spec({ spec, scan }: { spec: string; scan: ModelScan | null | undefined }) {
  if (usableHere(spec, scan)) return <span>{spec}</span>
  return (
    <span className="text-warn-ink" title={`${spec} does not run on this machine: none of its harnesses is on PATH`}>
      {spec}
      <span className="sr-only"> (not on this machine)</span>
      <span aria-hidden="true">*</span>
    </span>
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
  const efforts = picked?.efforts ?? []
  const pick = (choice: Choice) => {
    setPicked(choice)
    setEffort(choice.efforts.includes(DEFAULT_EFFORT) ? DEFAULT_EFFORT : (choice.efforts[choice.efforts.length - 1] ?? ''))
  }
  const current = choices.filter((c) => !c.older)
  const older = choices.filter((c) => c.older)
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
      <PopoverContent align="start" className="w-80 gap-2 p-2">
        <PopoverTitle className="px-1">{label}</PopoverTitle>
        <div role="listbox" aria-label="Models on this machine" className="flex max-h-64 flex-col overflow-auto">
          {[...current, ...older].map((choice, i) => (
            <button
              key={choice.key}
              type="button"
              role="option"
              aria-selected={picked?.key === choice.key}
              onClick={() => pick(choice)}
              className={cn(
                'flex cursor-pointer items-center gap-2 rounded-small px-1.5 py-1 text-left outline-none hover:bg-key-hover focus-visible:ring-2 focus-visible:ring-route',
                picked?.key === choice.key && 'bg-key-hover',
                i === current.length && i > 0 && 'mt-1 border-t border-rule pt-1.5',
              )}
            >
              <span className="min-w-0 flex-1">
                <span className="block truncate font-mono text-[12px] text-ink-strong">{choice.alias}</span>
                <span className="block truncate mono-meta text-muted-foreground">
                  {choice.model} on {choice.harness}
                  {choice.older ? ' · older' : ''}
                </span>
              </span>
            </button>
          ))}
        </div>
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
