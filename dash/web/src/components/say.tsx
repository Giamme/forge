// What stands in a panel in place of what it shows: a line of quiet words when there is none (Say), what is on its way
// (Reading), which also says what went wrong with it, and a whole page's list that could not be read (Unread).
import { useLayoutEffect, useRef, useState, type ComponentProps, type RefObject } from 'react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { cn } from '@/lib/utils'
import { sentence } from '@/lib/words'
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

// Unread is a list from the internet that could not be read, mostly since nothing answered: what that is, why, and the
// key that tries again, which stays while it does. With no network a person meets this in the middle of their work, so it
// is said in quiet words, and not in the red of what they did wrong. Once the list is there that key is gone: then, the one
// that reads the list again, has the keyboard from there on, unless the person has taken it elsewhere meanwhile.
export function Unread({ title, why, onAgain, then }: { title: string; why: string; onAgain: () => Promise<unknown>; then: RefObject<HTMLButtonElement | null> }) {
  const [busy, setBusy] = useState(false)
  const key = useRef<HTMLButtonElement>(null)
  useLayoutEffect(() => {
    const going = key.current
    const handOn = () => then.current?.focus() // it is drawn as this key goes
    return () => {
      if (going === document.activeElement) queueMicrotask(handOn)
    }
  }, [then])
  const again = async () => {
    if (busy) return
    setBusy(true)
    await onAgain()
    setBusy(false)
  }
  return (
    <Empty>
      <EmptyIcon name="kit:alert" />
      <EmptyTitle>{title}</EmptyTitle>
      <EmptyDescription role="alert" className="wrap-anywhere">
        {sentence(why)}
      </EmptyDescription>
      <EmptyContent>
        <Button ref={key} size="sm" variant="outline" aria-busy={busy || undefined} onClick={() => void again()}>
          {busy ? 'Trying…' : 'Try again'}
        </Button>
      </EmptyContent>
    </Empty>
  )
}
