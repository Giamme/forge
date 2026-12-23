// The extensions that are apps of their own, on the area bar: a tile each, after the areas and before the
// user's own views, with the icon the extension brings. A click goes to the app, where the user last was in
// it. While an AI works in the app through its tools, the tile has a small light. A tile's menu (right click,
// or the menu key) moves it, takes it off the bar or opens the extension under Manage; a drag reorders.
import { useState, type DragEvent } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { useActivity } from '@/lib/extension-activity'
import { cn } from '@/lib/utils'
import { BAR_TILE } from './bar-tile'
import { useWorkbench } from './context'
import { intoFront } from './go-into'
import { appAddress } from './pages'
import { useApps, type ExtensionApp } from './registry'
import type { WorkbenchStore } from './store'

const APP_DRAG = 'application/x-forge-bar-app'

export function AppTiles({ labels }: { labels: boolean }) {
  useApps() // the list follows the extensions
  const store = useWorkbench()
  const apps = store.barApps()
  const shown = store.appShown()?.extension
  const [over, setOver] = useState<number | null>(null)
  if (!apps.length) return null
  const drop = (event: DragEvent, index: number) => {
    const id = event.dataTransfer.getData(APP_DRAG)
    setOver(null)
    if (!id) return
    event.preventDefault()
    const from = apps.findIndex((app) => app.extension === id)
    store.moveBarApp(id, from >= 0 && from < index ? index - 1 : index)
  }
  return (
    <>
      <span aria-hidden="true" className="mt-1.5 mb-1 w-6 flex-none border-t border-rule-2" />
      {apps.map((app, index) => (
        <div
          key={app.extension}
          className={cn('relative flex flex-none', over === index && 'before:absolute before:-top-0.5 before:right-1 before:left-1 before:h-0.5 before:rounded-full before:bg-route')}
          onDragOver={(event) => {
            if (!event.dataTransfer.types.includes(APP_DRAG)) return
            event.preventDefault()
            setOver(index)
          }}
          onDragLeave={() => setOver(null)}
          onDrop={(event) => drop(event, index)}
        >
          <AppTile store={store} app={app} index={index} count={apps.length} current={app.extension === shown} labels={labels} />
        </div>
      ))}
    </>
  )
}

function AppTile({ store, app, index, count, current, labels }: { store: WorkbenchStore; app: ExtensionApp; index: number; count: number; current: boolean; labels: boolean }) {
  const [menu, setMenu] = useState(false)
  const work = useActivity(app.key)
  const busy = work?.running ? work : undefined
  return (
    <>
      <Tip side="right" label={busy ? `${app.title}: ${busy.by} is at work` : app.title}>
        <a
          href={appAddress(app)}
          data-slot="bar-tile"
          data-app={app.extension}
          aria-label={busy ? `${app.title}, ${busy.by} is at work` : app.title}
          aria-current={current ? 'page' : undefined}
          data-current={current || undefined}
          draggable
          onDragStart={(event) => {
            event.dataTransfer.setData(APP_DRAG, app.extension)
            event.dataTransfer.effectAllowed = 'move'
          }}
          onClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            store.goApp(app.extension)
            if (event.detail) intoFront(store) // pressed with the pointer; from the keyboard the focus stays on the bar
          }}
          onContextMenu={(event) => {
            event.preventDefault()
            setMenu(true)
          }}
          className={cn(BAR_TILE, labels && 'h-auto w-14 flex-col gap-0.5 px-0.5 py-1.5', 'no-underline')}
        >
          <Icon name={app.icon} size={18} />
          {labels && (
            <span aria-hidden="true" className="line-clamp-2 w-full text-center text-[10px] leading-[12px] break-words">
              {app.title}
            </span>
          )}
          {busy && <Lamp state="amber" decorative className="absolute top-[5px] right-[5px] size-[7px]" />}
        </a>
      </Tip>
      <DropdownMenu open={menu} onOpenChange={setMenu}>
        <DropdownMenuTrigger nativeButton={false} render={<span aria-hidden="true" tabIndex={-1} className="pointer-events-none absolute inset-0" />} />
        <DropdownMenuContent side="right" align="start" className="w-56">
          <DropdownMenuItem onClick={() => store.goApp(app.extension)}>Open {app.title}</DropdownMenuItem>
          <DropdownMenuItem onClick={() => store.go(`#/extensions/manage/${app.extension}`)}>Settings and permissions…</DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem disabled={index === 0} onClick={() => store.moveBarApp(app.extension, index - 1)}>
            Move up
          </DropdownMenuItem>
          <DropdownMenuItem disabled={index === count - 1} onClick={() => store.moveBarApp(app.extension, index + 1)}>
            Move down
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem onClick={() => store.setBarApp(app.extension, false)}>Take off the bar</DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  )
}
