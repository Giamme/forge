// Fold is a part of a panel that is closed until somebody asks for it: its title in one line, what it holds under it.
// Which ones are open is kept by name while the page lives, so the next thing shown has the same ones open.
import type { ReactNode } from 'react'
import { useKept } from '@/lib/kept'
import { cn } from '@/lib/utils'

export function Fold({ name, title, meta, first = false, children, className }: { name: string; title: string; meta?: ReactNode; first?: boolean; children: ReactNode; className?: string }) {
  const [open, setOpen] = useKept(`fold:${name}`, first)
  return (
    <details open={open} onToggle={(event) => setOpen(event.currentTarget.open)} className={cn('min-w-0', className)}>
      <summary className="-mx-1 flex min-h-7 items-center rounded-small px-1 text-row text-ink select-none hover:text-ink-strong">
        <span className="min-w-0 flex-1 truncate">{title}</span>
        {meta && <span className="flex-none mono-meta text-muted-foreground">{meta}</span>}
      </summary>
      {open && <div className="pt-1.5 pb-1 pl-[18px]">{children}</div>}
    </details>
  )
}
