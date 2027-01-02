// The body of an extension's panel: its page in a sandboxed frame (ExtensionFrame) while the extension is
// on, or a chat with its agent, which the app draws (ExtensionChat). While the extension is not installed or
// does not run it says why, once the extensions are read, with a key to where that is changed. A layout keeps
// the panel either way, so the panel comes back when the extension does.
import { useEffect, useState, type ReactNode } from 'react'
import type { DockviewPanelApi, IDockviewPanelProps } from 'dockview-react'
import { buttonVariants } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { extensionBySlug, manageAddress, useInstalledExtensions, type Extension } from '@/lib/extensions'
import { extensionsOff } from '@/lib/extensions-off'
import { ExtensionChat } from './ExtensionChat'
import { ExtensionFrame } from './ExtensionFrame'
import { turn } from './frame-turns'
import { PanelBoundary } from './PanelFrame'
import { extensionOf, isExtensionPanel, useComplete, usePanel } from './registry'
import { Renewed } from './Renewed'
import { sideOf, useLocation } from './use-location'

// GONE is why an extension that is here shows no such panel, by its state, and what its page is opened for.
const GONE: Record<Extension['state'], { is: string; why: string; go: string }> = {
  on: { is: 'has no such panel', why: 'The version that is here does not bring it. Close the panel, or see what it brings now.', go: 'Open its page' },
  off: { is: 'is turned off', why: 'Its panel comes back here once it is on.', go: 'Turn it on' },
  consent: { is: 'waits for your OK', why: 'Nothing of it runs until you have read what it asks for.', go: 'Read what it asks' },
  changed: { is: 'changed what it asks for', why: 'It stays off until you allow the change.', go: 'Read what changed' },
  problems: { is: 'cannot run', why: 'Its folder has problems. Its panel comes back here once they are fixed.', go: 'See its problems' },
  replaced: { is: 'stands back', why: 'A copy of it is being written, and runs in its place.', go: 'Open its page' },
}

// LEFT_OUT is why one that is on shows none in a window whose extensions are turned off (lib/extensions-off.ts).
const LEFT_OUT = { is: 'is not in this window', why: 'This window was started without extensions. Its panel is here once it starts with them.', go: 'Open its page' }

function Missing({ id }: { id: string }) {
  const list = useInstalledExtensions()?.extensions ?? []
  const extension = extensionBySlug(list, id)
  const gone = extension && (extension.state === 'on' && extensionsOff() ? LEFT_OUT : GONE[extension.state])
  return (
    <div data-slot="extension-missing" className="h-full overflow-auto">
      <Empty className="min-h-full">
        <EmptyIcon name="blocks" />
        <EmptyTitle>{extension && gone ? `${extension.name} ${gone.is}` : 'Extension not installed'}</EmptyTitle>
        <EmptyDescription>
          {gone ? (
            gone.why
          ) : (
            <>
              This page holds a panel of the extension <span className="font-mono text-ink-strong">{id}</span>, which is not installed here. Its panel comes back once it is, or close the panel.
            </>
          )}
        </EmptyDescription>
        <EmptyContent>
          <a href={extension ? manageAddress(extension, list) : '#/extensions/manage?get=index'} className={buttonVariants({ size: 'sm', variant: 'outline' })}>
            {gone ? gone.go : 'Look in the index'}
          </a>
        </EmptyContent>
      </Empty>
    </div>
  )
}

// InTurn has a panel that waits behind other tabs load its page once it is in front, or when there is time for it
// (frame-turns.ts): its title, badge and keys come from that page. A document's waits until it is in front.
function InTurn({ api, document, children }: { api: DockviewPanelApi; document: boolean; children: ReactNode }) {
  const [comes, setComes] = useState(api.isVisible)
  useEffect(() => {
    if (comes) return
    const shown = api.onDidVisibilityChange(({ isVisible }) => isVisible && setComes(true))
    const callOff = document ? undefined : turn(() => setComes(true))
    return () => {
      shown.dispose()
      callOff?.()
    }
  }, [api, comes, document])
  return comes && children
}

export function ExtensionPanel({ api, containerApi }: IDockviewPanelProps) {
  const def = usePanel(api.id)
  const complete = useComplete()
  const named = extensionOf(api.id)
  const side = useLocation(api, sideOf)
  // Before the extensions are read, its name may be here from the last start, not its page (kept-extensions.ts).
  const here = isExtensionPanel(def) && (def.src || def.chat)
  if (!here && !complete) return <div data-slot="extension-waits" className="h-full" aria-busy="true" />
  if (!def) return <Missing id={named?.extension ?? api.id} />
  if (isExtensionPanel(def) && def.chat) {
    return (
      <PanelBoundary def={def}>
        <div className="h-full" data-dock={side}>
          <ExtensionChat def={{ ...def, chat: def.chat }} />
        </div>
      </PanelBoundary>
    )
  }
  const page = isExtensionPanel(def) ? def.src : undefined
  const panel = (
    <PanelBoundary def={def}>
      <div data-slot="extension-panel" data-extension={named?.extension} className="relative h-full overflow-hidden">
        {isExtensionPanel(def) && page ? (
          <Renewed key={page}>
            <ExtensionFrame def={def} page={page} api={api} dock={containerApi} />
          </Renewed>
        ) : (
          <Empty className="min-h-full">
            <EmptyIcon name="blocks" />
            <EmptyTitle>{def.title}</EmptyTitle>
            <EmptyDescription>{def.summary}</EmptyDescription>
          </Empty>
        )}
      </div>
    </PanelBoundary>
  )
  return (
    <InTurn api={api} document={!!def.instances}>
      {panel}
    </InTurn>
  )
}
