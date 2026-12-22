// What Home's feed is made of: a block with its heading, and a link that goes to an address of the app.
import type { MouseEvent, ReactNode } from 'react'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'

// Section is one block of the feed, with its heading, a count and a key on the right.
export function Section({ title, count, action, className, children }: { title: string; count?: number; action?: ReactNode; className?: string; children: ReactNode }) {
  return (
    <section aria-label={title} className={cn('@container/section flex-none overflow-hidden rounded-panel border border-rule bg-module', className)}>
      <header className="flex min-h-10 flex-wrap items-center gap-x-2 gap-y-1 border-b border-rule bg-panel-head py-1 pr-2 pl-3">
        <h2 className="m-0 text-[13px] font-semibold text-ink-strong">{title}</h2>
        {count !== undefined && <span className="font-mono text-[12px] text-muted-foreground">{count}</span>}
        <span className="flex-1" />
        {action}
      </header>
      {children}
    </section>
  )
}

// More is the quiet link at the right of a block's heading: where all of it is.
export function More({ href, children }: { href: string; children: ReactNode }) {
  return (
    <AddressLink href={href} className="px-1 text-[12px] text-ink-2">
      {children}
    </AddressLink>
  )
}

// AddressLink is a link to an address of the app: a plain click goes there, a modified one is the
// browser's (a new tab).
export function AddressLink({ href, onOpen, className, children, ...props }: { href: string; onOpen?: () => void; className?: string; children: ReactNode; title?: string; 'data-opens'?: boolean }) {
  const store = useCommands()
  const click = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
    event.preventDefault()
    if (onOpen) onOpen()
    else store.go(href)
  }
  return (
    <a href={href} onClick={click} className={cn('no-underline hover:text-ink-strong hover:underline', className)} {...props}>
      {children}
    </a>
  )
}

// TextLink is a link inside a sentence, so it is underlined at all times.
export function TextLink({ href, children }: { href: string; children: ReactNode }) {
  return (
    <AddressLink href={href} className="text-ink-2 underline decoration-rule-2 underline-offset-2">
      {children}
    </AddressLink>
  )
}

// ROW is a link that is a whole row of a list.
export const ROW = 'rounded-small text-ink hover:bg-key-hover hover:no-underline'
