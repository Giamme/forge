// WordKey is a key that stands as words in a line of text: a task's name that shows only its changes, "Its session".
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'

export function WordKey({ className, ...props }: ComponentProps<'button'>) {
  return (
    <button
      type="button"
      className={cn('cursor-pointer border-0 bg-transparent p-0 text-ink-2 underline decoration-rule-2 underline-offset-2 hover:text-ink-strong hover:decoration-current', className)}
      {...props}
    />
  )
}
