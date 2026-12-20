// shadcn's Empty, as Forge's: what a panel says when it has nothing to show. One line that names the
// state, one line of body, one key. No illustration.
import type * as React from 'react'
import { cn } from '@/lib/utils'

function Empty({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="empty" className={cn('flex flex-col items-start gap-2 px-4 py-6', className)} {...props} />
}

function EmptyTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="empty-title" className={cn('text-item text-ink-strong', className)} {...props} />
}

function EmptyDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return <p data-slot="empty-description" className={cn('m-0 text-body text-ink-2', className)} {...props} />
}

function EmptyContent({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="empty-content" className={cn('mt-1 flex flex-wrap gap-1.5', className)} {...props} />
}

export { Empty, EmptyContent, EmptyDescription, EmptyTitle }
