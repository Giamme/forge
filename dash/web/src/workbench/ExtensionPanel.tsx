// The body of an extension's panel. Its frame comes with the extension's files and bridge (#361); until
// then, and whenever the extension is not installed or is turned off, it says so. A layout keeps the
// panel either way, so the panel comes back when the extension does.
import type { IDockviewPanelProps } from 'dockview-react'
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { PanelBoundary } from './PanelFrame'
import { extensionOf, usePanel } from './registry'

export function ExtensionPanel({ api }: IDockviewPanelProps) {
  const def = usePanel(api.id)
  const named = extensionOf(api.id)
  if (!def) {
    return (
      <div data-slot="extension-missing" className="h-full overflow-auto">
        <Empty>
          <EmptyTitle>Extension not installed</EmptyTitle>
          <EmptyDescription>
            This layout holds a panel of the extension <span className="font-mono text-ink-strong">{named?.extension ?? api.id}</span>, which is not
            installed here or is turned off. Install it or turn it on to see the panel, or close the panel.
          </EmptyDescription>
        </Empty>
      </div>
    )
  }
  return (
    <PanelBoundary def={def}>
      <div data-slot="extension-panel" data-extension={named?.extension} className="h-full overflow-auto">
        <Empty>
          <EmptyTitle>{def.title}</EmptyTitle>
          <EmptyDescription>{def.summary}</EmptyDescription>
        </Empty>
      </div>
    </PanelBoundary>
  )
}
