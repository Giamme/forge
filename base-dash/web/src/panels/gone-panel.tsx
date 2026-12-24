// A gone panel (Z26): the place of a panel this app no longer has, after an update took it out or
// renamed it without saying so. It names what was there and has a key to remove it.
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import type { PanelProps } from '@/workbench/panels'

export default function GonePanel({ api, instance }: PanelProps) {
  const was = typeof instance?.params?.was === 'string' ? instance.params.was : (instance?.key ?? 'a panel')
  const title = api?.title && api.title !== 'Gone panel' ? api.title : was
  return (
    <Empty className="h-full" data-slot="gone-panel">
      <EmptyIcon name="layout" />
      <EmptyTitle>{title} is not in this app any more</EmptyTitle>
      <EmptyDescription>
        This page had a panel named {was} here. This version of the app has no panel by that name, so its place is kept until you remove it.
      </EmptyDescription>
      <Button variant="outline" size="sm" onClick={() => api?.close()}>
        Remove it
      </Button>
    </Empty>
  )
}
