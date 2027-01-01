// What stands out on the pages that forge took pictures of (lib/looks.ts), in its own sentences: under the pages, where a
// press on one shows the page it is about, and beside a picture that is shown whole.
import { useState } from 'react'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { whereOf, type Look, type Note, type Screen } from '@/lib/looks'
import { useScrollFocus } from '@/lib/scroll-focus'
import { cn } from '@/lib/utils'

const MOST = 3 // shown at once under the pages

const LIST = 'm-0 flex list-none flex-col p-0'

// LookNotes are first of all what did not stand out before the change. The rest is there for one press.
export function LookNotes({ notes, onOpen }: { notes: readonly Note[]; onOpen: (screen: Screen) => void }) {
  const [all, setAll] = useState(false)
  if (!notes.length) return null
  const news = notes.filter(({ before }) => !before)
  const shown = all ? notes : news.slice(0, MOST)
  return (
    <div className="flex flex-col gap-1">
      {shown.length > 0 && (
        <ul aria-label="What stands out" className={cn(LIST, '-mx-1.5 gap-0.5')}>
          {shown.map((note) => (
            <li key={note.text}>
              <button
                type="button"
                onClick={() => onOpen(note.screens[0])}
                className="flex w-full cursor-pointer items-start gap-2 rounded-small border-0 bg-transparent px-1.5 py-1 text-left hover:bg-module-2"
              >
                <Mark before={note.before} />
                <span className="min-w-0 flex-1">
                  <span className={cn('block text-body wrap-anywhere', note.before ? 'text-ink-2' : 'text-ink')}>{note.text}</span>
                  <span className="block mono-meta text-muted-foreground">
                    {whereOf(note.screens)}
                    {note.before && ' · as before the change'}
                  </span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
      {notes.length > Math.min(news.length, MOST) && (
        <Button size="sm" variant="ghost" className="-ml-2 self-start" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show less of what stands out' : news.length > MOST ? `Show all ${notes.length} that stand out` : `Show ${notes.length - news.length} that stood out before`}
        </Button>
      )}
    </div>
  )
}

const Mark = ({ before }: { before: boolean }) => <Icon name="kit:alert" size={14} className={cn('mt-[3px] flex-none', before ? 'text-muted-foreground' : 'text-warn-ink')} />

// PictureNotes are those of the picture that is shown. old is what stood out on the pages before the change.
export function PictureNotes({ look, old, className }: { look: Look; old: ReadonlySet<string>; className?: string }) {
  const scroll = useScrollFocus<HTMLElement>()
  return (
    <section ref={scroll} aria-label="What stands out" className={cn('flex flex-col gap-2 overflow-auto px-4 py-3', className)}>
      <h3 className="m-0 text-row text-ink">What stands out</h3>
      {look.notes.length ? (
        <ul className={cn('gap-2', LIST)}>
          {look.notes.map((text) => {
            const before = look.of !== 'before' && old.has(text)
            return (
              <li key={text} className="flex items-start gap-2 text-body">
                <Mark before={before || look.of === 'before'} />
                <span className="min-w-0 flex-1">
                  <span className={cn('wrap-anywhere', before ? 'text-ink-2' : 'text-ink')}>{text}</span>
                  {before && <span className="block mono-meta text-muted-foreground">As before the change</span>}
                </span>
              </li>
            )
          })}
        </ul>
      ) : (
        <p className="m-0 text-body text-muted-foreground">Nothing was noted on this picture.</p>
      )}
    </section>
  )
}
