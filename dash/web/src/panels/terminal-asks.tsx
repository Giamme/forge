// The dialog for what the app asks about a terminal (lib/terminal-asks.ts): end it, or name it.
import { useState, type FormEvent } from 'react'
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
import { Input } from '@/components/ui/input'
import { PopupHome } from '@/components/ui/popup-home'
import { answered, endTerminal, nameTerminal, useTerminalAsk, type TerminalAsk } from '@/lib/terminal-asks'
import { namesOf } from '@/lib/terminal-names'
import { busyWith, type TerminalInfo } from '@/lib/terminals'

export function TerminalAsks() {
  const now = useTerminalAsk()
  // What was asked last stays drawn while the dialog closes.
  const [last, setLast] = useState<TerminalAsk | null>(null)
  if (now && now !== last) setLast(now)
  return (
    <PopupHome value={last?.home}>
      <AlertDialog open={now !== null} onOpenChange={(open) => !open && answered()}>
        <AlertDialogContent>
          {last?.about === 'end' && (
            <EndTerminal
              session={last.session}
              onEnd={() => {
                answered()
                endTerminal(last.session)
                last.then?.()
              }}
            />
          )}
          {last?.about === 'name' && <NameTerminal key={last.session.id} session={last.session} />}
        </AlertDialogContent>
      </AlertDialog>
    </PopupHome>
  )
}

function EndTerminal({ session, onEnd }: { session: TerminalInfo; onEnd(): void }) {
  const { name, folder } = namesOf(session)
  const what = busyWith(session) ?? name
  return (
    <>
      <AlertDialogBody>
        <AlertDialogTitle>End {name}?</AlertDialogTitle>
        <AlertDialogDescription>
          {what} is {session.turn === 'work' ? 'at work' : 'open'} in {folder}. It stops, with everything it started.
        </AlertDialogDescription>
      </AlertDialogBody>
      <AlertDialogFooter>
        <span className="flex-1" />
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <Button variant="destructive" onClick={onEnd}>
          End it
        </Button>
      </AlertDialogFooter>
    </>
  )
}

const LONGEST = 80 // characters of a name (term.ErrName)

function NameTerminal({ session }: { session: TerminalInfo }) {
  const { name: now } = namesOf(session)
  const [name, setName] = useState(now)
  const submit = (event: FormEvent) => {
    event.preventDefault()
    answered()
    if (name.trim() !== now) nameTerminal(session, name.trim())
  }
  return (
    <form onSubmit={submit} className="contents">
      <AlertDialogBody>
        <AlertDialogTitle>Rename {now}</AlertDialogTitle>
        <AlertDialogDescription>{session.name ? 'Leave it empty, and it goes by what runs in it again.' : 'The name stays, whatever runs in the terminal.'}</AlertDialogDescription>
        <label className="label-small text-muted-foreground" htmlFor="terminal-name">
          Name
        </label>
        <Input id="terminal-name" value={name} maxLength={LONGEST} onFocus={(event) => event.target.select()} onChange={(event) => setName(event.target.value)} />
      </AlertDialogBody>
      <AlertDialogFooter>
        <span className="flex-1" />
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <Button type="submit">Rename</Button>
      </AlertDialogFooter>
    </form>
  )
}
