// What the steps of the first launch are made of: a heading with a sentence on the step, parts with a heading of their
// own, a sheet of rows, and a row of it.
import { useContext, useEffect, useId, useRef, type ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { SetupMoved } from './setup-moved'

// StepHead is a step's heading. It takes the focus when one goes to the step, so that a screen reader reads the step
// from its start and Tab goes on from there. It takes it back when what had it went away: the key of a harness that is
// installed now. state changes when that may have happened.
export function StepHead({ title, state, children }: { title: string; state?: string; children?: ReactNode }) {
  const moved = useContext(SetupMoved)
  const heading = useRef<HTMLHeadingElement>(null)
  useEffect(() => {
    if (moved) heading.current?.focus({ preventScroll: true })
  }, [moved])
  useEffect(() => {
    if (moved && document.activeElement === document.body) heading.current?.focus({ preventScroll: true })
  }, [moved, state])
  return (
    <div className="flex flex-col gap-2">
      <h1 ref={heading} tabIndex={-1} aria-live="polite" className="m-0 text-[28px] leading-[1.15] font-semibold text-balance text-ink-strong outline-none">
        {title}
      </h1>
      {children && <p className="m-0 max-w-[640px] text-[15px] leading-[1.5] text-ink-2">{children}</p>}
    </div>
  )
}

export function Part({ title, action, children }: { title: string; action?: ReactNode; children: ReactNode }) {
  const id = useId()
  return (
    <section aria-labelledby={id} className="flex flex-col gap-2.5">
      <div className="flex min-h-7 flex-wrap items-center gap-x-4 gap-y-1.5">
        <h2 id={id} className="m-0 min-w-0 flex-1 text-panel text-ink-strong">
          {title}
        </h2>
        {action}
      </div>
      {children}
    </section>
  )
}

// Rows is clipped, not a box that scrolls: the key of a long card in a row stays in sight while the page scrolls.
export function Rows({ label, children }: { label: string; children: ReactNode }) {
  return (
    <ul aria-label={label} className="m-0 flex list-none flex-col overflow-clip rounded-panel border border-rule bg-module p-0">
      {children}
    </ul>
  )
}

// SetupRow is a row of a sheet: what it is on the left with a detail under it, what can be done on the right, and what
// belongs to the row and needs its whole width below.
export function SetupRow({ lamp, name, beside, detail, action, below, on = false, ...props }: { lamp?: ReactNode; name: ReactNode; beside?: ReactNode; detail?: ReactNode; action?: ReactNode; below?: ReactNode; on?: boolean } & { [data: `data-${string}`]: string | undefined }) {
  return (
    <li className={cn('flex flex-col gap-2.5 border-b border-rule px-4 py-3 last:border-b-0', on && 'bg-module-2')} {...props}>
      <div className="flex min-w-0 items-center gap-3">
        {lamp}
        <span className="flex min-w-0 flex-1 flex-col gap-0.5">
          <span className="flex min-w-0 flex-wrap items-baseline gap-x-2">
            <span className="text-item text-ink-strong">{name}</span>
            {beside}
          </span>
          {detail && <span className="text-body text-muted-foreground">{detail}</span>}
        </span>
        {action && <span className="flex flex-none items-center gap-1.5">{action}</span>}
      </div>
      {below}
    </li>
  )
}
