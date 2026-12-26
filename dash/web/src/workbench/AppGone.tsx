// When the app behind the page is gone: it stopped, or it started again with a new sign-in (each start
// makes a new token, so the old page is refused). The socket alone only says "reconnecting", and the
// page would go on showing what it last knew as if it were live. After a few seconds without the app,
// the page asks the app's health route why (lib/app-gone.ts), and this covers it with one notice that says what happened
// and how to go on; the page behind is dimmed and out of reach. The app's own window starts it again by a key. In a
// browser, or when that does not work, a command does. The notice goes when the app answers again. It also stands while
// the app starts again for another Forge that came, until that one is here (lib/start-again.ts).
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { CommandLine } from '@/components/command-line'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { tellWindow, useDesktop } from '@/lib/desktop'
import type { Gone } from '@/lib/app-gone'
import { upper } from '@/lib/words'

export function AppGone({ gone: away, coming = '' }: { gone: Gone | null; coming?: string }) {
  const why = useDesktop()?.notStarted
  const starts = coming !== '' && !why // a start that failed leaves an app that has stopped
  const gone = coming ? 'stopped' : away
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!gone) return
    const root = document.getElementById('root')
    root?.setAttribute('inert', '')
    box.current?.focus()
    return () => root?.removeAttribute('inert')
  }, [gone])
  if (!gone) return null
  const stopped = gone === 'stopped'
  return createPortal(
    <div data-slot="app-gone" data-scrim className="fixed inset-0 z-[1000] grid place-items-center bg-desk/80 p-6 backdrop-blur-[2px]">
      <div
        ref={box}
        data-slot="app-gone-box"
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="app-gone-title"
        aria-describedby="app-gone-text"
        tabIndex={-1}
        className="flex w-[min(520px,100%)] flex-col gap-2.5 rounded-panel border border-rule-2 bg-module-2 p-5 text-ink-2 shadow-pop outline-none"
      >
        <h2 id="app-gone-title" className="m-0 text-[17px] leading-tight font-semibold text-ink-strong">
          {starts ? `${upper(coming)} starts` : stopped ? 'The app stopped' : 'The app started again'}
        </h2>
        <p id="app-gone-text" aria-live="polite" className="m-0 text-body">
          {starts
            ? 'It is here in a moment.'
            : stopped
              ? 'This window shows what was there when it stopped.'
              : 'This window is from before, and the app no longer takes its sign-in.'}
        </p>
        {!starts && <GoOn stopped={stopped} />}
      </div>
    </div>,
    document.body,
  )
}

// GoOn is how to go on: the key of a window that can start the app, or the command that does.
export function GoOn({ stopped }: { stopped: boolean }) {
  const window = useDesktop()
  const why = window?.notStarted
  const [starting, setStarting] = useState(false)
  // The window takes its last word back as it tries again, so the same word twice is news twice.
  const [heard, setHeard] = useState(why)
  if (heard !== why) {
    setHeard(why)
    if (why) setStarting(false)
  }
  if (window?.canStart && (starting || !why)) {
    return (
      <div className="pt-1">
        <Button disabled={starting} aria-busy={starting || undefined} onClick={() => start(setStarting)}>
          {starting ? (stopped ? 'Starting…' : 'Opening…') : stopped ? 'Start it again' : 'Open it again'}
        </Button>
      </div>
    )
  }
  return (
    <>
      <Problem text={why && `It did not start: ${why}`} />
      <p className="m-0 text-body">
        {window ? 'Run this in a terminal, and the app opens in this window again:' : 'Run this in a terminal for a new link, and close this page:'}
      </p>
      <CommandLine command="forge dash open" />
      {why ? (
        <div className="pt-1">
          <Button variant="outline" onClick={() => start(setStarting)}>
            Try again
          </Button>
        </div>
      ) : (
        stopped && <p className="m-0 mono-meta text-muted-foreground">This notice goes by itself when the app answers again.</p>
      )}
    </>
  )
}

function start(setStarting: (now: boolean) => void) {
  setStarting(true)
  tellWindow('start')
}
