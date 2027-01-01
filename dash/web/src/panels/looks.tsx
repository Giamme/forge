// How a task's pages look, or a run's: the pictures that forge took of them (lib/looks.ts), small, each page as it looks
// now. A press on one shows it whole, with its other looks (look-viewer.tsx). Under them is what stands out.
import { useMemo, useState } from 'react'
import { Icon } from '@/components/icons'
import { Reading, Say } from '@/components/say'
import { Button } from '@/components/ui/button'
import { usePicture } from '@/lib/app-picture'
import type { RunDetail, Unseen } from '@/lib/forge'
import { useRun } from '@/lib/live'
import { notesOf, pictured, type Screen } from '@/lib/looks'
import { showRunLooks, useAskedLooks, useRunLooks } from '@/lib/run-looks'
import { cn } from '@/lib/utils'
import { counted } from '@/lib/words'
import { LookNotes } from './look-notes'
import { GONE, LookViewer } from './look-viewer'
import { NobodyLooked } from './nobody-looked'

const MOST = 6 // pages shown at once

const LIST = 'm-0 grid list-none grid-cols-[repeat(auto-fill,minmax(128px,1fr))] gap-x-2 gap-y-2.5 p-0'
const TILE = 'flex w-full min-w-0 flex-col gap-1 border-0 bg-transparent p-0 text-left'
const PAGE = 'flex aspect-[16/10] w-full justify-center overflow-hidden rounded-small border border-rule bg-field'

export function LookTiles({ screens }: { screens: readonly Screen[] }) {
  const [all, setAll] = useState(false)
  const [at, setAt] = useState<string | null>(null)
  const notes = useMemo(() => notesOf(screens), [screens])
  const several = screens.some(({ repo }) => repo !== screens[0].repo)
  const shown = all ? screens : screens.slice(0, MOST)
  return (
    <>
      <ul aria-label="The pages" className={LIST}>
        {shown.map((screen) => (
          <li key={screen.id} className="min-w-0">
            <Tile screen={screen} whose={several} news={notes.filter((note) => !note.before && note.screens.includes(screen)).length} onOpen={() => setAt(screen.id)} />
          </li>
        ))}
      </ul>
      {screens.length > MOST && (
        <Button size="sm" variant="ghost" className="-ml-2 self-start" aria-expanded={all} onClick={() => setAll(!all)}>
          {all ? 'Show fewer' : `Show all ${screens.length}`}
        </Button>
      )}
      <LookNotes notes={notes} onOpen={({ id }) => setAt(id)} />
      <LookViewer screens={screens} at={at} onAt={setAt} />
    </>
  )
}

interface LookedProps {
  folder: string | null // the project's
  screens: readonly Screen[]
  unseen: Unseen | null
  tasks?: readonly string[] // whose pages they are, where they are not one task's
  about: readonly string[]
}

// Looked is what there is of the pages that a review looked at: their pictures, or why there are none, and what else there
// is to say of them.
export function Looked({ folder, screens, unseen, tasks, about }: LookedProps) {
  return (
    <>
      {screens.length > 0 && <LookTiles screens={screens} />}
      {unseen && <NobodyLooked folder={folder} tasks={tasks} reason={unseen.reason} />}
      {about.map((one) => (
        <p key={one} className="m-0 text-body text-muted-foreground">
          {one}
        </p>
      ))}
    </>
  )
}

// Tile is a page small: the top of it, as wide as the tile. A phone's stands upright in it. news is how many things stand
// out on it that did not before. The words on it are its name, so that a person can call it by what they see. whose: there
// are pages of another repository beside it, so it says which one has it.
function Tile({ screen, whose, news, onOpen }: { screen: Screen; whose: boolean; news: number; onOpen: () => void }) {
  const look = screen.looks[screen.looks.length - 1]
  const { url, lost } = usePicture(look.address)
  const under = [whose && screen.repo, look.state].filter(Boolean).join(' · ')
  return (
    <button
      type="button"
      onClick={onOpen}
      title={[screen.name, screen.repo, screen.route, screen.width, look.state].filter(Boolean).join(' · ')}
      className={cn('group relative cursor-pointer rounded-small', TILE)}
    >
      <span className={cn('relative group-hover:border-rule-2', PAGE)}>
        {news > 0 && (
          <span data-slot="tile-news" className="absolute top-1 right-1 flex rounded-small border border-rule bg-module p-[3px] text-warn-ink">
            <Icon name="kit:alert" size={12} />
          </span>
        )}
        {url && <img src={url} alt="" className={cn('object-cover object-top', screen.narrow ? 'mt-1.5 h-full w-[34%] rounded-t-small border border-b-0 border-rule' : 'size-full')} />}
        {lost && <span className="self-center px-2 text-center mono-meta text-muted-foreground">The picture is not there</span>}
      </span>{' '}
      <span className="flex min-w-0 items-baseline justify-between gap-1.5">
        <span className="min-w-0 truncate text-body text-ink">{screen.name}</span>{' '}
        {screen.wide !== null && (
          <span className="flex-none mono-meta text-muted-foreground">
            {screen.wide} <span className="sr-only">wide</span>
          </span>
        )}
      </span>{' '}
      {under && <span className="truncate mono-meta text-muted-foreground">{under}</span>}{' '}
      {news > 0 && <span className="sr-only">{`${counted(news, 'thing')} ${news === 1 ? 'stands' : 'stand'} out`}</span>}
    </button>
  )
}

// RunLookTiles are the pages of a whole run. While they are read they have their room.
export function RunLookTiles({ run }: { run: RunDetail }) {
  const { screens, reading, error } = useRunLooks(run)
  if (screens.length && !reading) return <LookTiles screens={screens} />
  if (error) return <Reading what="the pictures" error={error} className="p-0" />
  if (!reading) return <Say className="p-0">{GONE}</Say>
  const pages = Math.max(...pictured(run).map(({ screens }) => screens.images))
  return (
    <ul aria-hidden="true" className={LIST}>
      {Array.from({ length: Math.min(pages, MOST) }, (_, i) => (
        <li key={i} className={TILE}>
          <span className={PAGE} />
          <span className="text-body">&nbsp;</span>
        </li>
      ))}
    </ul>
  )
}

// RunLooksViewer is the viewer that the key at a run's finish line opens, over whatever is there. The app has it once.
export function RunLooksViewer() {
  const asked = useAskedLooks()
  const [shown, setShown] = useState<{ run: string | null; at: string | null }>({ run: asked, at: null }) // it stays as the viewer fades
  if (asked && asked !== shown.run) setShown({ run: asked, at: null })
  const run = useRun(shown.run)
  const { screens, reading, error } = useRunLooks(run.value)
  return (
    <LookViewer
      screens={screens}
      at={asked && (shown.at ?? screens[0]?.id ?? '')}
      onAt={(at) => (at === null ? showRunLooks(null) : setShown({ ...shown, at }))}
      reading={run.loading || (reading && !screens.length)}
      error={run.error ?? (screens.length ? undefined : error)}
      onClosed={() => setShown({ run: null, at: null })}
    />
  )
}
