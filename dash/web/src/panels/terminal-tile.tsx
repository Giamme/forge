// A terminal tile (Z19, Z20): one terminal of the app, drawn as a panel instance terminal:<id>, so a
// Terminals view tiles, splits, tabs, floats and pops out terminals as dockview does any panel.
import { useRef } from 'react'
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { useTopic } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { closeTerminal, DEFAULT_FONT_SIZE, DEFAULT_SCROLLBACK, FONT_SIZE_KEY, isFontSize, isScreenReader, isScrollback, SCREEN_READER_KEY, SCROLLBACK_KEY, type TerminalList } from '@/lib/terminals'
import { DEFAULT_UI_SCALE, isUIScale, UI_SCALE_KEY, zoomOf } from '@/theme/theme'
import type { PanelProps } from '@/workbench/panels'
import { TerminalView, type TerminalHandle } from './terminal-view'

export default function TerminalTile({ instance }: PanelProps) {
  const list = useTopic<TerminalList>('terminals')
  const [fontSize] = usePref(FONT_SIZE_KEY, DEFAULT_FONT_SIZE, isFontSize)
  const [scrollback] = usePref(SCROLLBACK_KEY, DEFAULT_SCROLLBACK, isScrollback)
  const [screenReader] = usePref(SCREEN_READER_KEY, false, isScreenReader)
  const [scale] = usePref(UI_SCALE_KEY, DEFAULT_UI_SCALE, isUIScale)
  const handle = useRef<TerminalHandle>(null)
  const id = instance?.key
  const session = list?.sessions.find((s) => s.id === id)
  if (!list) return <div data-slot="terminal-tile" className="h-full" aria-busy="true" />
  if (!session) {
    return (
      <div data-slot="terminal-tile" className="h-full overflow-auto">
        <Empty>
          <EmptyTitle>This terminal is gone</EmptyTitle>
          <EmptyDescription>It ended, and the app no longer keeps it.</EmptyDescription>
        </Empty>
      </div>
    )
  }
  return (
    <div data-slot="terminal-tile" className="h-full min-h-0">
      <TerminalView
        ref={handle}
        session={session}
        fontSize={fontSize}
        zoom={zoomOf(scale)}
        scrollback={scrollback}
        screenReader={screenReader}
        searching={false}
        onFocus={() => {}}
        onSearch={() => {}}
        onSearchClose={() => {}}
        onRestart={() => {}}
        onClose={() => void closeTerminal(session.id).catch(() => {})}
      />
    </div>
  )
}
