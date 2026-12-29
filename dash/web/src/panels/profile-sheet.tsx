// The sheet a model profile is written on: a new one, a copy of another, or one of yours that changes. Which model
// writes, reviews and plans, by how hard a task is, picked from those this machine can run; and what happens to work
// that does not pass. Saved through `forge config profile create` or `edit`, shown first.
import { useId, type ReactNode } from 'react'
import { Banner } from '@/components/banner'
import { Lamp } from '@/components/forge/lamp'
import { Button } from '@/components/ui/button'
import { Dialog, DialogContent, DialogDescription, DialogFooter, DialogTitle } from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { NativeSelect, NativeSelectOption } from '@/components/ui/native-select'
import { useAsk } from '@/lib/ask'
import { useKept } from '@/lib/kept'
import { bodyOf, choicesOf, copyName, draftFrom, oneModel, problemOf, type Draft, type ModelScan } from '@/lib/profile-draft'
import { modelName } from '@/lib/profile-words'
import { TIERS, type Profile } from '@/lib/setup'
import { typedName } from '@/lib/typed-name'
import { cn } from '@/lib/utils'
import { ModelsHere } from './model-picker'

const ROLES = [
  { key: 'dwarf', label: 'Implementer', hint: 'writes the change' },
  { key: 'qa', label: 'Reviewer', hint: 'checks it' },
] as const

const SINGLES = [
  { key: 'planner', label: 'Planner', hint: 'splits the goal' },
  { key: 'final', label: 'Final reviewer', hint: 'reads the whole run' },
] as const

// What the sheet is of: a profile that changes, or a new one that starts from another (or from nothing).
export interface SheetOf {
  edit: boolean
  from: Profile | null
  name: string
}

const sameModels = (a: Draft, b: Draft) => (['dwarf', 'qa', 'planner', 'final'] as const).every((role) => same(a[role], b[role]))

// freeName is a name no profile has: the one wanted, or a copy of it.
function freeName(wanted: string, profiles: Profile[]): string {
  const name = wanted.replace(/[^A-Za-z0-9._-]+/g, '-')
  const taken = profiles.map((p) => p.name)
  return taken.includes(name) ? copyName(name, taken) : name
}

// What was written on a sheet, and what the profile held when that began.
interface Written {
  draft: Draft
  on: Draft
}

const same = (one: unknown, other: unknown) => JSON.stringify(one) === JSON.stringify(other)

const sheetKey = (of: SheetOf) => (of.edit ? `profile:${of.name}` : `profile:new:${of.from?.name ?? ''}:${of.name}`)

export function ProfileSheet({
  of,
  open,
  profiles,
  scan,
  onOpenChange,
  onSaved,
}: {
  of: SheetOf
  open: boolean
  profiles: Profile[]
  scan: ModelScan | null | undefined
  onOpenChange: (open: boolean) => void
  onSaved: (name: string) => void
}) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="w-[min(860px,100%)]">
        <Sheet key={sheetKey(of)} of={of} profiles={profiles} scan={scan} onClose={() => onOpenChange(false)} onSaved={onSaved} />
      </DialogContent>
    </Dialog>
  )
}

