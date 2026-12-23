// When the app behind the page is gone: it stopped, or it started again with a new sign-in (each start
// makes a new token, so the old page is refused). The socket alone only says "reconnecting", and the
// page would go on showing what it last knew as if it were live. After a few seconds without the app,
// this asks the app's health route why, and covers the page with one notice that says what happened
// and what to run; the page behind is dimmed and out of reach. It goes when the app answers again.
import { useEffect, useRef } from 'react'
import { createPortal } from 'react-dom'
import { CommandLine } from '@/components/command-line'
import { inDesktop } from '@/lib/desktop'
import { useAppGone } from '@/lib/app-gone'
import type { SocketState } from '@/lib/socket'

export function AppGone({ connection }: { connection: SocketState }) {
  const gone = useAppGone(connection)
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
          {stopped ? 'The app stopped' : 'The app started again'}
        </h2>
        <div id="app-gone-text" aria-live="polite" className="flex flex-col gap-2.5 text-body">
          <p className="m-0">
            {stopped
              ? 'This window shows what was there before, and nothing in it changes any more.'
              : 'This window shows what was there before, and the app no longer takes its sign-in.'}
          </p>
          <p className="m-0">{inDesktop() ? 'Run this in a terminal, and the app opens in this window again:' : 'Run this in a terminal for a new link, and close this page:'}</p>
        </div>
        <CommandLine command="forge dash open" />
        {stopped && <p className="m-0 mono-meta text-muted-foreground">This notice goes by itself when the app answers again.</p>}
      </div>
    </div>,
    document.body,
  )
}
