// The panel rail: one button per panel, down the left edge, each with its name under its icon when the
// user turns the names on. Pressing one shows that panel in the current layout: where it is, or where it
// was when it closed. It never closes or moves a panel; a panel closes from its own tab or menu. The ones
// in view carry the route bar. Needs you carries a red dot while something waits.
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { cn } from '@/lib/utils'
import { useWorkbench } from './context'
import { shortcut } from './keys'
import { usePanels } from './registry'
import { RAIL_PANELS } from './store'

export function Rail({ waiting = 0 }: { waiting?: number }) {
  const store = useWorkbench()
  const labels = store.railLabels()
  // The app's own rail panels have their number keys; an extension's come after them, without one.
  const extra = usePanels().filter((def) => def.rail && !RAIL_PANELS.includes(def))
  return (
    <nav
      aria-label="Panels"
      data-slot="rail"
      data-labels={labels || undefined}
      className={cn(
        'flex flex-none flex-col items-center gap-1 overflow-y-auto border-r border-rule bg-desk py-2 box-border [scrollbar-width:none]',
        labels ? 'w-16' : 'w-rail',
      )}
    >
      {[...RAIL_PANELS, ...extra].map((def, index) => {
        const shown = store.shows(def.id)
        const label = def.id === 'needs-you' && waiting > 0 ? `${def.title} panel, ${waiting} waiting` : `${def.title} panel`
        return (
          <Tip key={def.id} side="right" label={`Show the ${label}`} shortcut={index < RAIL_PANELS.length ? shortcut({ kind: 'panel', index }) : undefined}>
            <button
              type="button"
              aria-label={label}
              aria-current={shown ? 'true' : undefined}
              data-shown={shown || undefined}
              onClick={() => store.openPanel(def.id)}
              className={cn(
                'relative flex flex-none cursor-pointer flex-col items-center justify-center rounded-key text-muted-foreground outline-none hover:bg-key-hover hover:text-ink-strong focus-visible:ring-2 focus-visible:ring-route data-shown:text-ink-strong data-shown:shadow-[inset_2px_0_0_var(--fd-route)]',
                labels ? 'w-14 gap-0.5 px-0.5 py-1' : 'size-8',
              )}
            >
              <Icon name={def.icon} size={18} />
              {labels && (
                <span aria-hidden="true" className="line-clamp-2 w-full text-center text-[10px] leading-[12px] break-words hyphens-auto">
                  {def.title}
                </span>
              )}
              {def.id === 'needs-you' && waiting > 0 && (
                <span aria-hidden="true" className={cn('absolute size-[7px] rounded-full bg-lamp-red', labels ? 'top-1 right-2.5' : 'top-1 right-1')} />
              )}
            </button>
          </Tip>
        )
      })}
    </nav>
  )
}
