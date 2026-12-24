// Quit: the app ends from the app, not only from `forge dash stop` in a shell. The question names what would end with it
// (forge's runs would not: they run outside the app). Quit in the menu bar of a Mac or in its Dock asks only when there is
// such a thing, as in any program there. Closing the desktop window leaves the app running, so its terminals live on; on
// Linux and Windows the first close says so once, with Quit beside it. A Mac's window goes to the Dock, where one sees it.
import { useEffect, useEffectEvent, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Shown } from '@/components/forge/shown'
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
import { hearWindow, tellWindow, useDesktop, windowCommand } from '@/lib/desktop'
import { useJob } from '@/lib/jobs'
import { useTopic } from '@/lib/live'
import { usePanelFaces } from '@/lib/panel-face'
import { usePref } from '@/lib/prefs'
import { CLOSE_NOTICED_KEY, commandsAtWork, endApp, setAsked, terminalWords, useAsked, useCommandsAtWork, whatEnds, type Ends } from '@/lib/quit'
import { busyWith, type TerminalInfo, type TerminalList } from '@/lib/terminals'
import { capital } from '@/lib/transcript'

export function QuitDialog() {
  const which = useAsked()
  const terminals = useTopic<TerminalList>('terminals')
  const running = (terminals?.sessions ?? []).filter((s) => s.running)
  const job = useJob()
  const commands = useCommandsAtWork()
  const unsaved = [...usePanelFaces().values()].filter((face) => face.dirty)
  const mac = useDesktop()?.os === 'darwin'
  const [, setNoticed] = usePref(CLOSE_NOTICED_KEY, false)
  const [quitting, setQuitting] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  useEffect(() => {
    if (which === 'close') setNoticed(true)
  }, [which, setNoticed])

  const quit = async () => {
    setQuitting(true)
    setFailed(null)
    try {
      await endApp()
      setAsked(null)
    } catch (error) {
      setFailed(error instanceof Error ? error.message : String(error))
      setAsked('quit')
      tellWindow('front')
    } finally {
      setQuitting(false)
    }
  }

  // The window asks before a Mac's program ends, and waits for a word at once.
  const quitFromTheWindow = useEffectEvent(async () => {
    tellWindow('took')
    if (quitting) return
    const now = await commandsAtWork()
    if (which !== 'quit' && !whatEnds(running, now, job, unsaved, terminals?.blind).length) return quit()
    setAsked('quit', now)
    tellWindow('front')
  })
  useEffect(() => hearWindow(({ kind }) => void (kind === 'quit' && quitFromTheWindow())), [])

  const ends = whatEnds(running, commands, job, unsaved, terminals?.blind)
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
                {ends.length ? `What is ${terminals?.blind && running.length ? 'open' : 'at work'} in it ends with it:` : `Nothing is at work in it${closes(running)}. `}
                {!ends.length && <GoesOn mac={mac} />}
              </AlertDialogDescription>
              {ends.length > 0 && (
                <>
                  <EndsList ends={ends} />
                  <p className="m-0 text-[13px] text-ink-2">
                    <GoesOn mac={mac} />
                  </p>
                </>
              )}
              <Problem text={failed && `It did not quit: ${failed}`} />
            </AlertDialogBody>
            <AlertDialogFooter>
              <Button variant={ends.length ? 'destructive' : 'default'} disabled={quitting} onClick={() => void quit()}>
                {ends.length ? `Quit and end ${ends.length === 1 ? 'it' : 'them'}` : 'Quit'}
              </Button>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}

// closes says what of the terminals, none of which has anything at work.
function closes(running: TerminalInfo[]) {
  const quiet = running.filter((session) => !busyWith(session)).length
  return quiet ? `, and its ${quiet === 1 ? 'terminal closes' : `${quiet} terminals close`}` : ''
}

// GoesOn is what does not end, and how the app comes back. On a Mac it is in the Dock.
function GoesOn({ mac }: { mac: boolean }) {
  return (
    <>
      Runs go on without the app.
      {!mac && (
        <>
          {' '}
          <code className="mono-code">forge dash open</code> starts it again.
        </>
      )}
    </>
  )
}

const MOST = 6 // rows

function EndsList({ ends }: { ends: Ends[] }) {
  const shown = ends.length > MOST ? ends.slice(0, MOST - 1) : ends
  return (
    <ul className="m-0 flex list-none flex-col rounded-md border border-rule bg-field p-0">
      {shown.map(({ id, name, about, code, lamp, word }) => (
        <li key={id} className="flex min-h-row items-center gap-2 border-b border-rule px-3 text-body last:border-b-0">
          <Lamp state={lamp} decorative />
          <span title={name} className={code ? 'min-w-0 truncate mono-code text-ink-strong' : 'max-w-[60%] flex-none truncate text-ink-strong'}>
            <Shown text={name} />
          </span>
          {about && (
            <span title={about} className="min-w-0 truncate text-muted-foreground">
              <Shown text={about} />
            </span>
          )}
          <span className="ml-auto flex-none mono-meta text-muted-foreground">{capital(word)}</span>
        </li>
      ))}
      {shown.length < ends.length && <li className="flex min-h-row items-center px-3 text-body text-muted-foreground">And {ends.length - shown.length} more</li>}
    </ul>
  )
}
