// What stands in a panel in place of what it shows: a line of quiet words when there is none (Say), and what is on its
// way (Reading), which also says what went wrong with it.
import type { ComponentProps } from 'react'
import { Button } from '@/components/ui/button'
import { cn } from '@/lib/utils'
import { Problem } from './problem'

export function Say({ className, ...props }: ComponentProps<'p'>) {
  return <p className={cn('m-0 px-3 py-3 text-body text-muted-foreground', className)} {...props} />
}

interface ReadingProps {
  what: string // "the run", "forge's profiles"
  note?: string // what to know when it takes long
  error?: string | null // why it cannot be read
  failure?: string | null // why the app's own code for it did not come (lib/forge-ui.ts)
  small?: boolean // under a heading of a panel that has more to show
  className?: string
}

export function Reading({ what, note, error, failure, small, className }: ReadingProps) {
  if (failure)
    return (
      <div className={cn('flex flex-col items-start gap-2 px-3 py-3', className)}>
        <Problem text={`A part of the app did not load: ${failure}`} />
        <Button size="sm" variant="outline" onClick={() => window.location.reload()}>
          Load the page again
        </Button>
      </div>
    )
  if (error) return <Problem small={small} text={`forge could not read ${what}: ${error}`} className={cn(!small && 'px-3 py-3', className)} />
  return (
    <p aria-busy="true" className={cn('m-0 text-muted-foreground', small ? 'mono-meta' : 'px-3 py-3 text-body', className)}>
      Reading {what}.{note && ` ${note}`}
    </p>
  )
}
