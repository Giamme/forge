// ScrollPre: text in a box of its own height (a log, a prompt, a command's output). While the text is
// longer than the box, a Tab reaches the box so the arrow keys can scroll it (useScrollFocus), and a
// screen reader names it by its label: a group, for as a region each of a conversation's fifty would be a
// landmark of the page. ScrollBox is the same for anything else that scrolls and may hold nothing to press.
import type { ComponentProps, RefObject } from 'react'
import { useScrollFocus } from '@/lib/scroll-focus'
import { cn } from '@/lib/utils'

export function ScrollPre({
  label,
  boxRef,
  className,
  ...props
}: Omit<ComponentProps<'pre'>, 'ref' | 'aria-label' | 'role'> & { label: string; boxRef?: RefObject<HTMLPreElement | null> }) {
  const ref = useScrollFocus(boxRef)
  return <pre ref={ref} role="group" aria-label={label} className={cn('outline-offset-[-2px]', className)} {...props} />
}

export function ScrollBox({ label, className, ...props }: Omit<ComponentProps<'div'>, 'ref' | 'aria-label' | 'role'> & { label: string }) {
  const ref = useScrollFocus<HTMLDivElement>()
  return <div ref={ref} role="group" aria-label={label} className={cn('outline-offset-[-2px]', className)} {...props} />
}
