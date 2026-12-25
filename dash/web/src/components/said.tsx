// Said is one line that a model wrote, as a sentence: it begins with a capital, and its `code` is set as code. It runs
// the way its own letters do. A longer text, or one with links and lists, is Markdown (forge/markdown.tsx).
import { Fragment } from 'react'

export function Said({ text }: { text: string }) {
  // A name of code at the start keeps its small letter.
  const line = text.trim()
  const whole = /^[a-z][a-z'’]*(\s|,|$)/.test(line) ? line.charAt(0).toUpperCase() + line.slice(1) : line
  return (
    <bdi>
      {whole.split(/(`[^`\n]+`)/).map((part, i) =>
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
