// The page of a panel whose code did not come. An app updated since this page was loaded has the code under another
// name, so every try fails until the page is loaded again; an app that was away has it, once it is back.
import { useEffect, useState, type ComponentType } from 'react'
import { Button } from '@/components/ui/button'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { loadCode } from '@/lib/again'
import { useSocketState } from '@/lib/live'
import type { PanelDef, PanelProps } from './panels'

export type Load = NonNullable<PanelDef['load']>

export function NotLoaded({ load, ...props }: PanelProps & { load: Load }) {
  const back = useSocketState() === 'open'
  const [Body, setBody] = useState<ComponentType<PanelProps> | null>(null)
  useEffect(() => {
    if (!back) return
    loadCode(load).then(
      (code) => setBody(() => code.default),
      () => {}, // as before
    )
  }, [back, load])
  if (Body) return <Body {...props} />
  return (
    <div data-slot="panel-error" className="h-full overflow-auto">
      <Empty className="min-h-full">
        <EmptyIcon name="refresh" />
        <EmptyTitle>{props.def.title} did not load</EmptyTitle>
        <EmptyDescription>The app was updated while this page was open, or it is not running. Load the page again to go on with the app as it is now.</EmptyDescription>
        <Button variant="outline" size="sm" onClick={() => window.location.reload()}>
          Load the page again
        </Button>
      </Empty>
    </div>
  )
}
