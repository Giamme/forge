// Said is a sentence with `code` in it, which is set as code: one line that a model wrote, or the app's own words. It begins
// with a capital, and runs the way its own letters do. A longer text, or one with links and lists, is Markdown
// (forge/markdown.tsx).
import { Fragment } from 'react'
import { begun } from '@/lib/words'

export function Said({ text }: { text: string }) {
  return (
    <bdi>
      {begun(text.trim()).split(/(`[^`\n]+`)/).map((part, i) =>
        i % 2 ? (
          <code key={i} className="rounded-small bg-ink/[0.07] box-decoration-clone px-1 py-px font-mono text-[0.92em] wrap-anywhere text-ink">
            {part.slice(1, -1)}
          </code>
        ) : (
          <Fragment key={i}>{part}</Fragment>
        ),
      )}
    </bdi>
  )
}
