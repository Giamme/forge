// Shown is a text as it runs: a letter that does not show, or turns the words around it, stands there by its number, and
// one that only looks like another is underlined. A change is read by it, and what a dialog is about to run.
import { Fragment, type ReactNode } from 'react'
import { partsOf } from '@/lib/hidden'

const asItIs = (words: string): ReactNode => words

// plain draws the words between such letters.
export function Shown({ text, plain = asItIs }: { text: string; plain?: (words: string) => ReactNode }) {
  const parts = partsOf(text)
  if (parts.length === 1 && typeof parts[0] === 'string') return plain(text)
  return parts.map((part, i) =>
    typeof part === 'string' ? (
      <Fragment key={i}>{plain(part)}</Fragment>
    ) : (
      <span
        key={i}
        title={part.about}
        className={
          part.alike
            ? 'text-warn-ink underline decoration-2 underline-offset-2 in-data-glass:text-glass-amber'
            : 'mx-px rounded-small border border-warn-rule px-0.5 text-[11px] text-warn-ink not-italic in-data-glass:border-glass-amber in-data-glass:text-glass-amber'
        }
      >
        {part.name}
      </span>
    ),
  )
}
