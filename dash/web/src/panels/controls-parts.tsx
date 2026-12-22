// What the three controls panels share (E11, board 12): the states a run's controls can be in, the line
// that says whether a scheduler runs the plan, a bank of choices, a field that sets one value, a spec
// as its plate, and the reason a control is off.
import { useState, type FormEvent, type ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { ModelPlate } from '@/components/forge/plate'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { finished, type Checked, type ControlsData } from '@/lib/controls'
import type { Controls, RunDetail } from '@/lib/forge'
import { useKept } from '@/lib/kept'
import { cn } from '@/lib/utils'

export function Note({ children, busy }: { children: ReactNode; busy?: boolean }) {
  return (
    <p className="m-0 px-3 py-3 text-body text-muted-foreground" aria-busy={busy || undefined}>
      {children}
    </p>
  )
}

// ControlsGate draws its children once the run and its controls are read, and says why when they cannot
// be: a solo run has none, and a plan of a kind forge removed cannot change.
export function ControlsGate({ data, children }: { data: ControlsData; children: (controls: Controls, run: RunDetail) => ReactNode }) {
  const run = data.run.value
  if (!run) return <Note busy={data.run.loading}>{data.run.error ? `forge could not read this run: ${data.run.error}.` : 'Reading the run.'}</Note>
  if (run.kind !== 'plan') return <Note>A solo run has no controls: forge changes only a plan while it runs.</Note>
  const controls = data.controls.value
  if (!controls) {
    return (
      <Note busy={data.controls.loading}>
        {data.controls.error ? `forge could not read the controls: ${data.controls.error}.` : 'Reading the controls.'}
      </Note>
    )
  }
  if (controls.removed) return <Note>This plan was made by {controls.removed}, which forge no longer runs: its controls cannot change.</Note>
  return children(controls, run)
}

// LiveLine says whether a scheduler runs the plan, and what it is doing.
export function LiveLine({ controls }: { controls: Controls }) {
  const { live, run } = controls
  const words = !live
    ? finished(controls)
      ? 'finished: every task merged'
      : 'no scheduler runs this plan'
    : run.stopping === 'now'
      ? 'stopping now'
      : run.stopping
        ? 'stopping once its running tasks finish'
        : run.drained
          ? 'drained: running tasks finish, nothing new starts'
          : 'a scheduler runs this plan'
  return (
    <div className="flex min-w-0 items-center gap-2">
      <Lamp state={live ? 'amber' : 'off'} decorative />
      <span className="label-small text-ink">{live ? 'Live' : 'Not running'}</span>
      <span className="min-w-0 truncate mono-meta text-muted-foreground">{words}</span>
    </div>
  )
}

// Why says why a control is off, under it.
export function Why({ children }: { children: ReactNode }) {
  return <p className="m-0 text-[12px] text-muted-foreground">{children}</p>
}

// Section is one block of a panel, with its title.
export function Section({ title, meta, children, className }: { title: string; meta?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section aria-label={title} className={cn('flex flex-col gap-3 border-b border-rule p-3 last:border-b-0', className)}>
      <div className="flex items-baseline gap-2.5">
        <h3 className="m-0 text-[15px] leading-5 font-semibold text-ink-strong">{title}</h3>
        {meta && <span className="mono-meta text-muted-foreground">{meta}</span>}
      </div>
      {children}
    </section>
  )
}

export interface Choice<T extends string> {
  value: T
  text: string
  title?: string
}

// Bank is a row of keys, one pressed: the value forge holds. Pressing another asks for the change; the
// pressed key moves only once forge made it.
export function Bank<T extends string>({
  label,
  choices,
  value,
  disabled,
  onPick,
}: {
  label: string
  choices: Choice<T>[]
  value: T
  disabled?: boolean
  onPick: (value: T) => void
}) {
  return (
    <ToggleGroup
      size="sm"
      aria-label={label}
      value={[value]}
      disabled={disabled}
      onValueChange={(values) => {
        const next = values[0] as T | undefined
        if (next && next !== value) onPick(next)
      }}
    >
      {choices.map((choice) => (
        <ToggleGroupItem key={choice.value} value={choice.value} title={choice.title}>
          {choice.text}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

// Labelled puts a small label over a control.
export function Labelled({ label, htmlFor, children, className }: { label: string; htmlFor?: string; children: ReactNode; className?: string }) {
  return (
    <div className={cn('flex min-w-0 flex-col gap-1', className)}>
      {htmlFor ? <Label htmlFor={htmlFor}>{label}</Label> : <span className="label-small text-muted-foreground">{label}</span>}
      {children}
    </div>
  )
}

// SetField sets one value: the value forge holds shows until it is edited; Set (or Enter) checks the
// edit and hands it on, Escape drops it. The edit stays until forge made the change (done), so a change
// cancelled in the dialog can be sent again.
export function SetField({
  id,
  label,
  value,
  unit,
  placeholder,
  width = 'w-16',
  disabled,
  title,
  check,
  onSet,
  extra,
}: {
  id: string
  label: string
  value: string
  unit?: string
  placeholder?: string
  width?: string
  disabled?: boolean
  title?: string
  check: (text: string) => Checked
  onSet: (value: string, done: () => void) => void
  extra?: ReactNode
}) {
  const [draft, setDraft] = useKept<string | null>(id, null)
  const [error, setError] = useState<string | null>(null)
  const dirty = draft !== null && draft.trim() !== value
  const submit = (event: FormEvent) => {
    event.preventDefault()
    if (draft === null || !dirty) return
    const checked = check(draft)
    if (!checked.ok) {
      setError(checked.error)
      return
    }
    setError(null)
    onSet(checked.value, () => setDraft(null))
  }
  return (
    <form className="flex min-w-0 flex-col gap-1" onSubmit={submit} noValidate title={title}>
      <Label htmlFor={id}>{label}</Label>
      <div className="flex items-center gap-1.5">
        <Input
          id={id}
          size="sm"
          className={cn('font-mono', width)}
          value={draft ?? value}
          placeholder={placeholder}
          disabled={disabled}
          autoComplete="off"
          spellCheck={false}
          aria-invalid={error ? true : undefined}
          onChange={(event) => {
            setDraft(event.target.value)
            setError(null)
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape' && draft !== null) {
              event.stopPropagation()
              setDraft(null)
              setError(null)
            }
          }}
        />
        {unit && <span className="mono-meta text-muted-foreground">{unit}</span>}
        {dirty && !disabled && (
          <Button type="submit" size="sm" variant="outline" aria-label={`Set ${label.toLowerCase()}`}>
            Set
          </Button>
        )}
        {extra}
      </div>
      <FieldError>{error}</FieldError>
    </form>
  )
}

// Spec is a model spec as its plate: the alias, and the effort when it names one.
export function Spec({ spec }: { spec: string }) {
  const [alias, effort] = spec.split(':')
  return <ModelPlate model={alias} effort={effort || undefined} title={spec} />
}

// Specs is a pool of specs, or a dash.
export function Specs({ specs }: { specs: string[] }) {
  if (specs.length === 0) return <span className="text-muted-foreground">—</span>
  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      {specs.map((spec) => (
        <Spec key={spec} spec={spec} />
      ))}
    </span>
  )
}
