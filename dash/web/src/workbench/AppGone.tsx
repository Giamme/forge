// When the app behind the page is gone: it stopped, or it started again with a new sign-in (each start
// makes a new token, so the old page is refused). The socket alone only says "reconnecting", and the
// page would go on showing what it last knew as if it were live. After a few seconds without the app,
// this asks the app's health route why, and covers the page with one notice that says what happened
// and what to run; the page behind is dimmed and out of reach. It goes when the app answers again.
import { useEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { Button } from '@/components/ui/button'
import { copyText } from '@/lib/clipboard'
import { inDesktop } from '@/lib/desktop'
import { useAppGone } from '@/lib/app-gone'
import type { SocketState } from '@/lib/socket'

const COMMAND = 'forge dash open'

export function AppGone({ connection }: { connection: SocketState }) {
  const gone = useAppGone(connection)
  const [copied, setCopied] = useState(false)
  const box = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!gone) return
    const root = document.getElementById('root')
    root?.setAttribute('inert', '')
    box.current?.focus()
    return () => root?.removeAttribute('inert')
  }, [gone])
  if (!gone) return null
  const desktop = inDesktop()
  const title = gone === 'stopped' ? 'The app stopped' : 'The app started again'
  const text =
    gone === 'stopped'
      ? 'What this window shows is from before it stopped, and nothing here changes any more.'
      : "It started again with a new sign-in, so this page's is refused: what it shows is from before."
  const next = desktop ? `Run ${COMMAND}: this window opens the app again.` : `Run ${COMMAND} for a new link, and close this page.`
  return createPortal(
    <div data-slot="app-gone" className="fixed inset-0 z-[1000] grid place-items-center bg-desk/80 p-6 backdrop-blur-[2px]">
      <div
        ref={box}
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="app-gone-title"
        aria-describedby="app-gone-text"
        tabIndex={-1}
        className="flex w-[min(460px,100%)] flex-col gap-3 rounded-large border border-rule-2 bg-module p-5 shadow-lg outline-none"
      >
        <h2 id="app-gone-title" className="m-0 text-[17px] font-semibold text-ink-strong">
          {title}
        </h2>
        <p id="app-gone-text" className="m-0 text-body text-ink-2">
          {text} {next}
        </p>
        <div className="flex items-center gap-2">
          <code className="flex-1 rounded-small border border-rule bg-module-2 px-2 py-1 font-mono text-[13px] text-ink">{COMMAND}</code>
          <Button
            size="sm"
            variant="outline"
            onClick={() =>
              void copyText(COMMAND).then(
                () => setCopied(true),
                () => undefined,
              )
            }
          >
            {copied ? 'Copied' : 'Copy'}
          </Button>
        </div>
        <p className="m-0 mono-meta text-muted-foreground" aria-live="polite">
          {gone === 'stopped' ? 'This notice goes by itself when the app answers again.' : 'The page asks again every few seconds.'}
        </p>
      </div>
    </div>,
    document.body,
  )
}
