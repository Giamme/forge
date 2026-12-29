// Quit: the app ends from the app, not only from `forge dash stop` in a shell. The question names what would end with it
// (forge's runs would not: they run outside the app). Quit in the menu bar of a Mac or in its Dock asks only when there is
// such a thing, as in any program there. The start of the app again, for a Forge that came while it ran, asks the same.
// Closing the desktop window leaves the app running, so its terminals live on; on Linux and Windows the first close says so
// once, with Quit beside it. A Mac's window goes to the Dock, where one sees it.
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
import { useIconPlace } from '@/lib/app-icon'
import { hearWindow, tellWindow, useDesktop, windowCommand } from '@/lib/desktop'
import { newForge } from '@/lib/forge-update'
import { useHarnesses } from '@/lib/harnesses'
import { useJob } from '@/lib/jobs'
import { useTopic } from '@/lib/live'
import { usePanelFaces } from '@/lib/panel-face'
import { usePref } from '@/lib/prefs'
import { CLOSE_NOTICED_KEY, commandsAtWork, endApp, setAsked, terminalWords, useAsked, useBrought, useCommandsAtWork, whatEnds, type Ends } from '@/lib/quit'
import { startAgain } from '@/lib/start-again'
import { busyWith, type TerminalInfo, type TerminalList } from '@/lib/terminals'
import { capital } from '@/lib/transcript'
import { useTyped } from '@/lib/typed'
import { upper } from '@/lib/words'

export function QuitDialog() {
  const which = useAsked()
  const terminals = useTopic<TerminalList>('terminals')
  const running = (terminals?.sessions ?? []).filter((s) => s.running)
  const job = useJob()
  const commands = useCommandsAtWork()
  const unsaved = [...usePanelFaces().values()].filter((face) => face.dirty)
  const forge = newForge(useHarnesses()?.self, useBrought())
  const [, setNoticed] = usePref(CLOSE_NOTICED_KEY, false)
  const [quitting, setQuitting] = useState(false)
  const [failed, setFailed] = useState<string | null>(null)
  useEffect(() => {
    if (which === 'close') setNoticed(true)
  }, [which, setNoticed])

  const end = async (how: 'quit' | 'start-again') => {
    setQuitting(true)
    setFailed(null)
    try {
      await (how === 'quit' ? endApp() : startAgain(forge))
      setAsked(null)
    } catch (error) {
      setFailed(error instanceof Error ? error.message : String(error))
      setAsked(which === 'start-again' ? which : 'quit', commands)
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
    if (which !== 'quit' && !whatEnds(running, now, job, unsaved, terminals?.blind).length) return end('quit')
    setAsked('quit', now)
    tellWindow('front')
  })
  useEffect(() => hearWindow(({ kind }) => void (kind === 'quit' && quitFromTheWindow())), [])

  const ends = whatEnds(running, commands, job, unsaved, terminals?.blind)
  const question = { ends, running, blind: terminals?.blind, ending: quitting, failed, onEnd: (how: 'quit' | 'start-again') => void end(how) }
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
          <CloseQuestion running={running} quitting={quitting} onQuit={() => void end('quit')} />
        ) : which === 'start-again' ? (
          <StartAgainQuestion forge={forge} {...question} />
        ) : (
          <QuitQuestion {...question} />
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}

function CloseQuestion({ running, quitting, onQuit }: { running: TerminalInfo[]; quitting: boolean; onQuit: () => void }) {
  return (
    <>
      <AlertDialogBody>
        <AlertDialogTitle>The app keeps running</AlertDialogTitle>
        <AlertDialogDescription>
          {`Closing the window leaves the app running${running.length ? `, and its ${terminalWords(running)} with it` : ''}. `}
          <ComesBack does="brings the window back" /> Quit stops the app. This is said once.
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
        <Button variant="outline" disabled={quitting} onClick={onQuit}>
          Quit the app
        </Button>
      </AlertDialogFooter>
    </>
  )
}

interface Question {
  ends: Ends[] // with the app
  running: TerminalInfo[]
  blind?: boolean // nobody can tell which of the terminals are at work
  ending: boolean // it was answered with yes
  failed: string | null
  onEnd: (how: 'quit' | 'start-again') => void
}

