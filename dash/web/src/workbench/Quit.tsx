// Quit: the app ends from the app, not only from `forge dash stop` in a shell. The question names the
// terminals that end with it (forge's runs do not: they run outside the app). Closing the desktop
// window leaves the app running, so its terminals live on; the first close says so once, with Quit
// beside it.
import { useEffect, useState } from 'react'
import { Problem } from '@/components/problem'
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { api } from '@/lib/api'
import { inDesktop, windowCommand } from '@/lib/desktop'
import { useTopic } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { CLOSE_NOTICED_KEY, setAsked, terminalWords, useAsked } from '@/lib/quit'
import type { TerminalInfo } from '@/lib/terminals'

export function QuitDialog() {
  const which = useAsked()
  const list = useTopic<{ sessions: TerminalInfo[] }>('terminals')
  const [, setNoticed] = usePref(CLOSE_NOTICED_KEY, false)
  const [quitting, setQuitting] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  useEffect(() => {
    if (which === 'close') setNoticed(true)
  }, [which, setNoticed])
  const running = (list?.sessions ?? []).filter((s) => s.running)
  const desktop = inDesktop()

  const quit = async () => {
    setQuitting(true)
    setFailed(null)
    try {
      await api.post('/app/shutdown', {})
      setAsked(null)
      if (desktop) windowCommand('close')
    } catch (error) {
      setFailed(error instanceof Error ? error.message : String(error))
    } finally {
      setQuitting(false)
    }
  }

  const ends = running.length ? `It ends ${terminalWords(running)} and whatever runs in ${running.length === 1 ? 'it' : 'them'}.` : 'No terminal runs in it now.'
  return (
    <AlertDialog
      open={which !== null}
      onOpenChange={(open) => {
        if (open) return
        setAsked(null)
        setFailed(null)
      }}
    >
      <AlertDialogContent>
        {which === 'close' ? (
          <>
            <AlertDialogBody>
              <AlertDialogTitle>The app keeps running</AlertDialogTitle>
              <AlertDialogDescription>
                {`Closing the window leaves the app running${running.length ? `, and its ${terminalWords(running)} with it` : ''}. `}
                <code className="mono-code">forge dash open</code> brings the window back. Quit stops the app. This is said once.
              </AlertDialogDescription>
            </AlertDialogBody>
            <AlertDialogFooter>
              <Button
                onClick={() => {
                  setAsked(null)
                  windowCommand('close')
                }}
              >
                Close the window
              </Button>
              <Button variant="outline" disabled={quitting} onClick={() => void quit()}>
                Quit the app
              </Button>
            </AlertDialogFooter>
          </>
        ) : (
          <>
            <AlertDialogBody>
              <AlertDialogTitle>Quit the app?</AlertDialogTitle>
              <AlertDialogDescription>
                {`${ends} forge's runs go on: they do not run in the app. `}
                <code className="mono-code">forge dash open</code> starts it again.
              </AlertDialogDescription>
              <Problem text={failed && `It did not quit: ${failed}`} />
            </AlertDialogBody>
            <AlertDialogFooter>
              <Button variant={running.length ? 'destructive' : 'default'} disabled={quitting} onClick={() => void quit()}>
                {running.length ? `Quit and end ${running.length === 1 ? 'it' : 'them'}` : 'Quit'}
              </Button>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}
