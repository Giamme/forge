// The words of a message as they were written, with the places that they point at (lib/mentions.ts) marked as such.
import { isPlace, mentionsIn } from '@/lib/mentions'

export function MentionText({ text, names = [] }: { text: string; names?: readonly string[] }) {
  const marks = mentionsIn(text).filter(({ path }) => isPlace(path, names))
  if (!marks.length) return text
  return (
    <>
      {marks.map(({ path, from, to }, n) => (
        <span key={from}>
          {text.slice(n ? marks[n - 1].to : 0, from)}
          <span data-slot="place" title={path} className="rounded-[3px] bg-ink/[0.09] px-1 py-px text-[0.94em] break-words text-ink-strong">
            {text.slice(from, to)}
          </span>
        </span>
      ))}
      {text.slice(marks[marks.length - 1].to)}
    </>
  )
}
