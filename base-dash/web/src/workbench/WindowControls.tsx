// The window's buttons at its top right, in the app's desktop window where the system draws none: Linux and Windows
// (macOS keeps its own, inset at the top left). They are the window's and not the page's, so they stand once, beside the
// app, and above whatever lies over it: a question, the palette, the word that the app stopped. The page's top row is the
// window's title bar (lib/desktop.ts) and leaves them their room (index.css).
import type { ComponentType, ReactElement, ReactNode } from 'react'
import { createPortal } from 'react-dom'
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
  const close = useCloseWindow()
  return <Controls close={close} Named={Tip} />
}

// PlainWindowControls are the same buttons for a page without the app around it (AppStopped.tsx): no tooltip, and
// Close closes at once.
export function PlainWindowControls() {
  return <Controls close={() => windowCommand('close')} Named={Unnamed} />
}

type Named = ComponentType<{ label: string; children: ReactElement<Record<string, unknown>> }>
const Unnamed: Named = ({ children }) => children

function Controls({ close, Named }: { close: () => void; Named: Named }) {
  const desktop = useDesktop()
  if (!desktop || desktop.os === 'darwin') return null
  const restore = desktop.maximised || desktop.fullscreen
  const control = (command: WindowCommand, label: string, glyph: keyof typeof GLYPHS) => (
    <Named label={label}>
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
    </Named>
  )
  return createPortal(
    // A press on them leaves the keyboard where it is, as on any window's own buttons.
    <div
      role="group"
      aria-label="Window"
      data-slot="window-controls"
      onMouseDown={(event) => event.preventDefault()}
      className="fixed top-0 right-0 z-[1001] flex h-header"
    >
      {control('minimise', 'Minimise', 'minimise')}
      {control('maximise', restore ? 'Restore' : 'Maximise', restore ? 'restore' : 'maximise')}
      {control('close', 'Close', 'close')}
    </div>,
    document.body,
  )
}
