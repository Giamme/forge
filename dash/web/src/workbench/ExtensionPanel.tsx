// The body of an extension's panel: its page in a sandboxed frame (ExtensionFrame) while the extension is
// on, or a chat with its agent, which the app draws (ExtensionChat); whenever the extension is not installed or is turned off, it says so (not before the list of
// extensions has come). A layout keeps the panel either way, so the panel comes back when the extension does.
import type { IDockviewPanelProps } from 'dockview-react'
import { Empty, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { useExtensions } from '@/lib/extensions'
import { PanelBoundary } from './PanelFrame'
import { ExtensionChat } from './ExtensionChat'
import { ExtensionFrame } from './ExtensionFrame'
import { extensionOf, isExtensionPanel, usePanel } from './registry'

export function ExtensionPanel({ api }: IDockviewPanelProps) {
  const def = usePanel(api.id)
  const list = useExtensions()
  const named = extensionOf(api.id)
  if (!def && !list) return <div data-slot="extension-waits" className="h-full" aria-busy="true" />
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
  if (isExtensionPanel(def) && def.chat) {
    return (
      <PanelBoundary def={def}>
        <ExtensionChat def={{ ...def, chat: def.chat }} />
      </PanelBoundary>
    )
  }
  const src = isExtensionPanel(def) ? def.src : undefined
  return (
    <PanelBoundary def={def}>
      <div data-slot="extension-panel" data-extension={named?.extension} className="h-full overflow-hidden">
        {isExtensionPanel(def) && src ? (
          <ExtensionFrame def={def} src={src} api={api} />
        ) : (
          <Empty>
            <EmptyTitle>{def.title}</EmptyTitle>
            <EmptyDescription>{def.summary}</EmptyDescription>
          </Empty>
        )}
      </div>
    </PanelBoundary>
  )
}
