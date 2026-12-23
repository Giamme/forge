// The area bar (Z4): 48 px down the left edge, icons only. Forge's mark, which glows while runs are at work, and New
// run at the top, the seven areas (Ctrl 1 to 7), the extensions that are apps of their own (AppTiles.tsx), the user's
// own views (Z25, BarViews.tsx), then notifications and Settings at the foot. A tile goes to an area: where the user
// last was in it, or its root when it is already open. It never moves or closes a panel. The open area is a filled
// tile with a 1 px ring. Names show in a tooltip with the key, and under the icons when the user turns "Names on the
// bar" on (off by default). The arrow keys move between tiles.
import type { KeyboardEvent } from 'react'
import { Icon } from '@/components/icons'
import { Mark } from '@/components/forge/mark'
import { Tip } from '@/components/tooltip-button'
import { useExtensions } from '@/lib/extensions'
import { useTopic } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { waitsForYou, type TerminalList } from '@/lib/terminals'
import { cn } from '@/lib/utils'
import { AppTiles } from './AppTiles'
import { BAR_TILE } from './bar-tile'
import { BAR_LABELS_KEY } from './bar-views'
import { BarViewTiles } from './BarViews'
import { Bell } from './Bell'
import { useWorkbench } from './context'
import { shortcut } from './keys'
import { AREA_BY_ID, BAR_AREAS, type AreaDef, type AreaId } from './pages'
import { useApps } from './registry'

export function AreaBar({ waiting = 0, working = 0 }: { waiting?: number; working?: number }) {
  const store = useWorkbench()
  const labels = usePref<unknown>(BAR_LABELS_KEY, false)[0] === true
  const area = store.appShown() ? null : store.area() // an extension's app is a place of its own
  const apps = useApps()
  const listed = !!useExtensions() || apps.length > 0 // which apps there are is known, or was at the last start
  const terminals = useTopic<TerminalList>('terminals')
  // What waits for the person: on Home the runs' tasks and plans, on Terminals the sessions that do.
  const waits: Partial<Record<AreaId, number>> = { home: waiting, terminals: terminals?.sessions.filter(waitsForYou).length }
  const onKeyDown = (event: KeyboardEvent<HTMLElement>) => {
    if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return
    const tiles = [...event.currentTarget.querySelectorAll<HTMLElement>('[data-slot="bar-tile"]')]
    const index = tiles.indexOf(document.activeElement as HTMLElement)
    if (index < 0) return
    event.preventDefault()
    const next = event.key === 'Home' ? 0 : event.key === 'End' ? tiles.length - 1 : index + (event.key === 'ArrowDown' ? 1 : -1)
    tiles[(next + tiles.length) % tiles.length]?.focus()
  }
  const tile = (def: AreaDef, index?: number) => {
    const current = area === def.id
    const dot = !!waits[def.id]
    const label = dot ? `${def.title}, ${waits[def.id]} waiting` : def.title
    return (
      <Tip key={def.id} side="right" label={def.title} shortcut={index === undefined ? undefined : shortcut({ kind: 'area', index })}>
        <a
          href={def.root}
          data-slot="bar-tile"
          aria-label={label}
          aria-current={current ? 'page' : undefined}
          data-current={current || undefined}
          onClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return
            event.preventDefault()
            store.goArea(def.id)
          }}
          className={cn(BAR_TILE, labels && 'h-auto w-14 flex-col gap-0.5 px-0.5 py-1.5', 'no-underline')}
        >
          <Icon name={def.icon} size={18} />
          {labels && (
            <span aria-hidden="true" className="line-clamp-2 w-full text-center text-[10px] leading-[12px] break-words">
              {def.title}
            </span>
          )}
          {dot && <span aria-hidden="true" className="absolute top-[5px] right-[5px] size-[7px] rounded-full bg-lamp-red" />}
        </a>
      </Tip>
    )
  }
  const newRun = AREA_BY_ID.new
  const settings = AREA_BY_ID.settings
  return (
    <nav
      aria-label="Areas"
      data-slot="area-bar"
      data-labels={labels || undefined}
      onKeyDown={onKeyDown}
      className={cn(
        'flex flex-none flex-col items-center gap-0.5 overflow-y-auto bg-desk py-1.5 box-border [scrollbar-width:none]',
        labels ? 'w-16' : 'w-12',
      )}
    >
      <a href="#/home" aria-label="Forge, home" className="mb-2 grid size-9 flex-none place-items-center no-underline transition-[filter] hover:brightness-120" onClick={(event) => (event.preventDefault(), store.goArea('home'))} tabIndex={-1}>
        <Mark lit={working > 0} />
      </a>
      <Tip side="right" label="New run" shortcut={shortcut({ kind: 'new-run' })}>
        <a
          href={newRun.root}
          data-slot="bar-tile"
          aria-label="New run"
          aria-current={area === 'new' ? 'page' : undefined}
          onClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey) return
            event.preventDefault()
            store.goArea('new')
          }}
          className={cn(
            BAR_TILE,
            'mb-1.5 bg-route text-route-ink no-underline shadow-key hover:bg-route hover:text-route-ink hover:brightness-95',
            area === 'new' && 'shadow-[0_0_0_2px_var(--fd-desk),0_0_0_3px_var(--fd-route)]',
          )}
        >
          <Icon name="plus" size={18} />
        </a>
      </Tip>
      {BAR_AREAS.map((def, index) => tile(def, index))}
      <AppTiles labels={labels} />
      <div className={cn('flex flex-none flex-col items-center gap-0.5', !listed && 'stands-by')}>
        <span aria-hidden="true" className="my-1.5 h-px w-5 flex-none bg-rule-2" />
        <BarViewTiles labels={labels} />
      </div>
      <span className="flex-1" />
      <Bell bar />
      {tile(settings)}
    </nav>
  )
}
