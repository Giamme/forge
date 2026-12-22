// What the library and housekeeping panels share (board 14 to 18, 20): a panel's bar, a line that
// says why there is nothing to show, a model as its plate, a bank of counted choices, a panel's foot.
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { ModelPlate } from '@/components/forge/plate'
import { Button } from '@/components/ui/button'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { cn } from '@/lib/utils'
import { copyText } from '@/lib/clipboard'

export function Bar({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex min-h-9 flex-wrap items-center gap-x-3 gap-y-1.5 border-b border-rule px-2.5 py-1.5', className)}>{children}</div>
}

export function Foot({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn('flex min-h-8 flex-none flex-wrap items-center gap-x-3 gap-y-1 border-t border-rule px-3 py-1.5 mono-meta text-muted-foreground', className)}>{children}</div>
}

export function Say({ children, busy, alert }: { children: ReactNode; busy?: boolean; alert?: boolean }) {
  return (
    <p role={alert ? 'alert' : undefined} className={cn('m-0 px-3 py-3 text-body', alert ? 'text-alert-ink' : 'text-muted-foreground')} aria-busy={busy || undefined}>
      {children}
    </p>
  )
}

// Model is a model as forge names it ("opus:xhigh", "sol:high:codex"): its plate.
export function Model({ spec, harness }: { spec: string | null | undefined; harness?: boolean }) {
  if (!spec) return <span className="mono-meta text-muted-foreground">—</span>
  const [model, effort, via] = spec.split(':')
  return (
    <span className="inline-flex items-center gap-1.5">
      <ModelPlate model={model} effort={effort || undefined} />
      {harness && via && <span className="mono-meta text-muted-foreground">{via}</span>}
    </span>
  )
}

// Choices is a bank of choices, each with its count: "Open 3".
export function Choices<T extends string>({
  label,
  value,
  options,
  onChange,
}: {
  label: string
  value: T
  options: { value: T; label: string; count?: number }[]
  onChange: (value: T) => void
}) {
  return (
    <ToggleGroup size="sm" aria-label={label} value={[value]} onValueChange={(next) => next[0] && onChange(next[0] as T)}>
      {options.map((option) => (
        <ToggleGroupItem key={option.value} value={option.value}>
          {option.label}
          {option.count !== undefined && <span className="ml-1 font-mono text-[11px] text-muted-foreground">{option.count}</span>}
        </ToggleGroupItem>
      ))}
    </ToggleGroup>
  )
}

export function Label({ children, htmlFor }: { children: ReactNode; htmlFor?: string }) {
  return (
    <label htmlFor={htmlFor} className="label-small text-muted-foreground">
      {children}
    </label>
  )
}

// Setting is a setting's name beside its control, for a narrow pane: the names line up on the left.
export function Setting({ label, htmlFor, children }: { label: string; htmlFor: string; children: ReactNode }) {
  return (
    <div className="grid grid-cols-[88px_minmax(0,1fr)] items-center gap-x-3">
      <label htmlFor={htmlFor} className="text-[13px] leading-4 text-ink-2">
        {label}
      </label>
      <div className="flex min-w-0 items-center gap-2">{children}</div>
    </div>
  )
}

// Copy is a small key that copies a command: its name says what the command does ("Copy prune"), the
// command itself is its accessible name and its tip.
export function Copy({ command, children = 'Copy command', title }: { command: string; children?: ReactNode; title?: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<number | undefined>(undefined)
  useEffect(() => () => window.clearTimeout(timer.current), [])
  const copy = async () => {
    try {
      await copyText(command)
    } catch {
      return // no clipboard here (not a secure context, or refused)
    }
    setCopied(true)
    window.clearTimeout(timer.current)
    timer.current = window.setTimeout(() => setCopied(false), 1600)
  }
  return (
    <Button variant="ghost" size="sm" onClick={copy} aria-label={`Copy: ${command}`} title={title ? `${title}: ${command}` : command}>
      {copied ? 'Copied' : children}
    </Button>
  )
}