function Sheet({ of, profiles, scan, onClose, onSaved }: { of: SheetOf; profiles: Profile[]; scan: ModelScan | null | undefined; onClose: () => void; onSaved: (name: string) => void }) {
  const ask = useAsk()
  // One that changes is taken as it is now: another program may have changed it since the sheet opened, or deleted it.
  const now = of.edit ? profiles.find((p) => p.name === of.name && p.level === of.from?.level) : of.from
  const gone = of.edit && !now
  const from = now ?? of.from
  // What is written stays while the window lives, until it is saved or given up with Cancel.
  const [own, setOwn] = useKept<Written | null>(sheetKey(of), null)
  const first = draftFrom(from, of.name, of.edit ? null : scan)
  const draft = own?.draft ?? first
  const write = (next: Draft) => setOwn({ draft: next, on: own?.on ?? first })
  const set = (part: Partial<Draft>) => write({ ...draft, ...part })
  const moved = of.edit && !gone && !!own && !same(own.on, first)
  const makes = !of.edit || gone // a new one, or one that is made again
  const choices = choicesOf(scan)
  const all = choices.find((choice) => sameModels(oneModel(draft, choice), draft)) // the one model that does everything in it
  const pickOne = (key: string) => {
    const choice = choices.find((c) => c.key === key)
    if (choice) set({ ...oneModel(draft, choice), name: draft.name || freeName(modelName(choice.alias), profiles) })
  }
  const base = of.edit ? from : (profiles.find((p) => p.name === draft.from) ?? null)
  const body = bodyOf(draft, base)
  const mends = of.edit && !!from?.problems?.length // forge cannot use it: what it could not take is left out of the sheet
  const asIs = !makes && !mends && same(body, bodyOf(first, base))
  const taken = of.edit ? [] : profiles.map((p) => p.name)
  const problem = problemOf(draft, taken) ?? (asIs ? 'Nothing is changed yet.' : null)
  const save = () => {
    onClose()
    ask({
      title: makes ? `Create the profile ${draft.name}?` : `Save ${draft.name}?`,
      text: makes ? 'forge checks every model in it, and keeps it with your profiles. Use makes it the default afterwards.' : 'forge checks every model in it. Runs from now on use it so; runs at work keep what they started with.',
      action: makes ? 'Create' : 'Save',
      request: { kind: makes ? 'profile.create' : 'profile.edit', name: draft.name, body },
      closeOnDone: true,
      onDone: () => {
        setOwn(null)
        onSaved(draft.name)
      },
    })
  }
  const models = (label: string, specs: string[], onChange: (next: string[]) => void, one = false) => <ModelsHere label={label} specs={specs} scan={scan} choices={choices} one={one} onChange={onChange} />
  return (
    <>
      <div className="flex flex-col gap-1 px-4 pt-3.5 pb-1">
        <DialogTitle>{of.edit ? `Edit ${of.name}` : 'New profile'}</DialogTitle>
        <DialogDescription>
          Which model does what, by how hard a task is. Two models in one place share its tasks.{mends && ' What forge could not take of this one is left out here: fill it in where it matters, then save.'}
        </DialogDescription>
      </div>
      {gone && (
        <Banner role="status" tone="warn" className="mx-4 mt-2 flex-none" lamp={<Lamp state="hollow-amber" decorative />} title="This profile was deleted elsewhere.">
          Save makes it again, as it is here.
        </Banner>
      )}
      {moved && (
        <Banner
          role="status"
          tone="warn"
          className="mx-4 mt-2 flex-none"
          lamp={<Lamp state="hollow-amber" decorative />}
          title="This profile was changed elsewhere."
          action={
            <Button size="sm" variant="outline" onClick={() => setOwn(null)}>
              Take that
            </Button>
          }
        >
          Save puts what is here in its place.
        </Banner>
      )}
      <div className="flex min-h-0 flex-col gap-5 overflow-auto px-4 py-3.5">
        {!of.edit && (
          <div className="flex flex-wrap items-end gap-4">
            <Named label="Name">
              {(id) => <Input id={id} code size="sm" value={draft.name} placeholder="my-profile" onChange={(e) => set({ name: typedName(e.target) })} className="w-56" autoFocus />}
            </Named>
            <Named label="Start from">
              {(id) => (
                <NativeSelect id={id} size="sm" value={draft.from} onChange={(e) => write(draftFrom(profiles.find((p) => p.name === e.target.value) ?? null, draft.name, scan))}>
                  <NativeSelectOption value="">Nothing</NativeSelectOption>
                  {profiles.map((p) => (
                    <NativeSelectOption key={p.name} value={p.name}>
                      {p.name}
                    </NativeSelectOption>
                  ))}
                </NativeSelect>
              )}
            </Named>
            {choices.length > 0 && (
              <Named label="Or one model for everything">
                {(id) => (
                  <NativeSelect id={id} size="sm" value={all?.key ?? ''} onChange={(e) => pickOne(e.target.value)}>
                    <NativeSelectOption value="">Pick one</NativeSelectOption>
                    {choices
                      .filter((choice) => !choice.older || choice === all)
                      .map((choice) => (
                        <NativeSelectOption key={choice.key} value={choice.key}>
                          {`${choice.alias} on ${choice.harness}`}
                        </NativeSelectOption>
                      ))}
                  </NativeSelect>
                )}
              </Named>
            )}
          </div>
        )}
        <table className="w-full border-collapse text-left">
          <caption className="sr-only">Models by role and difficulty</caption>
          <thead>
            <tr>
              <td className="w-36" />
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
                <RoleName {...role} />
                {TIERS.map((tier) => (
                  <td key={tier} className="w-[27%] py-2 pr-2">
                    {models(`${role.label}, ${tier} tasks`, draft[role.key][tier], (next) => set({ [role.key]: { ...draft[role.key], [tier]: next } }))}
                  </td>
                ))}
              </tr>
            ))}
            {SINGLES.map((role) => (
              <tr key={role.key} className="border-t border-rule align-top">
                <RoleName {...role} />
                <td colSpan={3} className="py-2">
                  {models(role.label, draft[role.key] ? [draft[role.key]] : [], (next) => set({ [role.key]: next[0] ?? '' }), true)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
        {choices.length === 0 && <p className="m-0 text-body text-warn-ink">No model runs on this machine yet, so there is nothing to pick: install a harness first.</p>}
        <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
          <legend className="mb-2 p-0 text-item font-semibold text-ink-strong">When work does not pass</legend>
          <div className="flex flex-wrap gap-x-6 gap-y-3">
            <Pick label="What holds it back" value={draft.blocks} own="P2 and worse" options={BLOCKS} onChange={(blocks) => set({ blocks })} />
            <Pick label="Tried again by itself" value={draft.retries} own="never" options={RETRIES} onChange={(retries) => set({ retries })} />
            <Pick label="A stronger model after" value={draft.stronger} own="3 failed tries" options={STRONGER} onChange={(stronger) => set({ stronger })} />
            <Pick label="A last try with more effort" value={draft.effort} own="no" options={YES_NO} onChange={(effort) => set({ effort })} />
            <Pick label="The reviewer repairs small findings" value={draft.repairs} own="no" options={YES_NO} onChange={(repairs) => set({ repairs })} />
          </div>
        </fieldset>
      </div>
      <DialogFooter>
        <Button size="sm" disabled={!!problem} onClick={save}>
          {of.edit ? 'Save' : 'Create profile'}
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => {
            setOwn(null)
            onClose()
          }}
        >
          Cancel
        </Button>
        <span className={cn('min-w-0 flex-1 px-1.5 text-[12px]', problem ? 'text-muted-foreground' : 'text-ink-2')} aria-live="polite">
          {problem ?? 'The command shows before it runs.'}
        </span>
      </DialogFooter>
    </>
  )
}

function RoleName({ label, hint }: { label: string; hint: string }) {
  return (
    <th scope="row" className="py-2 pr-3 font-normal">
      <span className="block text-[13px] font-semibold text-ink-strong">{label}</span>
      <span className="text-[12px] text-muted-foreground">{hint}</span>
    </th>
  )
}

function Named({ label, children }: { label: string; children: (id: string) => ReactNode }) {
  const id = useId()
  return (
    <div className="flex flex-col gap-1">
      <label htmlFor={id} className="label-small text-muted-foreground">
        {label}
      </label>
      {children(id)}
    </div>
  )
}

const BLOCKS: Record<string, string> = { P0: 'P0 only', P1: 'P1 and worse', P2: 'P2 and worse', P3: 'Every finding', none: 'Every finding' }
const times = (n: number, word: string, words = `${word}s`) => `${n} ${n === 1 ? word : words}`
const RETRIES: Record<string, string> = Object.fromEntries([0, 1, 2, 3, 4, 5].map((n) => [n, n === 0 ? 'Never' : n === 1 ? 'Once' : n === 2 ? 'Twice' : times(n, 'time')]))
const STRONGER: Record<string, string> = Object.fromEntries([1, 2, 3, 4, 5, 0].map((n) => [n, n === 0 ? 'Never' : times(n, 'failed try', 'failed tries')]))
const YES_NO: Record<string, string> = { on: 'Yes', off: 'No' }

// Pick is one rule of a profile. own is what forge does when the profile says nothing.
function Pick({ label, value, own, options, onChange }: { label: string; value: string; own: string; options: Record<string, string>; onChange: (value: string) => void }) {
  const offered = Object.entries(options).filter(([key, text], n, all) => key === value || all.findIndex(([, t]) => t === text) === n)
  return (
    <Named label={label}>
      {(id) => (
        <NativeSelect id={id} size="sm" value={value} onChange={(e) => onChange(e.target.value)}>
          <NativeSelectOption value="">{`As forge comes: ${own}`}</NativeSelectOption>
          {offered.map(([key, text]) => (
            <NativeSelectOption key={key} value={key}>
              {text}
            </NativeSelectOption>
          ))}
          {value && !(value in options) && <NativeSelectOption value={value}>{value}</NativeSelectOption>}
        </NativeSelect>
      )}
    </Named>
  )
}
