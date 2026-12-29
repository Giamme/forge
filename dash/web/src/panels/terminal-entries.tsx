// What one can do with a terminal wherever it is listed, as entries of a menu: name it, and end it.
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { askEnd, askName } from '@/lib/terminal-asks'
import { busyWith, type TerminalInfo } from '@/lib/terminals'

// from is where the menu was opened, for the window that a dialog comes in; onEnded is called once it was ended.
export function TerminalEntries({ session, from, onEnded }: { session: TerminalInfo; from?: () => Element | null | undefined; onEnded?: () => void }) {
  return (
    <>
      <DropdownMenuItem onClick={() => askName(session, from?.())}>Rename…</DropdownMenuItem>
      <DropdownMenuItem onClick={() => askEnd(session, onEnded, from?.())}>
        {!session.running ? 'Take it off the list' : busyWith(session) ? 'End the terminal…' : 'End the terminal'}
      </DropdownMenuItem>
    </>
  )
}
