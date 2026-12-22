// The window's buttons at the header's end, in the app's desktop window where the system draws none:
// Linux and Windows (macOS keeps its own, inset in the header). The header is the window's title bar
// (lib/desktop.ts); the buttons sit at its top right whatever it wraps to, and the header leaves them
// their room (index.css).
import type { ReactNode } from 'react'
import { Tip } from '@/components/tooltip-button'
import { useDesktop, windowCommand, type WindowCommand } from '@/lib/desktop'
import { useCloseWindow } from '@/lib/quit'
import { cn } from '@/lib/utils'

// The glyphs of a title bar's buttons, on a 10px grid.
const GLYPHS: Record<'minimise' | 'maximise' | 'restore' | 'close', ReactNode> = {
  minimise: <path d="M0 5.5h10" />,
  maximise: <rect x="0.5" y="0.5" width="9" height="9" />,
  restore: (
    <>
      <rect x="0.5" y="2.5" width="7" height="7" />
      <path d="M2.5 2.5v-2h7v7h-2" />
    </>
  ),
  close: <path d="M0.5 0.5l9 9M9.5 0.5l-9 9" />,
}

export function WindowControls() {
  const desktop = useDesktop()
  if (!desktop || desktop.os === 'darwin') return null
  const restore = desktop.maximised || desktop.fullscreen
  return (
    <div role="group" aria-label="Window" data-slot="window-controls" className="absolute top-0 right-0 flex h-header">
      <Control command="minimise" label="Minimise" glyph="minimise" />
      <Control command="maximise" label={restore ? 'Restore' : 'Maximise'} glyph={restore ? 'restore' : 'maximise'} />
      <Control command="close" label="Close" glyph="close" />
    </div>
  )
}

function Control({ command, label, glyph }: { command: WindowCommand; label: string; glyph: keyof typeof GLYPHS }) {
  const close = useCloseWindow()
  return (
    <Tip label={label}>
      <button
        type="button"
        aria-label={label}
        data-window-control={command}
        onClick={() => (command === 'close' ? close() : windowCommand(command))}
        className={cn(
          'grid h-full w-[46px] cursor-default place-items-center border-0 bg-transparent p-0 text-ink-2 outline-offset-[-2px] hover:bg-module-2 hover:text-ink',
          command === 'close' && 'hover:bg-destructive hover:text-background',
        )}
      >
        <svg aria-hidden="true" focusable="false" width={10} height={10} viewBox="0 0 10 10" fill="none" stroke="currentColor" strokeWidth={1}>
          {GLYPHS[glyph]}
        </svg>
      </button>
    </Tip>
  )
}