function QuitQuestion({ ends, running, blind, ending, failed, onEnd }: Question) {
  const goesOn = (
    <>
      Runs go on without the app.
      {/* On a Mac it is in the Dock. */}
      {useDesktop()?.os !== 'darwin' && (
        <>
          {' '}
          <ComesBack does="starts it again" />
        </>
      )}
    </>
  )
  return (
    <>
      <AlertDialogBody>
        <AlertDialogTitle>Quit the app?</AlertDialogTitle>
        <AlertDialogDescription>
          {ends.length ? `What is ${blind && running.length ? 'open' : 'at work'} in it ends with it:` : `Nothing is at work in it${closes(running)}. `}
          {!ends.length && goesOn}
        </AlertDialogDescription>
        {ends.length > 0 && (
          <>
            <EndsList ends={ends} />
            <p className="m-0 text-[13px] text-ink-2">{goesOn}</p>
          </>
        )}
        <Problem text={failed && `It did not quit: ${failed}`} />
      </AlertDialogBody>
      <AlertDialogFooter>
        <Button variant={ends.length ? 'destructive' : 'default'} disabled={ending} onClick={() => onEnd('quit')}>
          {ends.length ? `Quit and end ${them(ends)}` : 'Quit'}
        </Button>
        <AlertDialogCancel>Cancel</AlertDialogCancel>
      </AlertDialogFooter>
    </>
  )
}

// StartAgainQuestion is asked once another Forge has come while this one ran (lib/forge-update.ts). In a browser nothing
// starts the app again but the person.
function StartAgainQuestion({ forge, ends, running, blind, ending, failed, onEnd }: Question & { forge: string }) {
  const canStart = !!useDesktop()?.canStart
  const does = canStart ? 'Start again' : 'Quit'
  const comes = canStart ? 'It comes once Forge starts again' : 'It comes once you quit this one and open it again'
  const goesOn = (
    <>
      Runs go on without the app.
      {!canStart && (
        <>
          {' '}
          <ComesBack does="opens it" />
        </>
      )}
    </>
  )
  return (
    <>
      <AlertDialogBody>
        <AlertDialogTitle>{upper(forge)} is here</AlertDialogTitle>
        <AlertDialogDescription>
          {ends.length ? `${comes}. What is ${blind && running.length ? 'open' : 'at work'} in the app ends with that:` : `${comes}. Nothing is at work in the app${closes(running)}. `}
          {!ends.length && goesOn}
        </AlertDialogDescription>
        {ends.length > 0 && (
          <>
            <EndsList ends={ends} />
            <p className="m-0 text-[13px] text-ink-2">{goesOn}</p>
          </>
        )}
        <Problem text={failed && `The app did not end: ${failed}`} />
      </AlertDialogBody>
      <AlertDialogFooter>
        <Button variant={ends.length ? 'destructive' : 'default'} disabled={ending} onClick={() => onEnd(canStart ? 'start-again' : 'quit')}>
          {ends.length ? `${does} and end ${them(ends)}` : does}
        </Button>
        <AlertDialogCancel>Later</AlertDialogCancel>
      </AlertDialogFooter>
    </>
  )
}

const them = (ends: Ends[]) => (ends.length === 1 ? 'it' : 'them')

// closes says what of the terminals, none of which has anything at work.
function closes(running: TerminalInfo[]) {
  const quiet = running.filter((session) => !busyWith(session)).length
  return quiet ? `, and its ${quiet === 1 ? 'terminal closes' : `${quiet} terminals close`}` : ''
}

// ComesBack is what brings the app or its window back: its icon where this computer has it, else the command. The line keeps
// its place until that is known.
function ComesBack({ does }: { does: string }) {
  const { icon, known } = useIconPlace()
  const command = useTyped('forge dash open')
  return (
    <span className={known ? undefined : 'invisible'}>
      {icon?.there ? `Its icon ${icon.place}` : <code className="mono-code">{command}</code>} {does}.
    </span>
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
