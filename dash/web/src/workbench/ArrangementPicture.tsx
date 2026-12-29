// ArrangementPicture draws an arrangement small: each group of panels where it stands, with the name and the icon of
// the panel in front and how many more tabs it has. It is a picture of what its card's words say, so it is for the
// eye only.
import type { SerializedDockview } from 'dockview-react'
import { Icon } from '@/components/icons'
import { cn } from '@/lib/utils'
import { groupsOf } from './arrangement-picture'

export function ArrangementPicture({ shape, className }: { shape: SerializedDockview | null; className?: string }) {
  const groups = shape ? groupsOf(shape) : []
  const at = (share: number) => `${(100 * share).toFixed(2)}%`
  return (
    <span aria-hidden="true" data-slot="arrangement-picture" className={cn('relative block aspect-[16/9] w-full overflow-hidden rounded-small border border-rule bg-desk', className)}>
      <span className="absolute inset-[3px]">
        {groups.map(({ x, y, w, h, panels, floating }) => (
          <span key={panels[0].id} style={{ left: at(x), top: at(y), width: at(w), height: at(h) }} className={cn('absolute p-[1.5px]', floating && 'z-10')}>
            <span className={cn('flex h-full flex-col overflow-hidden rounded-[4px] border border-rule bg-module', floating && 'border-rule-2 shadow-pop')}>
              <span className="flex h-3.5 flex-none items-center gap-1 border-b border-(--fd-panel-head-line) bg-(--fd-panel-head-fill) px-1 text-[9px] leading-none">
                <span className="min-w-0 truncate text-ink-2">{panels[0].title}</span>
                {panels.length > 1 && <span className="flex-none text-muted-foreground">+{panels.length - 1}</span>}
              </span>
              <span className="flex min-h-0 flex-1 items-center justify-center text-muted-foreground opacity-60">
                <Icon name={panels[0].icon} size={15} />
              </span>
            </span>
          </span>
        ))}
      </span>
      {!groups.length && <span className="absolute inset-[4.5px] rounded-[4px] border border-dashed border-rule-2" />}
    </span>
  )
}
