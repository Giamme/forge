// What the panels that change a run share (E11, board 12): the states a run's controls can be in, a bank of
// choices, a field that sets one value, a spec as its plate, and the reason a control is off.
import { useId, useState, type FormEvent, type ReactNode } from 'react'
import { ModelPlate } from '@/components/forge/plate'
import { Button } from '@/components/ui/button'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import type { Checked, ControlsData } from '@/lib/controls'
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

// Why says why a control is off, under it.
export function Why({ children }: { children: ReactNode }) {
  return <p className="m-0 text-[12px] text-muted-foreground">{children}</p>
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

interface SetProps {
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
}

// SetField sets one value, under its label.
export function SetField(props: SetProps) {
  return (
    <div className="flex min-w-0 flex-col gap-1">
      <Label htmlFor={props.id}>{props.label}</Label>
      <SetValue {...props} />
    </div>
  )
}

// SetValue is the field that sets one value: the value forge holds shows until it is edited; Set (or Enter) checks the
// edit and hands it on, Escape drops it. The edit stays until forge made the change (done), so a change cancelled in
// the dialog can be sent again. label names its key; the words beside the field are the caller's.
export function SetValue({ id, label, value, unit, placeholder, width = 'w-16', disabled, title, check, onSet, extra }: SetProps) {
  const [draft, setDraft] = useKept<string | null>(id, null)
  const [error, setError] = useState<string | null>(null)
  const wrong = useId()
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
          aria-describedby={error ? wrong : undefined}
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
      <FieldError id={wrong}>{error}</FieldError>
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
