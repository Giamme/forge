// The marks of a tab: what an extension's page says of its panel, its badge and whether something is not saved. A page
// says its badge once it has read what it counts, a moment after the tab is there. The tab keeps that room from the
// start when the badge had one for this run or project the last time (section-last.ts), so that the tabs after it
// stay where they are.
import { useEffect, useState } from 'react'
import { usePanelFace } from '@/lib/panel-face'
import { useWorkbench } from './context'
import { PanelMarks } from './HeaderKeys'
import { isExtensionPanelId } from './registry'
import { keepLast, lastOf } from './section-last'

const READ = 2000 // ms after which a page has read what it counts: without a badge by then, there is none

export function TabMarks({ panel }: { panel: string }) {
  const params = useWorkbench().resolved?.params
  const about = params?.run ?? params?.project ?? ''
  if (!isExtensionPanelId(panel)) return <PanelMarks panel={panel} />
  return <KeptMarks key={about} panel={panel} about={about} />
}

function KeptMarks({ panel, about }: { panel: string; about: string }) {
  const badge = usePanelFace(panel)?.badge ?? ''
  const [read, setRead] = useState(false)
  useEffect(() => {
    const timer = setTimeout(() => setRead(true), READ)
    return () => clearTimeout(timer)
  }, [])
  useEffect(() => {
    if (read) keepLast(panel, about, { badge })
  }, [read, panel, about, badge])
  return <PanelMarks panel={panel} room={read ? undefined : lastOf(panel, about).badge} />
}
