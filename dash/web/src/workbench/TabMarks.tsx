// The marks of a tab: what an extension's page says of its panel, its badge and whether something is not saved. The badge
// has its room before the page has said it (use-last.ts), so that the tabs after it stay where they are.
import { usePanelFace } from '@/lib/panel-face'
import { useWorkbench } from './context'
import { PanelMarks } from './HeaderKeys'
import { isExtensionPanelId } from './registry'
import { useLast } from './use-last'

export function TabMarks({ panel }: { panel: string }) {
  return isExtensionPanelId(panel) ? <KeptMarks panel={panel} /> : <PanelMarks panel={panel} />
}

function KeptMarks({ panel }: { panel: string }) {
  const params = useWorkbench().resolved?.params
  const last = useLast(panel, params?.run ?? params?.project ?? '', { badge: usePanelFace(panel)?.badge ?? '' })
  return <PanelMarks panel={panel} room={last?.badge} />
}
