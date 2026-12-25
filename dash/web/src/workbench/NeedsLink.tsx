// What a page shows that the app does not take: one that was opened by hand, or that is from before the app started again.
// It goes on by itself once a page of this browser came by a newer link.
import { useEffect } from 'react'
import { Brand } from '@/components/forge/mark'
import { Empty, EmptyDescription, EmptyIcon } from '@/components/ui/empty'
import { whenLetIn } from '@/lib/token'
import { GoOn } from './AppGone'
import { PlainWindowControls } from './WindowControls'

export function NeedsLink() {
  useEffect(() => whenLetIn(() => window.location.reload()), [])
  return (
    <div data-slot="needs-link" className="flex h-full flex-col bg-desk">
      <header data-window-drag className="flex min-h-header flex-none items-center pr-[max(14px,var(--window-keys))] pl-[max(14px,var(--corner))] box-border">
        <Brand />
        <PlainWindowControls />
      </header>
      <main className="flex min-h-0 flex-1 flex-col overflow-auto">
        <Empty>
          <EmptyIcon name="kit:lock" />
          <h1 className="m-0 text-screen text-ink-strong">This page needs Forge’s link</h1>
          <EmptyDescription>The app opens by a link of its own, made anew each time it starts, so that nobody else gets in.</EmptyDescription>
          <GoOn stopped={false} />
        </Empty>
      </main>
    </div>
  )
}
