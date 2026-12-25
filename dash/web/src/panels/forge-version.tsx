// Forge itself at the top of About, where every program says which one it is: its version, whether a newer one is out, and the
// keys that bring that one and start it (lib/forge-update.ts).
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { CommandLine } from '@/components/command-line'
import { Mark } from '@/components/forge/mark'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { useDesktop } from '@/lib/desktop'
import { newForge, notesOf, useForgeUpdate, type News } from '@/lib/forge-update'
import { checkHarnesses, type Report } from '@/lib/harnesses'
import { useAppStatus } from '@/lib/live'
import { askStartAgain } from '@/lib/quit'
import { FORGE_UPDATES, settingId } from '@/lib/settings'
import { agoSaid, useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { sentence, upper } from '@/lib/words'
import { Source } from './harness-parts'
import { LIT } from './setting-shown'

export function ForgeVersion() {
  const status = useAppStatus()
  const { report, news, manual, update, skip } = useForgeUpdate()
  const canStart = !!useDesktop()?.canStart
  const now = useNow(60_000)
  const [failed, setFailed] = useState('')
  const row = useRef<HTMLDivElement>(null)
  const known = !!report && !report.checking
  useEffect(() => {
    if (known) handOn(row.current)
  }, [known])
  if (!status) return null
  const check = () => checkHarnesses().then(() => setFailed(''), (error: unknown) => setFailed(error instanceof Error ? error.message : String(error)))
  const notes = notesOf('version' in news ? news.version : status.version)
  return (
    <div
      ref={row}
      data-slot="forge-version"
      data-setting-name={settingId(FORGE_UPDATES)}
      className={cn('flex flex-col gap-2.5 border-b border-rule py-3.5', LIT)}
      onFocus={() => known && handOn(row.current)}
    >
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2.5">
        <Mark size={34} />
        <div className="flex min-w-0 flex-1 basis-[240px] flex-col gap-0.5">
          <span className="text-item text-ink-strong">Forge {status.version}</span>
          <span aria-live="polite" className="text-body text-ink-2">
            {report?.checking ? 'Looking for a newer one…' : said(news, report, now, canStart)}
            {notes && (
              <>
                {' '}
                <Source href={notes}>{'version' in news ? 'What is new' : 'What is in it'}</Source>
              </>
            )}
          </span>
        </div>
        <div className="flex flex-wrap items-center gap-1.5">
          {update && (
            <Button size="sm" variant={news.kind === 'skipped' ? 'outline' : 'default'} onClick={update}>
              Update…
            </Button>
          )}
          {skip && (
            <Button size="sm" variant="outline" title="Not offered again until a newer version is out" onClick={skip}>
              Skip
            </Button>
          )}
          {news.kind === 'next' && canStart && (
            <Button size="sm" onClick={() => void askStartAgain()}>
              Start again…
            </Button>
          )}
          {(news.kind === 'current' || news.kind === 'unsaid') && (
            <Button size="sm" variant="outline" disabled={!report || report.checking} onClick={() => void check()}>
              Check for updates
            </Button>
          )}
        </div>
      </div>
      {manual && (
        <div className="flex flex-col gap-2 text-body text-ink-2">
          <p className="m-0">{sentence(manual.note)}</p>
          {manual.copy && <CommandLine command={manual.copy} />}
        </div>
      )}
      <Problem text={failed && `It could not look: ${failed}`} />
    </div>
  )
}

// handOn gives the keys to what there is to press in the row. Whoever is led here, by the search or the menu bar, has them on the
// row itself, and came for that key.
function handOn(row: HTMLElement | null) {
  if (row && row === document.activeElement) row.querySelector('button')?.focus()
}

// said is what is new, in a sentence.
function said(news: News, report: Report | undefined, now: number, canStart: boolean): ReactNode {
  const self = report?.self
  switch (news.kind) {
    case 'next':
      return `${upper(newForge(self))} is here, and comes ${canStart ? 'once Forge starts again' : 'once you quit the app and open it again'}.`
    case 'ready':
      return `${news.version} is out.`
    case 'apart':
      return `forge is ${news.version}, and this app came with ${self?.app}.`
    case 'skipped':
      return `${news.version} is out. You skipped it.`
    case 'current':
      return `There is no newer one${report?.last_check ? `, as of ${agoSaid(now - report.last_check)}` : ''}.`
    case 'unsaid':
      return news.why ? `It is not known whether a newer one is out: ${sentence(news.why)}` : 'It has not looked for a newer one yet.'
  }
}
