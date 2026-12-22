// shadcn's Empty, as Forge's: what a panel says when it has nothing to show. A small icon of what would be
// here, one line that names the state, one line of body, and the keys that change it, in the middle of the
// panel. Compact is for a sidebar or a list's place in a page: the words alone, at the start of the line. In a panel
// too short for all of it (the drawer), the icon goes and the words close up, so that the keys stay in sight.
import type * as React from 'react'
import { Icon, type IconName } from '@/components/icons'
import { cn } from '@/lib/utils'

// It takes the room its panel leaves: flex-1 where the parent is a column, h-full from the caller where not.
function Empty({ className, compact = false, ...props }: React.ComponentProps<'div'> & { compact?: boolean }) {
  return (
    <div
      data-slot="empty"
      data-compact={compact || undefined}
      className={cn(
        'group/empty flex min-w-0 flex-col gap-2',
        compact ? 'items-start gap-1.5 px-3 py-3 text-left' : 'flex-1 items-center justify-center px-6 py-7 text-center [@container_panel_(max-height:260px)]:gap-1 [@container_panel_(max-height:260px)]:py-2',
        className,
      )}
      {...props}
    />
  )
}

function EmptyIcon({ name, className }: { name: IconName; className?: string }) {
  return (
    <span
      aria-hidden="true"
      data-slot="empty-icon"
      className={cn(
        'mb-1 inline-flex size-9 flex-none items-center justify-center rounded-panel border border-rule bg-module-2 text-muted-foreground group-data-compact/empty:hidden [@container_panel_(max-height:260px)]:hidden',
        className,
      )}
    >
      <Icon name={name} size={18} />
    </span>
  )
}

function EmptyTitle({ className, ...props }: React.ComponentProps<'div'>) {
  return <div data-slot="empty-title" className={cn('text-item text-balance text-ink-strong', className)} {...props} />
}

function EmptyDescription({ className, ...props }: React.ComponentProps<'p'>) {
  return <p data-slot="empty-description" className={cn('m-0 max-w-[56ch] text-body text-balance text-ink-2', className)} {...props} />
}

function EmptyContent({ className, ...props }: React.ComponentProps<'div'>) {
  return (
    <div
      data-slot="empty-content"
      className={cn('mt-1.5 flex flex-wrap justify-center gap-1.5 group-data-compact/empty:mt-1 group-data-compact/empty:justify-start', className)}
      {...props}
    />
  )
}

export { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle }
