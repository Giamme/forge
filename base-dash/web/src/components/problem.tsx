// Problem is what went wrong, said where it went wrong: red words that a screen reader is told as they come. Most of them
// come from forge, the server or another program, in small letters and without a stop: they are set as a sentence here,
// so that they read like the rest of the page.
import type { ComponentProps } from 'react'
import { cn } from '@/lib/utils'
import { sentence } from '@/lib/words'

interface ProblemProps extends Omit<ComponentProps<'p'>, 'children'> {
  text?: string | false | null
  small?: boolean // beside a field or under a row of small words
}

export function Problem({ text, small, className, ...props }: ProblemProps) {
  if (!text) return null
  return (
    <p role="alert" className={cn('m-0 wrap-anywhere text-alert-ink', small ? 'text-[12px]' : 'text-body', className)} {...props}>
      {sentence(text)}
    </p>
  )
}
